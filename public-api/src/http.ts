import {createServer} from "node:http";
import type {Database} from "./repository.ts";
import {getPublic,listPublic,databaseHealth} from "./repository.ts";
import {createGuestVoting,type GuestVotingConfig} from "./guest-voting.ts";
import {createCustomerAuth,type AuthConfig} from "./customer-auth.ts";
import {createCustomerEngagement} from "./customer-engagement.ts";
import {createSeo,type SeoConfig} from "./seo.ts";
import {serveLocalMedia} from "./local-media.ts";
export function createApp(db:Database,allowedOrigins:string[],localMediaRoot?:string,guestVoting:GuestVotingConfig={},auth:AuthConfig={},seo?:SeoConfig){
  const handleAuth=createCustomerAuth(db,allowedOrigins,auth);
  const handleEngagement=createCustomerEngagement(db,allowedOrigins,guestVoting);
  const handlePoll=createGuestVoting(db,allowedOrigins,guestVoting);
  const handleSeo=createSeo(db,seo);
  return createServer({requestTimeout:30000,headersTimeout:10000,keepAliveTimeout:5000,maxHeaderSize:16384},async(req,res)=>{
    const origin=req.headers.origin;
    res.setHeader("Vary","Origin");res.setHeader("X-Content-Type-Options","nosniff");
    res.setHeader("Cache-Control","no-store");res.setHeader("Referrer-Policy","no-referrer");res.setHeader("X-Frame-Options","DENY");
    if(origin&&allowedOrigins.includes(origin)){res.setHeader("Access-Control-Allow-Origin",origin);res.setHeader("Access-Control-Allow-Methods","GET, HEAD, POST, OPTIONS");res.setHeader("Access-Control-Allow-Headers","Accept, Content-Type, Range");res.setHeader("Access-Control-Allow-Credentials","true");res.setHeader("Access-Control-Expose-Headers","Accept-Ranges, Content-Range, Content-Length");}
    const send=(status:number,value:unknown)=>{res.writeHead(status,{"Content-Type":"application/json; charset=utf-8"});res.end(JSON.stringify(value));};
    if(req.method==="OPTIONS"){if(origin&&!allowedOrigins.includes(origin)){send(403,{error:"Origin not allowed."});return;}res.writeHead(204);res.end();return;}
    const path=(req.url||"").split("?")[0];
    if(localMediaRoot&&path.startsWith("/media/")&&(req.method==="GET"||req.method==="HEAD")){
      try{await serveLocalMedia(req,res,db,path,localMediaRoot);}catch{if(!res.headersSent)send(503,{error:"Media unavailable."});else res.destroy();}
      return;
    }
    if(path.startsWith("/api/v1/auth/")||path.startsWith("/api/v1/engagement/")){
      try{await (path.startsWith("/api/v1/auth/")?handleAuth:handleEngagement)(req,res,path);}catch(error){console.error("Customer request failed:",error instanceof Error?error.name:"Unknown");if(!res.headersSent)send(503,{error:"Customer service unavailable."});else res.destroy();}
      return;
    }
    const pollMatch=/^\/api\/v1\/councils\/([a-z0-9]+(?:-[a-z0-9]+)*)\/polls$/.exec(path);
    if(pollMatch&&pollMatch[1].length<=100){
      try{await handlePoll(req,res,pollMatch[1]);}catch(error){console.error("Audience poll request failed:",error instanceof Error?error.name:"Unknown");if(!res.headersSent)send(503,{error:"Audience poll unavailable. Please try again."});else res.destroy();}
      return;
    }
    try{if(await handleSeo(req,res,path))return;}catch{if(!res.headersSent)send(503,{error:"Public page unavailable."});else res.destroy();return;}
    if(req.method!=="GET"){res.setHeader("Allow","GET, OPTIONS");send(405,{error:"Method not allowed."});return;}
    try{
      if(path==="/health"){await databaseHealth(db);send(200,{status:"ok"});return;}
      if(path==="/api/v1/councils"){send(200,await listPublic(db));return;}
      const match=/^\/api\/v1\/councils\/([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(path);
      if(match){const item=await getPublic(db,match[1]);send(item?200:404,item||{error:"Council not found."});return;}
      send(404,{error:"Not found."});
    }catch(error){console.error("Public API database/request failure:",error instanceof Error?error.name:"Unknown");send(503,{error:"Public council service unavailable."});}
  });
}
