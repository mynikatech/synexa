import "./env.ts";
import {connect} from "./db.ts";
import {publish,unpublish} from "./repository.ts";
import {readFile} from "node:fs/promises";
const [command,value,confirmation]=process.argv.slice(2);
if(!(command==="publish"||command==="unpublish")||!value||confirmation!=="--confirm-public"){
  console.error("Usage: npm run publish -- file.json --confirm-public | npm run unpublish -- slug --confirm-public");process.exit(1);
}
const {db,close}=connect();
try{
  if(command==="publish"){const item=await publish(db,JSON.parse(await readFile(value,"utf8")));console.log("Published/scheduled:",item.slug);}
  else if(command==="unpublish"){console.log(await unpublish(db,value)?"Unpublished.":"No published council with that slug.");}
}catch(e){console.error(e instanceof Error?e.message:"Operation failed.");process.exitCode=1;}
finally{await close();}
