import {createReadStream} from "node:fs";
import {realpath,stat} from "node:fs/promises";
import path from "node:path";
import type {IncomingMessage,ServerResponse} from "node:http";
import {pipeline} from "node:stream/promises";
import {getPublic,type Database} from "./repository.ts";

export const mediaNames = {debate:"full-debate.mp4",condensed:"condensed-debate.mp4",teaser:"social-reel.mp4",cover:"thumbnail.webp"} as const;
export const localMediaOrigin = "https://api.synexa.local";
export function mediaRoot(){return path.resolve(process.env.SYNEXA_MEDIA_ROOT || path.join(process.cwd(),"../data/media"));}
export function safeSlug(slug:unknown):slug is string{return typeof slug==="string"&&slug.length<=100&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug);}
export function safeMediaPath(root:string,part:string){const resolved=path.resolve(root,part);const rel=path.relative(root,resolved);if(!rel||rel===".."||rel.startsWith(".."+path.sep)||path.isAbsolute(rel))throw new Error("Invalid media path.");return resolved;}
export async function containedFile(root:string,part:string){
  const base=await realpath(root);
  const candidate=await realpath(safeMediaPath(base,part));
  safeMediaPath(base,path.relative(base,candidate));
  const info=await stat(candidate);
  if(!info.isFile()||info.size<=0)throw new Error("Media file missing.");
  return {candidate,size:info.size};
}
export function byteRange(header:string|undefined,size:number):{start:number;end:number}|null {
  if(!header)return null;
  const m=/^bytes=(\d*)-(\d*)$/.exec(header);
  if(!m||(!m[1]&&!m[2]))throw new Error("Invalid range.");
  let start=m[1]?Number(m[1]):Math.max(0,size-Number(m[2]));
  let end=m[1]&&m[2]?Math.min(size-1,Number(m[2])):size-1;
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||start>=size||end<start)throw new Error("Invalid range.");
  return {start,end};
}
export async function serveLocalMedia(req:IncomingMessage,res:ServerResponse,db:Database,requestPath:string,root:string){
  const match=/^\/media\/councils\/([a-z0-9]+(?:-[a-z0-9]+)*)\/(v-[0-9a-f-]{36})\/(full-debate\.mp4|thumbnail\.webp)$/.exec(requestPath);
  const notFound=()=>{res.writeHead(404);res.end();};
  if(!match||!safeSlug(match[1]))return notFound();
  // Only the currently published revision may be served; stale and orphan copies stay private.
  const council=await getPublic(db,match[1]);
  const url=localMediaOrigin+requestPath;
  if(!council||![council.coverUrl,council.media.debate].includes(url))return notFound();
  let file:{candidate:string;size:number};
  try{file=await containedFile(root,requestPath.slice("/media/".length));}catch{return notFound();}
  const size=file.size;
  let range:{start:number;end:number}|null;
  try{range=byteRange(req.headers.range,size);}catch{res.writeHead(416,{"Content-Range":"bytes */"+size,"Accept-Ranges":"bytes"});res.end();return;}
  const headers:Record<string,string|number>={"Content-Type":match[3]==="thumbnail.webp"?"image/webp":"video/mp4","Accept-Ranges":"bytes","Content-Length":range?range.end-range.start+1:size,"Cache-Control":"no-store"};
  if(range)headers["Content-Range"]="bytes "+range.start+"-"+range.end+"/"+size;
  res.writeHead(range?206:200,headers);
  if(req.method==="HEAD"){res.end();return;}
  try{await pipeline(createReadStream(file.candidate,range??undefined),res);}catch{res.destroy();}
}
