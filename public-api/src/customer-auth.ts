import {createHash,createHmac,randomBytes,randomInt} from "node:crypto";
import {OAuth2Client,CodeChallengeMethod,type TokenPayload} from "google-auth-library";
import type {IncomingMessage,ServerResponse} from "node:http";
import {callDbFunction,type Database} from "./repository.ts";
import {guestDigest,cookieToken,clientAddress} from "./guest-voting.ts";

const SESSION="__Host-synexa_session", OAUTH="__Host-synexa_oauth";
const sessionAge=30*24*60*60;
// Keep in sync with the database-enforced values in 050-customer-authentication.sql.
export const OTP_VALIDITY_SECONDS=300;
export const OTP_RESEND_SECONDS=60;
export const generateSecureOtp=()=>String(randomInt(0,1000000)).padStart(6,"0");
const random=()=>randomBytes(32).toString("hex");
const hash=(value:string)=>createHash("sha256").update(value).digest("hex");
const cookie=(req:IncomingMessage,name:string)=>(req.headers.cookie??"").split(";").map(v=>v.trim()).find(v=>v.startsWith(name+"="))?.slice(name.length+1)??"";
const cookieHeader=(name:string,value:string,age:number)=>name+"="+value+"; Path=/; Max-Age="+age+"; Secure; HttpOnly; SameSite=Lax";
export function sessionDigest(req:IncomingMessage):string|null{
 const value=cookie(req,SESSION);return /^[0-9a-f]{64}$/.test(value)?hash(value):null;
}
export async function customerSession(db:Database,req:IncomingMessage){
 const digest=sessionDigest(req);
 if(!digest)return null;
 const result=await callDbFunction(db,"fn_customer_session",[digest]);
 return result.rows[0]??null;
}
export type AuthConfig={
 secret?:string;guestSecret?:string;trustLoopbackProxy?:boolean;
 resendKey?:string;emailFrom?:string;
 googleClientId?:string;googleClientSecret?:string;googleRedirectUri?:string;
 webOrigin?:string;apiOrigin?:string;local?:boolean;
 // Test injection only. The deployed entry point never supplies these hooks.
 deliverOtp?:(email:string,otp:string,id:string)=>Promise<void>;
 generateOtp?:()=>string;
 // Inject only the external token exchange / signature-verification boundary.
 // State, PKCE creation, nonce, claim policy and DB session logic remain real.
 verifyGoogleIdentity?:(input:{code:string;codeVerifier:string;clientId:string;redirectUri:string})=>Promise<TokenPayload|undefined>;
};
export function createResendOtpSender(key:string,from:string,request:typeof fetch=fetch){
 return async(email:string,otp:string,id:string)=>{
  const r=await request("https://api.resend.com/emails",{method:"POST",headers:{Authorization:"Bearer "+key,"Content-Type":"application/json","Idempotency-Key":"synexa-otp-"+id},body:JSON.stringify({from,to:[email],subject:"Your Synexa sign-in code",text:"Your Synexa verification code is "+otp+". It expires in "+OTP_VALIDITY_SECONDS/60+" minutes. If you did not request it, ignore this email."}),signal:AbortSignal.timeout(10000)});
  if(!r.ok)throw new Error("Email delivery failed.");
 };
}
export function validEmail(value:unknown):string|null{
 if(typeof value!=="string")return null;
 const e=value.trim().toLowerCase();
 return e.length<=254&&/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,63}$/.test(e)&&!e.includes("..")?e:null;
}
export function safeName(value:unknown):string|null{
 return typeof value==="string"&&value.trim().length>=1&&value.trim().length<=80&&!/[\u0000-\u001f\u007f]/.test(value)?value.trim():null;
}
export async function jsonBody(req:IncomingMessage):Promise<Record<string,unknown>|null>{
 if(req.headers["content-type"]?.split(";")[0].trim().toLowerCase()!=="application/json")return null;
 let size=0;const chunks:Buffer[]=[];
 for await(const chunk of req){size+=chunk.length;if(size>8192)return null;chunks.push(Buffer.from(chunk));}
 try{const v=JSON.parse(Buffer.concat(chunks).toString("utf8"));return v&&typeof v==="object"&&!Array.isArray(v)?v:null;}catch{return null;}
}
export function allowedMutation(req:IncomingMessage,origins:string[]){
 return req.headers.origin?origins.includes(req.headers.origin):req.headers["sec-fetch-site"]===undefined;
}
function configuredOrigin(raw:string|undefined):string|null{
 try{const u=new URL(raw??"");return u.protocol==="https:"&&u.origin===raw?u.origin:null;}catch{return null;}
}
export function createCustomerAuth(db:Database,origins:string[],cfg:AuthConfig){
 const enabled=/^[a-f0-9]{64}$/i.test(cfg.secret??"");
 const sender=cfg.deliverOtp??(cfg.resendKey&&cfg.emailFrom?createResendOtpSender(cfg.resendKey,cfg.emailFrom):null);
 const generateOtp=cfg.generateOtp??generateSecureOtp;
 const web=configuredOrigin(cfg.webOrigin),api=configuredOrigin(cfg.apiOrigin);
 const canonical=api?api+"/api/v1/auth/google/callback":"";
 const redirect=cfg.googleRedirectUri??canonical;
 const relay=cfg.local===true&&redirect==="http://localhost:4100/api/v1/auth/google/relay";
 const google=enabled&&web&&api&&origins.includes(web)&&cfg.googleClientId&&cfg.googleClientSecret&&(redirect===canonical||relay)?new OAuth2Client(cfg.googleClientId,cfg.googleClientSecret,redirect):null;
 const flows=new Map<string,{nonce:string;verifier:string;expires:number}>();
 const buckets=new Map<string,{n:number;until:number}>();
 function allow(k:string,max:number,window:number){
  const now=Date.now();if(buckets.size>=10000){for(const [key,v] of buckets)if(v.until<=now)buckets.delete(key);}
  if(buckets.size>=10000&&!buckets.has(k))return false;
  let b=buckets.get(k);if(!b||b.until<=now){b={n:0,until:now+window};buckets.set(k,b);}
  return ++b.n<=max;
 }
 const otpDigest=(id:string,code:string)=>createHmac("sha256",cfg.secret??"").update("email-otp:"+id+":"+code).digest("hex");
 const guest=(req:IncomingMessage)=>cfg.guestSecret?guestDigest(cfg.guestSecret,cookieToken(req)):null;
 const authCookies=(session:string)=>[cookieHeader(SESSION,session,sessionAge),cookieHeader("__Host-synexa_guest","",0),cookieHeader(OAUTH,"",0)];
 const redirectWeb=(res:ServerResponse,ok:boolean)=>{res.writeHead(303,{Location:(web??"")+"/account"+(ok?"?login=google":"?error=google"),"Referrer-Policy":"no-referrer"});res.end();};
 return async(req:IncomingMessage,res:ServerResponse,path:string)=>{
  const send=(status:number,value:unknown)=>{res.writeHead(status,{"Content-Type":"application/json; charset=utf-8"});res.end(JSON.stringify(value));};
  if(path==="/api/v1/auth/config"&&req.method==="GET"){send(200,{email:enabled&&!!sender,google:!!google});return;}
  if(!enabled){send(503,{error:"Customer authentication is not configured."});return;}
  if(req.method==="GET"&&path==="/api/v1/auth/google/relay"&&relay&&google){
   const url=new URL(req.url??"/","http://localhost:4100");
   const q=new URLSearchParams();for(const k of ["state","code","error"]){const v=url.searchParams.get(k);if(v&&v.length<4096)q.set(k,v);}
   res.writeHead(303,{Location:canonical+"?"+q.toString(),"Referrer-Policy":"no-referrer"});res.end();return;
  }
  if(req.method==="GET"&&path==="/api/v1/auth/google/callback"){
   if(!google){send(503,{error:"Google login is not configured."});return;}
   const q=new URL(req.url??"/","https://example.invalid").searchParams;
   const state=q.get("state")??"",code=q.get("code");
   const flow=flows.get(state);
   if(!flow||cookie(req,OAUTH)!==state){redirectWeb(res,false);return;}
   flows.delete(state);res.setHeader("Set-Cookie",cookieHeader(OAUTH,"",0));
   if(flow.expires<=Date.now()||!code||q.has("error")){redirectWeb(res,false);return;}
   try{
    const claim=cfg.verifyGoogleIdentity
     ?await cfg.verifyGoogleIdentity({code,codeVerifier:flow.verifier,clientId:cfg.googleClientId!,redirectUri:redirect})
     :await (async()=>{
      const {tokens}=await google.getToken({code,codeVerifier:flow.verifier});
      if(!tokens.id_token)throw new Error("Missing identity");
      return (await google.verifyIdToken({idToken:tokens.id_token,audience:cfg.googleClientId})).getPayload();
     })();
    const email=validEmail(claim?.email);
    // Google is authoritative for Gmail and Workspace addresses. Other email
    // addresses must use Synexa's own OTP to establish control.
    if(!claim||!email||claim.email_verified!==true||(!email.endsWith("@gmail.com")&&!claim.hd)||(claim as unknown as {nonce?:string}).nonce!==flow.nonce||!claim.sub)throw new Error("Invalid identity");
    const token=random();
    const result=await callDbFunction(db,"fn_finish_google_login",[email,safeName(claim.name)??email.split("@")[0].slice(0,80),claim.sub,true,hash(token),guest(req)]);
    if(result.rows[0]?.fn_finish_google_login!==true)throw new Error("Google account unavailable or identity conflict");
    const old=sessionDigest(req);if(old)await callDbFunction(db,"fn_logout_customer",[old]);
    res.setHeader("Set-Cookie",authCookies(token));redirectWeb(res,true);
   }catch{redirectWeb(res,false);}return;
  }
  if(req.method==="GET"&&path==="/api/v1/auth/me"){send(200,{user:await customerSession(db,req)});return;}
  if(req.method!=="POST"){send(405,{error:"Method not allowed."});return;}
  if(!allowedMutation(req,origins)){send(403,{error:"Origin not allowed."});return;}
  const b=await jsonBody(req);if(!b){send(400,{error:"Invalid request."});return;}
  const ip=hash(clientAddress(req,cfg.trustLoopbackProxy===true));
  if(path==="/api/v1/auth/email/start"){
   const email=validEmail(b.email);
   if(!sender){send(503,{error:"Email login is not configured."});return;}
   if(!email){send(400,{error:"Enter a valid email address."});return;}
   if(!allow("start-ip:"+ip,10,3600000)){send(429,{error:"Please try again later."});return;}
   const id=random(),otp=generateOtp();
   if(!/^\d{6}$/.test(otp))throw new Error("OTP generation failed.");
   const startedAt=Date.now();
   const result=await callDbFunction(db,"fn_start_email_login",[email,id,otpDigest(id,otp)]);
   if(result.rows[0]?.fn_start_email_login!==true){send(429,{error:"Please wait before requesting another code."});return;}
   try{await sender(email,otp,id);}catch{
    await callDbFunction(db,"fn_cancel_email_login",[id]);
    send(503,{error:"Could not send a code. Try again in one minute."});return;
   }
   const elapsed=Math.floor((Date.now()-startedAt)/1000);
   send(200,{challengeId:id,expiresIn:Math.max(0,OTP_VALIDITY_SECONDS-elapsed),resendAfter:OTP_RESEND_SECONDS});return;
  }
  if(path==="/api/v1/auth/email/verify"){
   if(!sender){send(503,{error:"Email login is not configured."});return;}
   if(typeof b.challengeId!=="string"||!/^[a-f0-9]{64}$/.test(b.challengeId)||typeof b.code!=="string"||!/^\d{6}$/.test(b.code)||(b.displayName!==undefined&&!safeName(b.displayName))||(b.consent!==undefined&&typeof b.consent!=="boolean")){send(400,{error:"Enter a valid six-digit verification code."});return;}
   if(!allow("verify-ip:"+ip,60,600000)){send(429,{error:"Please try again later."});return;}
   const token=random(),result=await callDbFunction(db,"fn_complete_email_login",[b.challengeId,otpDigest(b.challengeId,b.code),safeName(b.displayName),b.consent===true,hash(token),guest(req)]);
   const status=result.rows[0]?.fn_complete_email_login;
   if(status==="profile_required"){send(200,{ok:false,status:"profile_required"});return;}
   if(status!=="signed_in"){send(400,{error:"Invalid or expired code. Request a new code if needed."});return;}
   const old=sessionDigest(req);if(old)await callDbFunction(db,"fn_logout_customer",[old]);
   res.setHeader("Set-Cookie",authCookies(token));send(200,{ok:true,status:"signed_in"});return;
  }
  if(path==="/api/v1/auth/google/start"){
   if(!google){send(503,{error:"Google login is not configured."});return;}
   if(b.consent!==true){send(400,{error:"Accept the terms first."});return;}
   if(!allow("google:"+ip,20,600000)){send(429,{error:"Please try again later."});return;}
   for(const [k,v] of flows)if(v.expires<Date.now())flows.delete(k);
   if(flows.size>=5000){send(503,{error:"Please try again later."});return;}
   const state=random(),nonce=random(),{codeVerifier,codeChallenge}=await google.generateCodeVerifierAsync();
   if(!codeChallenge)throw new Error("PKCE unavailable");
   flows.set(state,{nonce,verifier:codeVerifier,expires:Date.now()+600000});
   const url=new URL(google.generateAuthUrl({scope:["openid","email","profile"],state,code_challenge:codeChallenge,code_challenge_method:CodeChallengeMethod.S256,prompt:"select_account"}));
   url.searchParams.set("nonce",nonce);
   res.setHeader("Set-Cookie",cookieHeader(OAUTH,state,600));send(200,{url:url.toString()});return;
  }
  if(path==="/api/v1/auth/logout"){
   const digest=sessionDigest(req);if(digest)await callDbFunction(db,"fn_logout_customer",[digest]);
   res.setHeader("Set-Cookie",[cookieHeader(SESSION,"",0),cookieHeader(OAUTH,"",0)]);send(200,{ok:true});return;
  }
  if(path==="/api/v1/auth/profile"){
   const digest=sessionDigest(req),name=safeName(b.displayName),language=safeName(b.language);
   if(!digest||!await customerSession(db,req)){send(401,{error:"Sign in first."});return;}
   if(!name||!language||language.length>40){send(400,{error:"Invalid profile."});return;}
   await callDbFunction(db,"fn_update_customer_profile",[digest,name,language]);send(200,{ok:true});return;
  }
  send(404,{error:"Not found."});
 };
}
