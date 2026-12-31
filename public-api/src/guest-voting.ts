import {createHash,createHmac,randomBytes,timingSafeEqual} from "node:crypto";
import type {IncomingMessage,ServerResponse} from "node:http";
import {isIP} from "node:net";
import type {Database} from "./repository.ts";
import {castGuestVote,readPolls} from "./polls.ts";
import {customerSession,sessionDigest} from "./customer-auth.ts";
import {isVoteRequest} from "../../customer/src/poll-contract.ts";

const COOKIE="__Host-synexa_guest";
const YEAR=365*24*60*60;
export type GuestVotingConfig={secret?:string;trustLoopbackProxy?:boolean};
function signature(secret:string,body:string){return createHmac("sha256",secret).update(body).digest("hex");}
export function issueGuestToken(secret:string,now=Math.floor(Date.now()/1000)){
 const body=randomBytes(32).toString("hex")+"."+String(now+YEAR);
 return body+"."+signature(secret,body);
}
export function guestDigest(secret:string,token:string,now=Math.floor(Date.now()/1000)):string|null{
 const match=/^([0-9a-f]{64})\.([0-9]{1,12})\.([0-9a-f]{64})$/.exec(token);
 if(!match||Number(match[2])<=now||Number(match[2])>now+YEAR)return null;
 const expected=Buffer.from(signature(secret,match[1]+"."+match[2]),"hex"),provided=Buffer.from(match[3],"hex");
 if(!timingSafeEqual(expected,provided))return null;
 return createHash("sha256").update(match[1]).digest("hex");
}
export function guestTokenCookie(token:string){return COOKIE+"="+token+"; Path=/; Max-Age="+YEAR+"; HttpOnly; Secure; SameSite=Lax";}
export function cookieToken(req:IncomingMessage){
 return (req.headers.cookie??"").split(";").map(c=>c.trim()).find(c=>c.startsWith(COOKIE+"="))?.slice(COOKIE.length+1)??"";
}
export function clientAddress(req:IncomingMessage,trust:boolean){
 const remote=req.socket.remoteAddress??"unknown";
 const forwarded=req.headers["x-real-ip"];
 // Only accept the dedicated header overwritten by our loopback reverse
 // proxy; never accept arbitrary X-Forwarded-For lists.
 if(trust&&["127.0.0.1","::1","::ffff:127.0.0.1"].includes(remote)&&typeof forwarded==="string"&&isIP(forwarded))return forwarded;
 return remote;
}
type Limit={count:number;until:number};
export function createGuestVoting(db:Database,allowedOrigins:string[],config:GuestVotingConfig={}){
 const secret=config.secret??"";
 const buckets=new Map<string,Limit>();
 let lastSweep=0;
 function allow(key:string,limit:number,windowMs:number){
  const now=Date.now();
  if(now-lastSweep>=60_000||buckets.size>=10000){for(const [k,v] of buckets)if(v.until<=now)buckets.delete(k);lastSweep=now;}
  if(buckets.size>=10000&&!buckets.has(key))return false;
  let bucket=buckets.get(key);
  if(!bucket||bucket.until<=now){bucket={count:0,until:now+windowMs};buckets.set(key,bucket);}
  if(bucket.count>=limit)return false;
  bucket.count++;return true;
 }
 return async function handle(req:IncomingMessage,res:ServerResponse,slug:string){
  const send=(status:number,value:unknown)=>{res.writeHead(status,{"Content-Type":"application/json; charset=utf-8"});res.end(JSON.stringify(value));};
  const limited=()=>{res.setHeader("Retry-After","60");send(429,{error:"Too many requests. Please try again shortly."});};
  if(!/^[0-9a-f]{64}$/i.test(secret)){send(503,{error:"Audience voting is not configured yet."});return;}
  if(req.method!=="GET"&&req.method!=="POST"){res.setHeader("Allow","GET, POST, OPTIONS");send(405,{error:"Method not allowed."});return;}
  if(req.headers.origin!==undefined&&!allowedOrigins.includes(req.headers.origin)){send(403,{error:"Origin not allowed."});return;}
  const ip=signature(secret,clientAddress(req,config.trustLoopbackProxy===true));
  const accountToken=sessionDigest(req);
  const account=!!accountToken&&!!await customerSession(db,req);
  let digest=account?accountToken:guestDigest(secret,cookieToken(req));
  if(req.method==="GET"){
   // For a known visitor this does not mint another token.
   if(!allow("read:"+ip,300,60_000)){limited();return;}
   let token:string|undefined;
   if(!digest){
    if(!allow("new:"+ip,120,600_000)){limited();return;}
    token=issueGuestToken(secret);digest=guestDigest(secret,token)!;
   }
   const polls=await readPolls(db,slug,digest,account);
   if(!polls){send(404,{error:"Council not found."});return;}
   if(token)res.setHeader("Set-Cookie",guestTokenCookie(token));
   send(200,polls);return;
  }
  // Browser mutations require a permitted Origin. A native/non-browser
  // request can omit Origin only when it has no browser fetch metadata.
  if(!req.headers.origin&&req.headers["sec-fetch-site"]!==undefined){send(403,{error:"Missing request origin."});return;}
  if(!digest){send(409,{error:"Your voting session is unavailable. Refresh the poll and allow cookies before voting."});return;}
  if(!allow("vote-ip:"+ip,120,60_000)||!allow("vote-visitor:"+digest,20,60_000)){limited();return;}
  if(req.headers["content-type"]?.split(";")[0].trim().toLowerCase()!=="application/json"){send(415,{error:"JSON required."});return;}
  const chunks:Buffer[]=[];let size=0;
  for await(const chunk of req){size+=chunk.length;if(size>2048){send(413,{error:"Request too large."});return;}chunks.push(Buffer.from(chunk));}
  let vote:unknown;try{vote=JSON.parse(Buffer.concat(chunks).toString("utf8"));}catch{send(400,{error:"Invalid vote."});return;}
  if(!isVoteRequest(vote)){send(400,{error:"Invalid vote."});return;}
  if(!await castGuestVote(db,slug,digest,vote,account)){send(409,{error:"This ballot changed or is no longer available. Refresh the poll."});return;}
  const polls=await readPolls(db,slug,digest,account);
  if(!polls||polls.revision!==vote.revision){send(409,{error:"A new publication is available. Refresh the poll."});return;}
  send(200,polls);
 };
}
