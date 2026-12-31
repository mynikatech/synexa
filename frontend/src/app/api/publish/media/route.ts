import {createReadStream} from "node:fs";
import {realpath,stat} from "node:fs/promises";
import path from "node:path";
import {Readable} from "node:stream";
import {renderAccessAllowed} from "../../../../lib/video-render";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const filenames=["full-debate.mp4","condensed-debate.mp4","social-reel.mp4","thumbnail.webp"];
const headers={"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Cross-Origin-Resource-Policy":"same-origin"};
async function serve(r:Request,head=false){
 const site=r.headers.get("sec-fetch-site");
 if(!renderAccessAllowed(r.headers,process.env.SYNEXA_LOCAL_RENDER==="1")||(site&&site!=="same-origin"&&site!=="none"))return new Response(null,{status:403,headers});
 const params=new URL(r.url).searchParams,slug=params.get("slug")??"",asset=params.get("asset")??"";
 if(!/^syn-\d{6,12}$/.test(slug)||!filenames.includes(asset))return new Response(null,{status:400,headers});
 try{
  const root=await realpath(path.join(process.cwd(),"..","data","publish-inbox"));
  const file=await realpath(path.join(root,slug,asset));
  const rel=path.relative(root,file);
  if(rel.startsWith(".."+path.sep)||rel===".."||path.isAbsolute(rel))return new Response(null,{status:404,headers});
  const info=await stat(file);if(!info.isFile()||info.size<=0)return new Response(null,{status:404,headers});
  const size=info.size;let start=0,end=size-1;
  const range=r.headers.get("range");
  if(range){
   const match=/^bytes=(\d*)-(\d*)$/.exec(range);
   if(!match||(!match[1]&&!match[2]))return new Response(null,{status:416,headers:{...headers,"Content-Range":"bytes */"+size}});
   start=match[1]?Number(match[1]):Math.max(0,size-Number(match[2]));
   end=match[1]&&match[2]?Math.min(size-1,Number(match[2])):size-1;
   if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||start>=size||end<start)return new Response(null,{status:416,headers:{...headers,"Content-Range":"bytes */"+size}});
  }
  const responseHeaders:Record<string,string>={...headers,"Content-Type":asset==="thumbnail.webp"?"image/webp":"video/mp4","Accept-Ranges":"bytes","Content-Length":String(end-start+1)};
  if(range)responseHeaders["Content-Range"]="bytes "+start+"-"+end+"/"+size;
  return new Response(head?null:Readable.toWeb(createReadStream(file,{start,end})) as ReadableStream<Uint8Array>,{status:range?206:200,headers:responseHeaders});
 }catch{return new Response(null,{status:404,headers});}
}
export async function GET(r:Request){return serve(r);}
export async function HEAD(r:Request){return serve(r,true);}
