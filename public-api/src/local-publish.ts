// Administrator-only local command. Not reachable via the customer API.
import {randomUUID} from "node:crypto";
import {mkdir,copyFile,open,rename,rm} from "node:fs/promises";
import path from "node:path";
import {parseCouncil} from "../../customer/src/catalog-contract.ts";
import {connect,validateDatabaseLogin,validateDatabaseTarget} from "./db.ts";
import {publish,unpublish,getAdminPublication} from "./repository.ts";
import {containedFile,localMediaOrigin,mediaNames,mediaRoot,safeSlug} from "./local-media.ts";

const inboxRoot=path.resolve(process.cwd(),"../data/publish-inbox");
async function main(){
  const value=process.env.DATABASE_URL;
  if(!value)throw new Error("Configure the local publisher environment.");
  const url=new URL(value);
  validateDatabaseTarget(value,"local");validateDatabaseLogin(value,"local","app");
  if(url.hostname!=="127.0.0.1"||url.port!=="5432"||!url.password||url.password==="REPLACE_ME"||url.search||url.hash)throw new Error("Publisher must use the local application login.");
  process.env.DB_ENVIRONMENT="local";
  process.stdin.setEncoding("utf8");
  let input="";
  for await(const chunk of process.stdin){input+=chunk.toString();if(input.length>120000)throw new Error("Request too large.");}
  const request=JSON.parse(input);
  if(!safeSlug(request.slug))throw new Error("Invalid council reference.");
  const {db,close}=connect();
  try{
    if(request.action==="status"){console.log(JSON.stringify({published:await getAdminPublication(db,request.slug)}));return;}
    if(request.approved!==true)throw new Error("Approval required.");
    if(request.action==="unpublish"){console.log(JSON.stringify({unpublished:await unpublish(db,request.slug)}));return;}
    if(request.action!=="publish"||!Array.isArray(request.assets)||new Set(request.assets).size!==request.assets.length||request.assets.some((k:unknown)=>typeof k!=="string"||!Object.hasOwn(mediaNames,k)))throw new Error("Invalid publication request.");
    const council=parseCouncil({...request.council,slug:request.slug,publishedAt:new Date().toISOString()});
    if(council.coverUrl||council.media.debate||council.media.condensed||council.media.teaser)throw new Error("Use the local asset selection.");
    const selected=request.assets as (keyof typeof mediaNames)[];
    if(council.positions.length!==council.participantCount)throw new Error("Invalid publication: include every participant's recorded perspective or explicitly describe an unavailable response.");
    if(!selected.includes("debate")&&request.textOnly!==true)throw new Error("Approval required for intentional text-only publication.");
    if(selected.length){
      const root=mediaRoot();
      const version="v-"+randomUUID();
      const parent=path.join(root,"councils",request.slug);
      const build=path.join(parent,".staging-"+version);
      const final=path.join(parent,version);
      await mkdir(build,{recursive:true});
      try{
        for(const key of selected){
          const file=mediaNames[key];
          const source=await containedFile(inboxRoot,path.join(request.slug,file));
          const handle=await open(source.candidate,"r");
          const bytes=Buffer.alloc(12);
          try{await handle.read(bytes,0,12,0);}finally{await handle.close();}
          const valid=key==="cover"?bytes.subarray(0,4).toString()==="RIFF"&&bytes.subarray(8,12).toString()==="WEBP":bytes.subarray(4,8).toString()==="ftyp";
          if(!valid)throw new Error("Wrong file type for "+file+".");
          await copyFile(source.candidate,path.join(build,file));
          const publicUrl=localMediaOrigin+"/media/councils/"+request.slug+"/"+version+"/"+file;
          if(key==="cover")council.coverUrl=publicUrl;else council.media[key]=publicUrl;
        }
        await rename(build,final);
      }catch(error){await rm(build,{recursive:true,force:true});throw error;}
      // On DB failure do not delete the renamed files: the commit outcome might
      // be uncertain. Orphan files cannot be served by the public API.
    }
    console.log(JSON.stringify({published:await publish(db,council)}));
  }finally{await close();}
}
main().catch(error=>{
  const code=(error as {code?:string})?.code;
  const messages:Record<string,string> = {
    "28P01":"Database password or application login rejected. Check synexa.env.",
    "28000":"Database login is not authorized. Check synexa.env.",
    "42501":"Database permission refused. Apply Liquibase 020-application-dml as the migration user.",
    "42P01":"Required database table is missing. Verify Liquibase migrations and the schema.",
    "3D000":"The local Synexa database does not exist.",
    "ECONNREFUSED":"Could not connect to local PostgreSQL. Verify the service is running.",
    "ETIMEDOUT":"Local database connection timed out.",
    "ENOENT":"A selected asset or local folder was not found. Refresh the inbox.",
    "EACCES":"Local asset access was denied. Check folder permissions.",
    "EPERM":"Local asset operation was denied. Check folder permissions.",
    "ENOSPC":"Insufficient disk space for published media."
  };
  const known=error instanceof Error&&/^(Invalid|Publisher|Configure|Approval|Wrong|Media|Use the|Publication|Request|DATABASE_URL must)/.test(error.message);
  console.error(code&&messages[code]?messages[code]:known?error.message:"Local publication failed. Verify the application login, schema and local assets.");
  process.exitCode=1;
});
