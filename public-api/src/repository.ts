import {parseCouncil,type PublicCouncil,type PublicCatalog} from "../../customer/src/catalog-contract.ts";
export type SynexaSchema = "synexadev" | "synexa";
export interface Database {
  schema: SynexaSchema;
  query(sql:string,params?:unknown[]):Promise<{rows:Record<string,unknown>[]}>;
}

export function schemaName(db:Pick<Database,"schema">):string {
  if(db.schema!=="synexadev"&&db.schema!=="synexa")throw new Error("Invalid Synexa schema.");
  return '"' + db.schema + '"';
}
// Only allow these fixed SQL function signatures. All table access and DML
// live in the Liquibase SQL definitions, not in server code.
const signatures={
 fn_health:[],
 fn_get_public_councils:[],
 fn_get_public_council:["text"],
 fn_get_admin_publication:["text"],
 fn_publish_council:["jsonb"],
 fn_unpublish_council:["text"],
 fn_get_council_polls:["text","text"],
 fn_cast_guest_vote:["text","integer","text","text","text"],
 fn_start_email_login:["text","text","text"],
 fn_cancel_email_login:["text"],
 fn_complete_email_login:["text","text","text","boolean","text","text"],
 fn_finish_email_login:["text","text","text","boolean","text","text"],
 fn_finish_google_login:["text","text","text","boolean","text","text"],
 fn_customer_session:["text"],
 fn_logout_customer:["text"],
 fn_update_customer_profile:["text","text","text"],
 fn_get_account_polls:["text","text"],
 fn_cast_account_vote:["text","integer","text","text","text"],
 fn_list_bookmarks:["text"],
 fn_set_bookmark:["text","text","boolean"],
 fn_suggest_topic:["text","text","text","text"],
 fn_list_topics:["text"],
 fn_vote_topic:["text","bigint","boolean"],
 fn_set_topic_follow:["text","bigint","boolean"],
 fn_list_followed_topics:["text"],
 fn_list_customer_votes:["text"],
 fn_list_comments:["text"],
 fn_submit_comment:["text","text","text"],
 fn_submit_thread_comment:["text","text","text","text","text","bigint"],
 fn_read_comment_thread:["text","bigint","bigint"],
 fn_comment_approval_required:[],
 fn_post_thread_comment:["text","text","text","text","text","bigint"],
 fn_list_comment_moderation:["text","bigint"],
 fn_set_comment_visibility:["text","bigint","boolean"],
 fn_guest_suggest_topic:["text","text","text","text"],
 fn_guest_vote_topic:["text","bigint","boolean"],
 fn_list_public_topics:["text","text"],
 fn_list_approved_topics:["text"],
 fn_complete_topic:["text","bigint","text"],
 fn_account_settings:["text"],
 fn_save_notification_preferences:["text","boolean","boolean"],
 fn_revoke_other_sessions:["text"],
 fn_request_account_deletion:["text","boolean"],
 fn_list_notifications:["text","bigint"],
 fn_read_notifications:["text","bigint"],
 fn_report_comment:["text","text","bigint","text"],
 fn_list_reports:["text"],
 fn_resolve_report:["text","bigint","text"],
 fn_list_moderation_audit:["text"],
 fn_is_moderator:["text"],
 fn_moderation_queue:["text"],
 fn_moderate_item:["text","text","bigint","boolean"]
} as const;
type DatabaseFunction=keyof typeof signatures;
export async function callDbFunction(db:Database,name:DatabaseFunction,args:unknown[]=[]){
  if(!Object.hasOwn(signatures,name)||args.length!==signatures[name].length)throw new Error("Invalid database function call.");
  const params=signatures[name].map((type,i)=>"$"+(i+1)+"::"+type).join(",");
  return db.query("SELECT * FROM "+schemaName(db)+"."+name+"("+params+")",args);
}
function customerDocument(value:unknown):PublicCouncil{
  const council=parseCouncil(value);
  return {...council,media:council.media.debate?{debate:council.media.debate}:{}};
}
export async function databaseHealth(db:Database){
  const result=await callDbFunction(db,"fn_health");
  if(result.rows[0]?.fn_health!==true)throw new Error("Database unavailable.");
}
export async function listPublic(db:Database):Promise<PublicCatalog>{
  const result=await callDbFunction(db,"fn_get_public_councils");
  return {schema:1,councils:result.rows.map(row=>customerDocument(row.document))};
}
export async function getPublic(db:Database,slug:string):Promise<PublicCouncil|null>{
  const result=await callDbFunction(db,"fn_get_public_council",[slug]);
  return result.rows[0]?customerDocument(result.rows[0].document):null;
}
// Administrative metadata is never routed through the public HTTP API.
export async function getAdminPublication(db:Database,slug:string):Promise<PublicCouncil|null>{
  const result=await callDbFunction(db,"fn_get_admin_publication",[slug]);
  return result.rows[0]?parseCouncil(result.rows[0].document):null;
}
export async function publish(db:Database,source:unknown){
  const council=parseCouncil(source);
  const result=await callDbFunction(db,"fn_publish_council",[JSON.stringify(council)]);
  if(result.rows[0]?.fn_publish_council!==true)throw new Error("Publication was not created.");
  return council;
}
export async function unpublish(db:Database,slug:string){
  if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))throw new Error("Invalid council slug.");
  const result=await callDbFunction(db,"fn_unpublish_council",[slug]);
  return result.rows[0]?.fn_unpublish_council===true;
}
