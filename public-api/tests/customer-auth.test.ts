import {test} from "node:test";
import {createHash,createHmac} from "node:crypto";
import assert from "node:assert/strict";
import {PGlite} from "@electric-sql/pglite";
import {readFile} from "node:fs/promises";
import {createApp} from "../src/http.ts";
import {publish,type Database} from "../src/repository.ts";

test("OTP, guest conversion, registered voting, topic moderation, comments and bookmarks",async()=>{
 const engine=new PGlite();
 const db:Database={schema:"synexadev",query:async(sql,params)=>engine.query<Record<string,unknown>>(sql,params)};
 const expand=(s:string)=>s.replaceAll("${schemaName}","synexadev").replaceAll("${appRole}","synexa_app_dev");
 const sql=async(path:string)=>engine.exec(expand(await readFile(new URL("../../DB/liquibase/"+path,import.meta.url),"utf8")));
 let server:ReturnType<typeof createApp>|undefined;
 try{
  await engine.exec("CREATE ROLE synexa_dev_user LOGIN; CREATE ROLE synexa_app_dev LOGIN; CREATE SCHEMA synexadev AUTHORIZATION synexa_dev_user; SET ROLE synexa_dev_user;");
  for(const f of ["010-tables","020-indexes","030-foreign-keys","040-validation-constraints","050-reference-data"])await sql("baseline/sql/"+f+".sql");
  await engine.exec("CREATE TABLE synexadev.databasechangelog(id text);CREATE TABLE synexadev.databasechangeloglock(id int);");
  for(const f of ["020-application-dml","030-anonymous-voting","040-council-functions","050-customer-authentication","060-customer-engagement","070-optional-registration","080-comment-publication-policy","090-registration-completion"])await sql("sql/"+f+".sql");
  await engine.exec("SELECT synexadev.fn_set_comment_approval_required(true);");
  await engine.exec("RESET ROLE; SET ROLE synexa_app_dev;");
  const sample=JSON.parse(await readFile(new URL("../examples/demo-council.json",import.meta.url),"utf8"));
  await publish(db,sample);
  const delivered=new Map<string,{code:string;id:string}>();
  let mockCode=10000;
  const generateOtp=()=>String(++mockCode).padStart(6,"0");
  server=createApp(db,["https://synexa.local"],undefined,{secret:"ab".repeat(32)},{secret:"ab".repeat(32),guestSecret:"ab".repeat(32),generateOtp,deliverOtp:async(email,code,id)=>{delivered.set(email,{code,id});if(email==="delivery-fails@example.test")throw new Error("fake provider error");}});
  await new Promise<void>(r=>server!.listen(0,"127.0.0.1",r));
  const addr=server.address();assert(addr&&typeof addr!=="string");
  const base="http://127.0.0.1:"+addr.port+"/api/v1",origin="https://synexa.local";
  const request=(path:string,body?:unknown,cookie="",from=origin)=>fetch(base+path,{method:body===undefined?"GET":"POST",headers:{Origin:from,Cookie:cookie,"Content-Type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const polls="/councils/"+sample.slug+"/polls";
  const guest=(await request(polls)).headers.get("set-cookie")!.split(";")[0];
  assert.equal((await request(polls,{revision:1,ballotType:"assessment",optionKey:"agree"},guest)).status,200);
  const email="new@example.test";
  const before=await engine.query("SELECT 1 FROM synexadev.users WHERE email=$1",[email]);assert.equal(before.rows.length,0);
  let response=await request("/auth/email/start",{email});assert.equal(response.status,200);
  const start=await response.json();const {challengeId}=start;
  assert.deepEqual(Object.keys(start).sort(),["challengeId","expiresIn","resendAfter"]);
  assert(start.expiresIn>0&&start.expiresIn<=300);assert.equal(start.resendAfter,60);
  assert.equal(delivered.get(email)?.id,challengeId);
  const persisted=(await engine.query<{secret_digest:string;duration:number}>("SELECT secret_digest,extract(epoch from (expires_at-created_at))::int AS duration FROM synexadev.auth_challenges WHERE challenge_key=$1",[challengeId])).rows[0];
  assert.equal(persisted.duration,300);
  assert.equal(persisted.secret_digest,createHmac("sha256","ab".repeat(32)).update("email-otp:"+challengeId+":"+delivered.get(email)!.code).digest("hex"));
  assert.notEqual(persisted.secret_digest,delivered.get(email)?.code);
  assert.equal((await engine.query("SELECT 1 FROM synexadev.users WHERE email=$1",[email])).rows.length,0);
  assert.equal((await request("/auth/email/start",{email})).status,429);
  const verify={challengeId,code:delivered.get(email)?.code,displayName:"A reader",consent:true};
  assert.equal((await request("/auth/email/verify",{...verify,code:verify.code==="000000"?"111111":"000000"},guest)).status,400);
  assert.equal((await request("/auth/email/verify",verify,guest,"https://foreign.example")).status,403);
  response=await request("/auth/email/verify",verify,guest);assert.equal(response.status,200);
  const account=response.headers.getSetCookie().find(v=>v.startsWith("__Host-synexa_session="))!.split(";")[0];
  assert.match(account,/^__Host-synexa_session=[a-f0-9]{64}$/);
  const sessionCookie=response.headers.getSetCookie().find(v=>v.startsWith("__Host-synexa_session="))!;
  for(const flag of ["Secure","HttpOnly","SameSite=Lax","Path=/"])assert(sessionCookie.includes(flag));
  assert.equal((await request("/auth/email/verify",verify,guest)).status,400);
  assert.equal((await(await request("/auth/me",undefined,account)).json()).user.email,email);
  let data=await(await request(polls,undefined,account)).json();assert.equal(data.ballots[0].selected,"agree");
  assert.equal((await request(polls,{revision:1,ballotType:"assessment",optionKey:"disagree"},account)).status,200);
  data=await(await request(polls,undefined,account)).json();assert.equal(data.ballots[0].total,1);assert.equal(data.ballots[0].selected,"disagree");
  assert.equal((await request("/engagement/voting-history")).status,401);
  const history=await(await request("/engagement/voting-history",undefined,account)).json();
  assert.equal(history.votes.length,1);assert.equal(history.votes[0].choice,"Disagree");assert.equal(history.votes[0].current_revision,true);
  assert.equal((await request("/engagement/bookmarks",{slug:sample.slug,saved:true},account)).status,200);
  assert.equal((await(await request("/engagement/bookmarks",undefined,account)).json()).bookmarks.length,1);
  assert.equal((await request("/engagement/topics",{category:"sport",question:"Should we host the Olympics?",context:"A suggestion"},account)).status,200);
  assert.equal((await(await request("/engagement/topics")).json()).topics.length,0);
  const comments="/engagement/councils/"+sample.slug+"/comments";
  assert.equal((await request(comments,{body:"An interesting debate."},account)).status,200);
  assert.equal((await(await request(comments)).json()).comments.length,0);
  assert.equal((await request("/engagement/moderation",undefined,account)).status,403);
  await assert.rejects(()=>engine.query("SELECT synexadev.fn_grant_customer_moderator($1)",[email]));
  await engine.exec("RESET ROLE; SET ROLE synexa_dev_user;");
  await engine.query("SELECT synexadev.fn_grant_customer_moderator($1)",[email]);
  await engine.exec("RESET ROLE; SET ROLE synexa_app_dev;");
  const items=(await(await request("/engagement/moderation",undefined,account)).json()).items;
  assert.equal(items.length,2);
  for(const item of items)assert.equal((await request("/engagement/moderation",{kind:item.kind,id:item.id,approve:true},account)).status,200);
  const topics=(await(await request("/engagement/topics")).json()).topics;assert.equal(topics.length,1);
  assert.equal((await request("/engagement/topic-vote",{id:topics[0].id,voted:true},account)).status,200);
  assert.equal((await(await request("/engagement/topics",undefined,account)).json()).topics[0].votes,1);
  assert.equal((await request("/engagement/topic-follow",{id:topics[0].id,followed:true})).status,401);
  assert.equal((await request("/engagement/followed-topics")).status,401);
  for(let i=0;i<2;i++)assert.equal((await request("/engagement/topic-follow",{id:topics[0].id,followed:true},account)).status,200);
  assert.equal((await(await request("/engagement/followed-topics",undefined,account)).json()).topics.length,1);
  const followed=(await(await request("/engagement/topics",undefined,account)).json()).topics[0];
  assert.equal(followed.followed,true);assert.equal(followed.votes,1);assert.equal(followed.voted,true);
  assert.equal((await(await request("/engagement/topics")).json()).topics[0].followed,false);
  assert.equal((await request("/engagement/topic-follow",{id:topics[0].id,followed:false},account)).status,200);
  assert.equal((await(await request("/engagement/followed-topics",undefined,account)).json()).topics.length,0);
  assert.equal((await(await request(comments)).json()).comments.length,1);
  assert.equal((await request("/auth/logout",{},account)).status,200);
  assert.equal((await(await request("/auth/me",undefined,account)).json()).user,null);
  assert.equal((await request("/engagement/bookmarks",undefined,account)).status,401);
  assert.equal((await request("/engagement/voting-history",undefined,account)).status,401);
  // Simulate the passage of time only in this ephemeral test database.
  const age=async(id:string,seconds:number)=>engine.query("UPDATE synexadev.auth_challenges SET created_at=created_at-make_interval(secs=>$2),expires_at=expires_at-make_interval(secs=>$2) WHERE challenge_key=$1",[id,seconds]);
  const begin=async(email:string)=>{const r=await request("/auth/email/start",{email});assert.equal(r.status,200);const {challengeId}=await r.json();return {challengeId,code:delivered.get(email)!.code,displayName:"Test reader",consent:true};};
  const expired=await begin("expired@example.test");await age(expired.challengeId,301);
  assert.equal((await request("/auth/email/verify",expired)).status,400);
  const exhausted=await begin("attempts@example.test");
  for(let i=0;i<5;i++)assert.equal((await request("/auth/email/verify",{...exhausted,code:"999999"})).status,400);
  assert.equal((await request("/auth/email/verify",exhausted)).status,400);
  const resend=await begin("resend@example.test");await age(resend.challengeId,61);
  const replacement=await begin("resend@example.test");
  assert.notEqual(replacement.code,resend.code);
  assert.equal((await request("/auth/email/verify",resend)).status,400);
  assert.equal((await request("/auth/email/verify",replacement)).status,200);
  const failedEmail="delivery-fails@example.test";
  const failure=await request("/auth/email/start",{email:failedEmail});assert.equal(failure.status,503);
  assert.deepEqual(await failure.json(),{error:"Could not send a code. Try again in one minute."});
  const failed=delivered.get(failedEmail)!;
  assert.equal((await request("/auth/email/verify",{challengeId:failed.id,code:failed.code,displayName:"Test reader",consent:true})).status,400);
  assert.equal((await engine.query("SELECT 1 FROM synexadev.users WHERE email IN ($1,$2,$3)",[failedEmail,"expired@example.test","attempts@example.test"])).rows.length,0);
  // A returning account retains its identity and vote even if a new guest
  // session voted differently before that user signed back in.
  await age(challengeId,61);
  const secondGuest=(await request(polls)).headers.get("set-cookie")!.split(";")[0];
  assert.equal((await request(polls,{revision:1,ballotType:"assessment",optionKey:"agree"},secondGuest)).status,200);
  const returning=await begin(email);
  const signedBackIn=await request("/auth/email/verify",returning,secondGuest);assert.equal(signedBackIn.status,200);
  const newAccount=signedBackIn.headers.getSetCookie().find(v=>v.startsWith("__Host-synexa_session="))!.split(";")[0];
  assert.notEqual(newAccount,account);
  assert.equal((await engine.query("SELECT 1 FROM synexadev.users WHERE email=$1",[email])).rows.length,1);
  data=await(await request(polls,undefined,newAccount)).json();assert.equal(data.ballots[0].total,1);assert.equal(data.ballots[0].selected,"disagree");
  // Exercise the post-verification database boundary without calling Google.
  const google=(mail:string,sub:string,session:string)=>engine.query<{fn_finish_google_login:boolean}>("SELECT synexadev.fn_finish_google_login($1,$2,$3,true,$4,NULL)",[mail,"Google reader",sub,session]);
  assert.equal((await google(email,"mock-existing-account","a1".repeat(32))).rows[0].fn_finish_google_login,false);
  assert.equal((await google("new-google@gmail.com","mock-google-subject","b2".repeat(32))).rows[0].fn_finish_google_login,true);
  assert.equal((await google("new-google@gmail.com","mock-google-subject","c3".repeat(32))).rows[0].fn_finish_google_login,true);
  assert.equal((await engine.query("SELECT 1 FROM synexadev.users WHERE email=$1",["new-google@gmail.com"])).rows.length,1);
 }finally{if(server)await new Promise<void>(r=>server!.close(()=>r()));await engine.close();}
});

test("optional registration: existing data, guest comments, replies, moderation, cursor paging, topic votes and limits",async()=>{
 const engine=new PGlite();
 const db:Database={schema:"synexadev",query:async(sql,params)=>engine.query<Record<string,unknown>>(sql,params)};
 const expand=(s:string)=>s.replaceAll("${schemaName}","synexadev").replaceAll("${appRole}","synexa_app_dev");
 const sql=async(path:string)=>engine.exec(expand(await readFile(new URL("../../DB/liquibase/"+path,import.meta.url),"utf8")));
 let server:ReturnType<typeof createApp>|undefined;
 const digest=(s:string)=>createHash("sha256").update(s).digest("hex");
 const token="1a".repeat(32),session=digest(token),account="__Host-synexa_session="+token;
 const email="moderator@example.test";
 try{
  await engine.exec("CREATE ROLE synexa_dev_user LOGIN; CREATE ROLE synexa_app_dev LOGIN; CREATE SCHEMA synexadev AUTHORIZATION synexa_dev_user; SET ROLE synexa_dev_user;");
  for(const f of ["010-tables","020-indexes","030-foreign-keys","040-validation-constraints","050-reference-data"])await sql("baseline/sql/"+f+".sql");
  await engine.exec("CREATE TABLE synexadev.databasechangelog(id text);CREATE TABLE synexadev.databasechangeloglock(id int);");
  for(const f of ["020-application-dml","030-anonymous-voting","040-council-functions","050-customer-authentication","060-customer-engagement"])await sql("sql/"+f+".sql");
  await engine.exec("RESET ROLE; SET ROLE synexa_app_dev;");
  const sample=JSON.parse(await readFile(new URL("../examples/demo-council.json",import.meta.url),"utf8"));
  await publish(db,sample);
  await engine.query("SELECT synexadev.fn_finish_google_login($1,$2,$3,true,$4,NULL)",[email,"Registered reader","mock-mod",session]);
  await engine.exec("RESET ROLE; SET ROLE synexa_dev_user;");
  await engine.query("SELECT synexadev.fn_grant_customer_moderator($1)",[email]);
  await engine.exec("RESET ROLE; SET ROLE synexa_app_dev;");
  await engine.query("SELECT synexadev.fn_submit_comment($1,$2,$3)",[session,sample.slug,"Existing comment"]);
  await engine.query("SELECT synexadev.fn_suggest_topic($1,'sport','Which sports deserve more funding?','')",[session]);
  const oldQueue=(await engine.query<{kind:string;id:string}>("SELECT * FROM synexadev.fn_moderation_queue($1)",[session])).rows;
  for(const item of oldQueue)await engine.query("SELECT synexadev.fn_moderate_item($1,$2,$3,true)",[session,item.kind,item.id]);
  const oldTopic=oldQueue.find(i=>i.kind==="topic")!.id;
  const oldRoot=oldQueue.find(i=>i.kind==="comment")!.id;
  await engine.query("SELECT synexadev.fn_vote_topic($1,$2,true)",[session,oldTopic]);
  // Upgrade an already populated SYN-08 database as the migration owner.
  await engine.exec("RESET ROLE; SET ROLE synexa_dev_user;");
  await sql("sql/070-optional-registration.sql");
  await sql("sql/080-comment-publication-policy.sql");
  await sql("sql/090-registration-completion.sql");
  await engine.exec("SELECT synexadev.fn_set_comment_approval_required(true);");
  await engine.exec("RESET ROLE; SET ROLE synexa_app_dev;");
  server=createApp(db,["https://synexa.local"],undefined,{secret:"ab".repeat(32)},{secret:"ab".repeat(32),guestSecret:"ab".repeat(32),generateOtp:()=>"123456",deliverOtp:async()=>{}});
  await new Promise<void>(r=>server!.listen(0,"127.0.0.1",r));
  const addr=server.address();assert(addr&&typeof addr!=="string");
  const base="http://127.0.0.1:"+addr.port+"/api/v1";
  const request=(path:string,body?:unknown,cookie="",from="https://synexa.local")=>fetch(base+path,{method:body===undefined?"GET":"POST",headers:{Origin:from,Cookie:cookie,"Content-Type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const comments="/engagement/councils/"+sample.slug+"/comments";
  const topics="/engagement/topics";
  const bootstrap=await request("/engagement/guest-session");assert.equal(bootstrap.status,200);
  const bootstrapCookie=bootstrap.headers.getSetCookie()[0].split(";")[0];
  const read=await request(comments,undefined,bootstrapCookie);assert.equal(read.status,200);
  assert.equal(read.headers.getSetCookie().length,0);
  const initial=await read.json();
  assert.equal(initial.comments.length,1);assert.equal(initial.comments[0].body,"Existing comment");assert.equal(initial.comments[0].guest,false);
  const guest=bootstrapCookie;
  assert(guest.startsWith("__Host-synexa_guest="));assert(bootstrap.headers.getSetCookie()[0].includes("HttpOnly"));
  assert.equal((await request(comments,{body:"No cookie"})).status,409);
  assert.equal((await request(comments,{body:"Wrong origin"},guest,"https://foreign.example")).status,403);
  assert.equal((await request(comments,{body:"Guest perspective",displayName:"Reader"},guest)).status,200);
  assert.equal((await request(comments,{body:"A guest reply",parentId:oldRoot},guest)).status,200);
  assert.equal((await request(topics,{category:"sport",question:"Guest topic proposal number one?",context:""},guest)).status,200);
  // Nothing pending is public, including guest names and reply counts.
  assert.equal((await(await request(comments)).json()).comments.length,1);
  assert.equal((await(await request(comments+"?parentId="+oldRoot)).json()).comments.length,0);
  assert.equal((await(await request(topics)).json()).topics.length,1);
  assert.equal((await request("/engagement/moderation",undefined,guest)).status,403);
  const items=(await(await request("/engagement/moderation",undefined,account)).json()).items;
  assert.equal(items.length,3);
  assert(items.some((i:{context:string})=>i.context.includes("Reply to: Existing comment")));
  for(const item of items)assert.equal((await request("/engagement/moderation",{kind:item.kind,id:item.id,approve:true},account)).status,200);
  const roots=(await(await request(comments)).json()).comments;
  assert.equal(roots.length,2);assert.equal(roots[0].display_name,"Reader");assert.equal(roots[0].guest,true);
  assert.equal(roots.find((r:{id:string})=>r.id===oldRoot).reply_count,1);
  assert(!JSON.stringify(roots).includes("guest_digest"));assert(!JSON.stringify(roots).includes(email));
  const replies=(await(await request(comments+"?parentId="+oldRoot)).json()).comments;
  assert.equal(replies.length,1);assert.equal(replies[0].display_name,"Guest");
  const guest2=(await request(topics)).headers.getSetCookie()[0].split(";")[0];
  assert.equal((await request(comments,{body:"Nested reply",parentId:replies[0].id},guest2)).status,409);
  assert.equal((await request(comments,{body:"Missing parent",parentId:"999999999"},guest2)).status,409);
  assert.equal((await request(comments,{body:"Duplicate vote test not public yet"},guest)).status,200);
  assert.equal((await request(comments,{body:"Fourth post"},guest)).status,200);
  assert.equal((await request(comments,{body:"Fifth post"},guest)).status,200);
  assert.equal((await request(comments,{body:"Sixth post spam"},guest)).status,429);
  for(const n of ["two","three"])assert.equal((await request(topics,{category:"sport",question:"Guest topic proposal number "+n+"?",context:""},guest)).status,200);
  assert.equal((await request(topics,{category:"sport",question:"Guest topic proposal number four?",context:""},guest)).status,429);
  // The database independently rejects submissions above persistent limits.
  const stored=(await engine.query<{guest_digest:string}>("SELECT guest_digest FROM synexadev.council_comments WHERE body='Guest perspective'")).rows[0].guest_digest;
  assert.equal((await engine.query<{fn_submit_thread_comment:boolean}>("SELECT synexadev.fn_submit_thread_comment(NULL,$1,'Guest',$2,'Rejected by DB',NULL)",[stored,sample.slug])).rows[0].fn_submit_thread_comment,false);
  assert.equal((await engine.query<{fn_guest_suggest_topic:boolean}>("SELECT synexadev.fn_guest_suggest_topic($1,'sport','Rejected by persistent rate cap?','')",[stored])).rows[0].fn_guest_suggest_topic,false);
  // Reject one pending guest comment and confirm it never goes public.
  const later=(await(await request("/engagement/moderation",undefined,account)).json()).items;
  const reject=later.find((i:{body:string})=>i.body==="Fourth post");
  assert.equal((await request("/engagement/moderation",{kind:"comment",id:reject.id,approve:false},account)).status,200);
  assert.equal((await(await request(comments)).json()).comments.length,2);
  // Registered and guest votes are counted together; repeated votes do not inflate totals.
  for(let i=0;i<2;i++)assert.equal((await request("/engagement/topic-vote",{id:oldTopic,voted:true},guest)).status,200);
  let list=(await(await request(topics,undefined,guest)).json()).topics;
  let item=list.find((t:{id:string})=>t.id===oldTopic);assert.equal(item.votes,2);assert.equal(item.voted,true);
  assert.equal((await request("/engagement/topic-vote",{id:oldTopic,voted:false},guest)).status,200);
  item=(await(await request(topics,undefined,guest)).json()).topics.find((t:{id:string})=>t.id===oldTopic);assert.equal(item.votes,1);assert.equal(item.voted,false);
  assert.equal((await request("/engagement/topic-vote",{id:oldTopic,voted:true},guest)).status,200);
  assert.equal((await request("/engagement/bookmarks",{slug:sample.slug,saved:true},guest)).status,401);
  assert.equal((await request("/engagement/topic-follow",{id:oldTopic,followed:true},guest)).status,401);
  const login=await request("/auth/email/start",{email});assert.equal(login.status,200);
  const loginId=(await login.json()).challengeId;
  const loggedIn=await request("/auth/email/verify",{challengeId:loginId,code:"123456",displayName:"Registered reader",consent:true},guest);
  assert.equal(loggedIn.status,200);
  const signed=loggedIn.headers.getSetCookie().find(c=>c.startsWith("__Host-synexa_session="))!.split(";")[0];
  item=(await(await request(topics,undefined,signed)).json()).topics.find((t:{id:string})=>t.id===oldTopic);assert.equal(item.votes,1);assert.equal(item.voted,true);
  // Cursor tests use bulk seed data in the isolated test DB to verify every
  // approved root/reply remains reachable without an unbounded response.
  await engine.query("INSERT INTO synexadev.council_comments(council_slug,revision,guest_digest,guest_display_name,body,status) SELECT $1,1,repeat('b',64),'Guest','Root '||n,'visible' FROM generate_series(1,55)n",[sample.slug]);
  await engine.query("INSERT INTO synexadev.council_comments(council_slug,revision,guest_digest,guest_display_name,body,status,parent_comment_id) SELECT $1,1,repeat('b',64),'Guest','Reply '||n,'visible',$2 FROM generate_series(1,52)n",[sample.slug,oldRoot]);
  const pages=async(path:string,total:number)=>{
   const ids=new Set<string>();let next:string|null=null;
   do{
    const page:{comments:{id:string}[];nextCursor:string|null}=await(await request(path+(next?(path.includes("?")?"&":"?")+"before="+next:""))).json();
    assert(page.comments.length<=50);
    for(const row of page.comments){assert(!ids.has(row.id));ids.add(row.id);}
    next=page.nextCursor;
   }while(next);
   assert.equal(ids.size,total);
  };
  await pages(comments,57);await pages(comments+"?parentId="+oldRoot,53);
  await publish(db,{...sample,title:sample.title+" (updated)"});
  const previous=(await(await request(comments+"?before="+(Number(oldRoot)+1))).json()).comments.find((r:{id:string})=>r.id===oldRoot);
  assert.equal(previous.current_revision,false);
  assert.equal((await request(comments,{body:"Reply to earlier edition",parentId:oldRoot},signed)).status,200);
  // A fresh cookie on every submission cannot evade the per-IP burst cap.
  let accepted=0,blocked=false;
  for(let n=0;n<21;n++){
   const fresh=(await request("/engagement/guest-session")).headers.getSetCookie()[0].split(";")[0];
   const r=await request(comments,{body:"IP cap test "+n},fresh);
   if(r.status===429){blocked=true;assert.equal(r.headers.get("retry-after"),"3600");break;}
   assert.equal(r.status,200);accepted++;
  }
  assert(blocked&&accepted>0&&accepted<20);
  await engine.query("SELECT synexadev.fn_unpublish_council($1)",[sample.slug]);
  assert.equal((await(await request(comments)).json()).comments.length,0);
  assert.equal((await(await request(comments+"?parentId="+oldRoot)).json()).comments.length,0);
 }finally{if(server)await new Promise<void>(r=>server!.close(()=>r()));await engine.close();}
});

test("live comments are public by default, existing pending comments stay private, moderators can hide and restore",async()=>{
 const engine=new PGlite();
 const db:Database={schema:"synexadev",query:async(sql,params)=>engine.query<Record<string,unknown>>(sql,params)};
 const expand=(s:string)=>s.replaceAll("${schemaName}","synexadev").replaceAll("${appRole}","synexa_app_dev");
 const sql=async(path:string)=>engine.exec(expand(await readFile(new URL("../../DB/liquibase/"+path,import.meta.url),"utf8")));
 let server:ReturnType<typeof createApp>|undefined;
 const digest=(s:string)=>createHash("sha256").update(s).digest("hex");
 const token="1a".repeat(32),session=digest(token),account="__Host-synexa_session="+token;
 const readerToken="2b".repeat(32),readerSession=digest(readerToken),reader="__Host-synexa_session="+readerToken;
 const email="moderator@example.test";
 try{
  await engine.exec("CREATE ROLE synexa_dev_user LOGIN; CREATE ROLE synexa_app_dev LOGIN; CREATE SCHEMA synexadev AUTHORIZATION synexa_dev_user; SET ROLE synexa_dev_user;");
  for(const f of ["010-tables","020-indexes","030-foreign-keys","040-validation-constraints","050-reference-data"])await sql("baseline/sql/"+f+".sql");
  await engine.exec("CREATE TABLE synexadev.databasechangelog(id text);CREATE TABLE synexadev.databasechangeloglock(id int);");
  for(const f of ["020-application-dml","030-anonymous-voting","040-council-functions","050-customer-authentication","060-customer-engagement","070-optional-registration"])await sql("sql/"+f+".sql");
  await engine.exec("RESET ROLE; SET ROLE synexa_app_dev;");
  const sample=JSON.parse(await readFile(new URL("../examples/demo-council.json",import.meta.url),"utf8"));
  await publish(db,sample);
  await engine.query("SELECT synexadev.fn_finish_google_login($1,$2,$3,true,$4,NULL)",[email,"Moderator","mock-mod",session]);
  await engine.query("SELECT synexadev.fn_finish_google_login($1,$2,$3,true,$4,NULL)",["reader@example.test","Reader","mock-reader",readerSession]);
  await engine.query("SELECT synexadev.fn_submit_comment($1,$2,$3)",[session,sample.slug,"Existing pending"]);
  await engine.exec("RESET ROLE; SET ROLE synexa_dev_user;");
  await engine.query("SELECT synexadev.fn_grant_customer_moderator($1)",[email]);
  await sql("sql/080-comment-publication-policy.sql");
  await sql("sql/090-registration-completion.sql");
  await engine.exec("RESET ROLE; SET ROLE synexa_app_dev;");
  await assert.rejects(()=>engine.exec("SELECT synexadev.fn_set_comment_approval_required(true);"));
  await assert.rejects(()=>engine.exec("UPDATE synexadev.council_engagement_settings SET require_comment_approval=true;"));
  server=createApp(db,["https://synexa.local"],undefined,{secret:"ab".repeat(32)},{secret:"ab".repeat(32),guestSecret:"ab".repeat(32),generateOtp:()=>"123456",deliverOtp:async()=>{}});
  await new Promise<void>(r=>server!.listen(0,"127.0.0.1",r));
  const addr=server.address();assert(addr&&typeof addr!=="string");const base="http://127.0.0.1:"+addr.port+"/api/v1";
  const request=(path:string,body?:unknown,cookie="")=>fetch(base+path,{method:body===undefined?"GET":"POST",headers:{Origin:"https://synexa.local",Cookie:cookie,"Content-Type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const comments="/engagement/councils/"+sample.slug+"/comments",moderation="/engagement/comment-moderation";
  const bootstrap=await request("/engagement/guest-session");
  const guest=bootstrap.headers.getSetCookie()[0].split(";")[0];
  const initial=await(await request(comments)).json();assert.equal(initial.approvalRequired,false);assert.equal(initial.comments.length,0);
  const rootPost=await request(comments,{body:"Live guest comment",displayName:"Visitor"},guest);
  assert.equal(rootPost.status,200);assert.deepEqual(await rootPost.json(),{ok:true,status:"visible"});
  const root=(await(await request(comments)).json()).comments[0];
  assert.equal(root.body,"Live guest comment");assert.equal(root.display_name,"Visitor");
  const replyPost=await request(comments,{body:"Live registered reply",parentId:root.id},reader);
  assert.equal(replyPost.status,200);assert.deepEqual(await replyPost.json(),{ok:true,status:"visible"});
  const replyPath=comments+"?parentId="+root.id;
  const reply=(await(await request(replyPath)).json()).comments[0];
  assert.equal(reply.body,"Live registered reply");assert.equal((await(await request(comments)).json()).comments[0].reply_count,1);
  assert.equal((await request(moderation,undefined,guest)).status,403);
  assert.equal((await request(moderation,undefined,reader)).status,403);
  assert.equal((await request(moderation,{id:root.id,visible:false},guest)).status,401);
  assert.equal((await request(moderation,{id:root.id,visible:false},reader)).status,403);
  let list=(await(await request(moderation,undefined,account)).json()).items;
  assert.equal(list.length,2);assert(list.every((item:{status:string})=>item.status==="visible"));
  assert.equal((await request(moderation,{id:reply.id,visible:false},account)).status,200);
  assert.equal((await(await request(replyPath)).json()).comments.length,0);
  assert.equal((await request(moderation,{id:root.id,visible:false},account)).status,200);
  assert.equal((await(await request(comments)).json()).comments.length,0);
  assert.equal((await(await request(replyPath)).json()).comments.length,0);
  assert.equal((await request(comments,{body:"Reply to hidden root",parentId:root.id},guest)).status,409);
  list=(await(await request(moderation,undefined,account)).json()).items;
  assert(list.every((item:{status:string})=>item.status==="hidden"));
  assert.equal((await request(moderation,{id:root.id,visible:true},account)).status,200);
  assert.equal((await(await request(comments)).json()).comments.length,1);
  assert.equal((await(await request(replyPath)).json()).comments.length,0);
  assert.equal((await request(moderation,{id:reply.id,visible:true},account)).status,200);
  assert.equal((await(await request(replyPath)).json()).comments.length,1);
  // Existing pending posts can only be released from the pending queue, and
  // topic suggestions remain subject to approval.
  assert.equal((await request("/engagement/topics",{category:"sport",question:"Should we do another Olympic council?",context:""},guest)).status,200);
  assert.equal((await(await request("/engagement/topics")).json()).topics.length,0);
  const queue=(await(await request("/engagement/moderation",undefined,account)).json()).items;
  assert.equal(queue.length,2);assert(queue.some((item:{body:string})=>item.body==="Existing pending"));
  const old=queue.find((item:{body:string})=>item.body==="Existing pending");
  assert.equal((await request(moderation,{id:old.id,visible:true},account)).status,409);
  await engine.exec("RESET ROLE; SET ROLE synexa_dev_user; SELECT synexadev.fn_set_comment_approval_required(true); RESET ROLE; SET ROLE synexa_app_dev;");
  const pending=await request(comments,{body:"Requires review again"},guest);
  assert.equal(pending.status,200);assert.deepEqual(await pending.json(),{ok:true,status:"pending"});
  const after=await(await request(comments)).json();assert.equal(after.approvalRequired,true);assert.equal(after.comments.length,1);
  assert.equal((await request("/engagement/moderation",{kind:"comment",id:old.id,approve:true},account)).status,200);
  assert.equal((await(await request(comments)).json()).comments.length,2);
 }finally{if(server)await new Promise<void>(r=>server!.close(()=>r()));await engine.close();}
});

async function registrationTestDb(){
 const engine=new PGlite();
 const db:Database={schema:"synexadev",query:async(sql,params)=>engine.query<Record<string,unknown>>(sql,params)};
 const expand=(s:string)=>s.replaceAll("${schemaName}","synexadev").replaceAll("${appRole}","synexa_app_dev");
 const sql=async(path:string)=>engine.exec(expand(await readFile(new URL("../../DB/liquibase/"+path,import.meta.url),"utf8")));
 try{
  await engine.exec("CREATE ROLE synexa_dev_user LOGIN; CREATE ROLE synexa_app_dev LOGIN; CREATE SCHEMA synexadev AUTHORIZATION synexa_dev_user; SET ROLE synexa_dev_user;");
  for(const f of ["010-tables","020-indexes","030-foreign-keys","040-validation-constraints","050-reference-data"])await sql("baseline/sql/"+f+".sql");
  await engine.exec("CREATE TABLE synexadev.databasechangelog(id text);CREATE TABLE synexadev.databasechangeloglock(id int);");
  for(const f of ["020-application-dml","030-anonymous-voting","040-council-functions","050-customer-authentication","060-customer-engagement","070-optional-registration","080-comment-publication-policy","090-registration-completion","100-production-readiness","110-unified-customer-identity"])await sql("sql/"+f+".sql");
  await engine.exec("RESET ROLE; SET ROLE synexa_app_dev;");
  return {db,engine};
 }catch(e){await engine.close();throw e;}
}
async function authTestRequest(server:ReturnType<typeof createApp>){
 await new Promise<void>(r=>server.listen(0,"127.0.0.1",r));
 const addr=server.address();assert(addr&&typeof addr!=="string");
 const base="http://127.0.0.1:"+addr.port+"/api/v1";
 return (path:string,body?:unknown,cookie="",origin="https://synexa.local")=>fetch(base+path,{method:body===undefined?"GET":"POST",headers:{Origin:origin,Cookie:cookie,"Content-Type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:"manual"});
}
const sessionCookie=(response:Response)=>response.headers.getSetCookie().find(v=>v.startsWith("__Host-synexa_session="))?.split(";")[0];

test("email OTP registration asks for profile only after verified code; returning sign-in needs only OTP",async()=>{
 const {engine,db}=await registrationTestDb();
 const outbox=new Map<string,string>();
 let counter=123450;
 const server=createApp(db,["https://synexa.local"],undefined,{secret:"ab".repeat(32)},{
  secret:"ab".repeat(32),guestSecret:"ab".repeat(32),generateOtp:()=>String(++counter),deliverOtp:async(email,code,id)=>{outbox.set(id,code);}
 });
 try{
  const request=await authTestRequest(server);
  const email="first-time@example.test";
  const begin=async(mail:string)=>{
   const start=await request("/auth/email/start",{email:mail});assert.equal(start.status,200);
   const {challengeId}=await start.json();
   assert(outbox.has(challengeId));return {challengeId,code:outbox.get(challengeId)!};
  };
  const pending=await begin(email);
  assert.equal((await request("/auth/email/verify",{...pending,code:"999999"})).status,400);
  // Neither an invalid code nor requesting a code exposes registration status.
  assert.equal((await engine.query("SELECT * FROM synexadev.users WHERE email=$1",[email])).rows.length,0);
  const first=await request("/auth/email/verify",pending);
  assert.deepEqual(await first.json(),{ok:false,status:"profile_required"});
  assert.equal(sessionCookie(first),undefined);
  assert.equal((await engine.query("SELECT * FROM synexadev.users WHERE email=$1",[email])).rows.length,0);
  const noConsent=await request("/auth/email/verify",{...pending,displayName:"Reader",consent:false});
  assert.equal(noConsent.status,200);assert.deepEqual(await noConsent.json(),{ok:false,status:"profile_required"});
  assert.equal(sessionCookie(noConsent),undefined);
  const signed=await request("/auth/email/verify",{...pending,displayName:"Reader",consent:true});
  assert.equal(signed.status,200);assert.deepEqual(await signed.json(),{ok:true,status:"signed_in"});
  const cookie=sessionCookie(signed)!;assert(cookie);
  const me=await(await request("/auth/me",undefined,cookie)).json();
  assert.equal(me.user.email,email);assert.equal(me.user.display_name,"Reader");
  assert.equal((await engine.query("SELECT * FROM synexadev.user_consents WHERE user_id=$1",[me.user.user_id])).rows.length,2);
  assert.equal((await request("/auth/email/verify",pending)).status,400); // Cannot replay.
  assert.equal((await request("/auth/logout",{},cookie)).status,200);
  assert.equal((await(await request("/auth/me",undefined,cookie)).json()).user,null);
  await engine.query("UPDATE synexadev.auth_challenges SET created_at=created_at-interval '61 seconds',expires_at=expires_at-interval '61 seconds' WHERE challenge_key=$1",[pending.challengeId]);
  const returning=await begin(email.toUpperCase());
  const next=await request("/auth/email/verify",returning);
  assert.equal(next.status,200);assert.deepEqual(await next.json(),{ok:true,status:"signed_in"});
  const nextUser=(await(await request("/auth/me",undefined,sessionCookie(next))).json()).user;
  assert.equal(nextUser.user_id,me.user.user_id);assert.equal(nextUser.display_name,"Reader");
  assert.equal((await engine.query("SELECT * FROM synexadev.user_consents WHERE user_id=$1",[me.user.user_id])).rows.length,2);
  const expiring=await begin("abandoned@example.test");
  assert.deepEqual(await(await request("/auth/email/verify",expiring)).json(),{ok:false,status:"profile_required"});
  await engine.query("UPDATE synexadev.auth_challenges SET created_at=created_at-interval '301 seconds',expires_at=expires_at-interval '301 seconds' WHERE challenge_key=$1",[expiring.challengeId]);
  assert.equal((await request("/auth/email/verify",{...expiring,displayName:"Abandoned",consent:true})).status,400);
  assert.equal((await engine.query("SELECT * FROM synexadev.users WHERE email='abandoned@example.test'")).rows.length,0);
 }finally{await new Promise<void>(r=>server.close(()=>r()));await engine.close();}
});

test("Google callback with mocked identity exchange: local relay, nonce, PKCE, replay, guest votes and email fallback",async()=>{
 const {engine,db}=await registrationTestDb();
 const sample=JSON.parse(await readFile(new URL("../examples/demo-council.json",import.meta.url),"utf8"));
 await publish(db,sample);
 const redirectUri="http://localhost:4100/api/v1/auth/google/relay";
 type Flow={nonce:string;challenge:string;email:string;subject:string;verified:boolean;hd?:string;fail?:boolean};
 const responses=new Map<string,Flow>();
 let exchanges=0;
 const server=createApp(db,["https://synexa.local"],undefined,{secret:"ab".repeat(32)},{
  secret:"ab".repeat(32),guestSecret:"ab".repeat(32),generateOtp:()=>"012345",deliverOtp:async()=>{},
  local:true,webOrigin:"https://synexa.local",apiOrigin:"https://api.synexa.local",googleRedirectUri:redirectUri,
  googleClientId:"mock-client",googleClientSecret:"mock-secret",
  verifyGoogleIdentity:async input=>{
   exchanges++;
   const f=responses.get(input.code);assert(f);
   assert.equal(input.clientId,"mock-client");assert.equal(input.redirectUri,redirectUri);
   assert.equal(createHash("sha256").update(input.codeVerifier).digest("base64url"),f.challenge);
   if(f.fail)throw new Error("Mock provider rejection");
   return {iss:"https://accounts.google.com",aud:"mock-client",sub:f.subject,email:f.email,email_verified:f.verified,hd:f.hd,nonce:f.nonce,name:"Google Reader",iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+300};
  }
 });
 try{
  const request=await authTestRequest(server);
  const start=async(code:string,overrides:Partial<Flow>={})=>{
   const r=await request("/auth/google/start",{consent:true});assert.equal(r.status,200);
   const url=new URL((await r.json()).url);
   assert.equal(url.searchParams.get("redirect_uri"),redirectUri);
   responses.set(code,{nonce:url.searchParams.get("nonce")!,challenge:url.searchParams.get("code_challenge")!,email:"google-reader@gmail.com",subject:"stable-user",verified:true,...overrides});
   const state=url.searchParams.get("state")!;
   const cookie=r.headers.getSetCookie().find(v=>v.startsWith("__Host-synexa_oauth="))!.split(";")[0];
   return {state,cookie,callback:"/auth/google/callback?state="+state+"&code="+code};
  };
  const guestPoll="/councils/"+sample.slug+"/polls";
  const guest=(await request(guestPoll)).headers.getSetCookie()[0].split(";")[0];
  assert.equal((await request(guestPoll,{revision:1,ballotType:"assessment",optionKey:"agree"},guest)).status,200);
  const first=await start("good");
  const relay=await request("/auth/google/relay?state="+first.state+"&code=good&next=https://evil.test");
  assert.equal(relay.status,303);
  const location=new URL(relay.headers.get("location")!);
  assert.equal(location.origin,"https://api.synexa.local");assert.equal(location.pathname,"/api/v1/auth/google/callback");assert.equal(location.searchParams.has("next"),false);
  const withoutCookie=await request(first.callback);
  assert.equal(withoutCookie.headers.get("location"),"https://synexa.local/account?error=google");assert.equal(exchanges,0);
  const valid=await request(first.callback,undefined,first.cookie+"; "+guest);
  assert.equal(valid.status,303);assert.equal(valid.headers.get("location"),"https://synexa.local/account?login=google");
  const account=sessionCookie(valid)!;assert(account);
  const me=(await(await request("/auth/me",undefined,account)).json()).user;
  assert.equal(me.email,"google-reader@gmail.com");assert.equal(me.display_name,"Google Reader");
  const votes=await(await request("/engagement/voting-history",undefined,account)).json();
  assert.equal(votes.votes.length,1);assert.equal(votes.votes[0].choice,"Agree");
  assert.equal((await request(first.callback,undefined,first.cookie)).headers.get("location"),"https://synexa.local/account?error=google");
  assert.equal(exchanges,1);
  for(const [code,overrides] of [
   ["bad-nonce",{nonce:"wrong"}],["unverified",{verified:false}],["external",{email:"other@example.test"}],["provider-error",{fail:true}]
  ] as [string,Partial<Flow>][]) {
   const flow=await start(code,overrides);
   const denied=await request(flow.callback,undefined,flow.cookie);
   assert.equal(denied.headers.get("location"),"https://synexa.local/account?error=google");assert.equal(sessionCookie(denied),undefined);
  }
  const cancellation=await start("cancelled");
  const cancel=await request("/auth/google/callback?state="+cancellation.state+"&error=access_denied",undefined,cancellation.cookie);
  assert.equal(cancel.headers.get("location"),"https://synexa.local/account?error=google");
  assert.equal((await request(cancellation.callback,undefined,cancellation.cookie)).headers.get("location"),"https://synexa.local/account?error=google");
  assert.equal(exchanges,5);
  // A second Google login resolves the same account, not a duplicate.
  const another=await start("returning");
  const returning=await request(another.callback,undefined,another.cookie);
  assert.equal((await(await request("/auth/me",undefined,sessionCookie(returning))).json()).user.user_id,me.user_id);
  // An OTP login with the Google account's email reuses this existing account.
  const emailStart=await request("/auth/email/start",{email:me.email});
  const {challengeId}=await emailStart.json();
  const emailLogin=await request("/auth/email/verify",{challengeId,code:"012345"});
  assert.equal(emailLogin.status,200);assert.equal((await(await request("/auth/me",undefined,sessionCookie(emailLogin))).json()).user.user_id,me.user_id);
  // Gmail OTP-first account links exactly once to a verified Google subject.
  const mail=await request("/auth/email/start",{email:"email-first@gmail.com"});
  const mailId=(await mail.json()).challengeId;
  const otpFirst=await request("/auth/email/verify",{challengeId:mailId,code:"012345",displayName:"Email First",consent:true});
  assert.equal(otpFirst.status,200);
  const originalCookie=sessionCookie(otpFirst)!;assert(originalCookie);
  const original=(await(await request("/auth/me",undefined,originalCookie)).json()).user;
  assert.equal((await request("/engagement/bookmarks",{slug:sample.slug,saved:true},originalCookie)).status,200);
  assert.equal((await request(guestPoll,{revision:1,ballotType:"assessment",optionKey:"disagree"},originalCookie)).status,200);
  const linked=await start("email-link",{email:"email-first@gmail.com",subject:"other-subject"});
  const linkedResponse=await request(linked.callback,undefined,linked.cookie);
  assert.equal(linkedResponse.headers.get("location"),"https://synexa.local/account?login=google");
  const linkedCookie=sessionCookie(linkedResponse)!;assert(linkedCookie);
  const linkedUser=(await(await request("/auth/me",undefined,linkedCookie)).json()).user;
  assert.equal(linkedUser.user_id,original.user_id);assert.equal(linkedUser.display_name,"Email First");
  assert.equal((await(await request("/engagement/bookmarks",undefined,linkedCookie)).json()).bookmarks[0].slug,sample.slug);
  assert.equal((await(await request("/engagement/voting-history",undefined,linkedCookie)).json()).votes[0].choice,"Disagree");
  const binding=await engine.query<{subject:string;user_id:string}>("SELECT subject,user_id::text FROM synexadev.user_identities WHERE user_id=$1",[original.user_id]);
  assert.deepEqual(binding.rows,[{subject:"other-subject",user_id:original.user_id}]);
  const linkedAgain=await start("email-link-again",{email:"email-first@gmail.com",subject:"other-subject"});
  const repeat=await request(linkedAgain.callback,undefined,linkedAgain.cookie);
  assert.equal((await(await request("/auth/me",undefined,sessionCookie(repeat))).json()).user.user_id,original.user_id);
  const collision=await start("email-collision",{email:"email-first@gmail.com",subject:"conflicting-subject"});
  const denied=await request(collision.callback,undefined,collision.cookie);
  assert.equal(denied.headers.get("location"),"https://synexa.local/account?error=google");assert.equal(sessionCookie(denied),undefined);
  assert.equal((await engine.query("SELECT * FROM synexadev.users")).rows.length,2);
  // A subject cannot be rebound to a second account even if its email claim changes.
  const changedEmail=await start("changed-email",{email:"email-first@gmail.com",subject:"stable-user"});
  const changed=await request(changedEmail.callback,undefined,changedEmail.cookie);
  assert.equal((await(await request("/auth/me",undefined,sessionCookie(changed))).json()).user.user_id,me.user_id);
  // OTP still works after linking; no new account or profile is created.
  await engine.query("UPDATE synexadev.auth_challenges SET created_at=now()-interval '90 seconds' WHERE challenge_key=$1",[mailId]);
  const otpAgain=await request("/auth/email/start",{email:"email-first@gmail.com"});
  const otpAgainId=(await otpAgain.json()).challengeId;
  const relogin=await request("/auth/email/verify",{challengeId:otpAgainId,code:"012345"});
  assert.equal((await(await request("/auth/me",undefined,sessionCookie(relogin))).json()).user.user_id,original.user_id);
  // No automatic linking for an existing non-Gmail account even with a valid Workspace identity.
  const work=await request("/auth/email/start",{email:"reader@example.test"});
  const workId=(await work.json()).challengeId;
  assert.equal((await request("/auth/email/verify",{challengeId:workId,code:"012345",displayName:"Workspace reader",consent:true})).status,200);
  const workspace=await start("workspace-existing",{email:"reader@example.test",subject:"workspace-reader",hd:"example.test"});
  const workspaceDenied=await request(workspace.callback,undefined,workspace.cookie);
  assert.equal(workspaceDenied.headers.get("location"),"https://synexa.local/account?error=google");assert.equal(sessionCookie(workspaceDenied),undefined);
  const unverified=await engine.query<{id:string}>("INSERT INTO synexadev.users(email) VALUES ('unverified@gmail.com') RETURNING id::text");
  const unverifiedFlow=await start("email-unverified-existing",{email:"unverified@gmail.com",subject:"unverified-existing"});
  assert.equal((await request(unverifiedFlow.callback,undefined,unverifiedFlow.cookie)).headers.get("location"),"https://synexa.local/account?error=google");
  assert.equal((await engine.query("SELECT * FROM synexadev.user_identities WHERE user_id=$1",[unverified.rows[0].id])).rows.length,0);
  await engine.query("UPDATE synexadev.users SET status='suspended' WHERE id=$1",[original.user_id]);
  const suspended=await start("suspended-linked",{email:"email-first@gmail.com",subject:"other-subject"});
  assert.equal((await request(suspended.callback,undefined,suspended.cookie)).headers.get("location"),"https://synexa.local/account?error=google");
 }finally{await new Promise<void>(r=>server.close(()=>r()));await engine.close();}
});
