import pg from "pg";
import type {Database,SynexaSchema} from "./repository.ts";
export function schemaForEnvironment(environment:string):SynexaSchema{
  if(environment==="local"||environment==="dev")return "synexadev";
  if(environment==="prod")return "synexa";
  throw new Error("Invalid DB_ENVIRONMENT. Expected local, dev or prod.");
}
export function databaseForEnvironment(environment:string):string {
  switch(environment){
    case "local":return "synexa_dev";
    case "dev":return "synexa_dev";
    case "prod":return "synexa";
    default:throw new Error("Invalid DB_ENVIRONMENT. Expected local, dev or prod.");
  }
}
export function validateDatabaseTarget(connectionString:string, environment:string){
  const target=databaseForEnvironment(environment);
  const url=new URL(connectionString);
  if(!["postgres:","postgresql:"].includes(url.protocol) || url.pathname!=="/"+target ||
    [...url.searchParams.keys()].some(key=>["database","databasename","dbname","user"].includes(key.toLowerCase()))) {
    throw new Error("DATABASE_URL must target the dedicated "+target+" database.");
  }
}
export function loginForEnvironment(environment:string, access:"app"|"migration"):string {
  databaseForEnvironment(environment);
  return access==="app"
    ? (environment==="prod"?"synexa_app_prod":"synexa_app_dev")
    : (environment==="prod"?"synexa_prod_user":"synexa_dev_user");
}
export function validateDatabaseLogin(connectionString:string, environment:string, access:"app"|"migration"){
  const expected=loginForEnvironment(environment,access);
  if(decodeURIComponent(new URL(connectionString).username)!==expected){
    throw new Error("DATABASE_URL must use the "+expected+" login for this process.");
  }
}
export function connect(){
  const connectionString=process.env.DATABASE_URL;
  if(!connectionString)throw new Error("Set DATABASE_URL for the PostgreSQL database hosting the Synexa schema.");
  const environment=process.env.DB_ENVIRONMENT||"local";
  validateDatabaseTarget(connectionString,environment);
  validateDatabaseLogin(connectionString,environment,"app");
  const schema=schemaForEnvironment(environment);
  const pool=new pg.Pool({connectionString,max:8,connectionTimeoutMillis:5000,statement_timeout:10000});
  pool.on("error",()=>console.error("Unexpected PostgreSQL connection error."));
  const db:Database={schema,query:async(sql,params)=>pool.query(sql,params)};
  return {db,close:()=>pool.end()};
}
