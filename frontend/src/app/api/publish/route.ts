import {NextResponse} from "next/server";
import {renderAccessAllowed} from "@/lib/video-render";
import {spawn} from "node:child_process";
import {existsSync} from "node:fs";
import {mkdir,readdir} from "node:fs/promises";
import path from "node:path";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const root=path.resolve(process.cwd(),"..");
const envFile=path.join(root,"server/scripts/env/local/https/synexa.env");
const allowed=(r:Request,mutation=false)=>renderAccessAllowed(r.headers,process.env.SYNEXA_LOCAL_RENDER==="1",mutation);
const json=(v:unknown,status=200)=>NextResponse.json(v,{status,headers:{"Cache-Control":"no-store"}});
const slugOK=(s:unknown):s is string=>typeof s==="string"&&/^syn-\d{6,12}$/.test(s);
const filenames=["full-debate.mp4","condensed-debate.mp4","social-reel.mp4","thumbnail.webp"];
export async function GET(r:Request){
  if(!allowed(r))return json({error:"Start the local admin studio with npm run dev:video."},403);
  const slug=new URL(r.url).searchParams.get("slug");
  if(!slugOK(slug))return json({error:"Invalid council reference."},400);
  const inbox=path.join(root,"data","publish-inbox",slug);
  try{
    await mkdir(inbox,{recursive:true});
    const files=(await readdir(inbox,{withFileTypes:true})).filter(f=>f.isFile()&&filenames.includes(f.name)).map(f=>f.name);
    return json({inbox,files,configured:existsSync(envFile)});
  }catch{return json({error:"Could not read the local publication inbox."},500);}
}
function invoke(payload:string):Promise<unknown>{
  return new Promise((resolve,reject)=>{
    // Use the same explicit local app configuration as the customer API.
    const env={...process.env,DB_ENVIRONMENT:"local"};delete (env as Record<string,string|undefined>).DATABASE_URL;
    const child=spawn(process.execPath,["--env-file="+envFile,"--import","tsx","src/local-publish.ts"],{cwd:path.join(root,"public-api"),env,windowsHide:true,stdio:["pipe","pipe","pipe"]});
    let out="",err="";
    child.stdout.on("data",v=>{if(out.length<200000)out+=v.toString();});
    child.stderr.on("data",v=>{if(err.length<2000)err+=v.toString();});
    child.on("error",()=>reject(new Error("Could not start the local publisher.")));
    child.stdin.on("error",()=>{});
    child.on("close",code=>{if(code!==0)return reject(new Error(err.trim().slice(0,500)||"Local publisher failed."));try{resolve(JSON.parse(out));}catch{reject(new Error("Publisher result could not be read. Refresh publication status before retrying."));}});
    child.stdin.end(payload);
  });
}
export async function POST(r:Request){
  if(!allowed(r,true))return json({error:"Local admin publishing only."},403);
  if(!existsSync(envFile))return json({error:"Configure synexa.env using the application database login first."},400);
  try{
    const reader=r.body?.getReader();if(!reader)return json({error:"Missing request."},400);
    const decoder=new TextDecoder();let size=0,text="";
    while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>120000){await reader.cancel();return json({error:"Request too large."},413);}text+=decoder.decode(value,{stream:true});}
    text+=decoder.decode();
    const v=JSON.parse(text);
    if(!slugOK(v.slug)||!["status","publish","unpublish"].includes(v.action))return json({error:"Invalid request."},400);
    return json(await invoke(text));
  }catch(error){return json({error:error instanceof Error?error.message:"Publishing failed."},400);}
}
