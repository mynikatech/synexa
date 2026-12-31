import {test} from "node:test";
import assert from "node:assert/strict";
import {PGlite} from "@electric-sql/pglite";
import {readFile} from "node:fs/promises";
import {createApp} from "../src/http.ts";
import {publish,unpublish,type Database} from "../src/repository.ts";
import {guestDigest,issueGuestToken} from "../src/guest-voting.ts";

const secret="ab".repeat(32);
test("server-issued random signed tokens reject tampering and expiration",()=>{
 const token=issueGuestToken(secret,1000);
 const digest=guestDigest(secret,token,1000);
 assert.match(digest!,/^[a-f0-9]{64}$/);
 assert.notEqual(digest,guestDigest(secret,issueGuestToken(secret,1000),1000));
 assert.equal(guestDigest("cd".repeat(32),token,1000),null);
 assert.equal(guestDigest(secret,(token.startsWith("f")?"0":"f")+token.slice(1),1000),null);
 assert.equal(guestDigest(secret,token,1000+365*86400),null);
 assert.equal(guestDigest(secret,"bogus",1000),null);
});
test("anonymous voting migration, HTTP polls, revision and duplicate protection",async()=>{
 const engine=new PGlite();
 const db:Database={schema:"synexadev",query:async(sql,params)=>engine.query<Record<string,unknown>>(sql,params)};
 const sql=async(file:string)=>await readFile(new URL("../../DB/liquibase/"+file,import.meta.url),"utf8");
 const expand=(value:string)=>value.replaceAll("${schemaName}","synexadev").replaceAll("${appRole}","synexa_app_dev");
 await engine.exec("CREATE ROLE synexa_dev_user LOGIN; CREATE ROLE synexa_app_dev LOGIN; CREATE SCHEMA synexadev AUTHORIZATION synexa_dev_user; SET ROLE synexa_dev_user;");
 for(const file of ["010-tables","020-indexes","030-foreign-keys","040-validation-constraints","050-reference-data"])await engine.exec(expand(await sql("baseline/sql/"+file+".sql")));
 // Grant exactly what the runtime needs, including pre-existing publication tables.
 await engine.exec("GRANT USAGE ON SCHEMA synexadev TO synexa_app_dev; GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA synexadev TO synexa_app_dev;");
 // Seed a registered ballot under the original, already-deployed schema.
 await engine.exec(`BEGIN;
 INSERT INTO synexadev.public_councils(slug,published_at) VALUES('legacy',now());
 INSERT INTO synexadev.council_publications(council_slug,revision,title,question,category_code,language,participant_count,round_count,summary,assessment,caveats,artwork)
 VALUES('legacy',1,'Legacy council','Question','sport','English',2,1,'Summary','Assessment','Caveats','sport');
 INSERT INTO synexadev.council_vote_options(council_slug,revision,ballot_type,option_key,label,sort_order)
 VALUES('legacy',1,'assessment','agree','Agree',1);
 INSERT INTO synexadev.users(email) VALUES('legacy@example.test');
 INSERT INTO synexadev.council_votes(council_slug,revision,ballot_type,user_id,option_key)
 SELECT 'legacy',1,'assessment',id,'agree' FROM synexadev.users WHERE email='legacy@example.test';
 COMMIT;`);
 await engine.exec(expand(await sql("sql/030-anonymous-voting.sql")));
 const migrated=await engine.query<{vote_id:string;user_id:string;voter_digest:string|null;option_key:string}>("SELECT vote_id,user_id,voter_digest,option_key FROM synexadev.council_votes WHERE council_slug='legacy'");
 assert.equal(migrated.rows.length,1);
 assert(migrated.rows[0].vote_id);
 assert(migrated.rows[0].user_id);
 assert.equal(migrated.rows[0].voter_digest,null);
 assert.equal(migrated.rows[0].option_key,"agree");
 await assert.rejects(()=>engine.exec("INSERT INTO synexadev.council_votes(council_slug,revision,ballot_type,user_id,option_key) SELECT 'legacy',1,'assessment',id,'agree' FROM synexadev.users WHERE email='legacy@example.test'"));
 await engine.exec(expand(await sql("sql/040-council-functions.sql")));
 await engine.exec("GRANT USAGE, SELECT ON SEQUENCE synexadev.users_id_seq TO synexa_app_dev; RESET ROLE; SET ROLE synexa_app_dev;");
 const sample=JSON.parse(await readFile(new URL("../examples/demo-council.json",import.meta.url),"utf8"));
 await publish(db,sample);
 const server=createApp(db,["https://synexa.local"],undefined,{secret});
 await new Promise<void>(resolve=>server.listen(0,"127.0.0.1",resolve));
 try{
  const addr=server.address();assert(addr&&typeof addr!=="string");
  const endpoint="http://127.0.0.1:"+addr.port+"/api/v1/councils/"+sample.slug+"/polls";
  const headers={Origin:"https://synexa.local"};
  const enter=async()=>{
   const response=await fetch(endpoint,{headers});assert.equal(response.status,200);
   assert.equal(response.headers.get("access-control-allow-credentials"),"true");
   const raw=response.headers.get("set-cookie")!;
   assert.match(raw,/^__Host-synexa_guest=/);assert.match(raw,/HttpOnly; Secure; SameSite=Lax/);
   const data=await response.json();
   assert.equal(data.ballots[0].selected,null);assert.equal(data.ballots[0].options[0].count,undefined);
   return {cookie:raw.split(";")[0],data};
  };
  const a=await enter(),b=await enter();
  const submit=(cookie:string,ballotType:string,optionKey:string,revision=1,origin="https://synexa.local")=>fetch(endpoint,{method:"POST",headers:{Origin:origin,Cookie:cookie,"Content-Type":"application/json"},body:JSON.stringify({revision,ballotType,optionKey})});
  assert.equal((await submit("","assessment","agree")).status,409);
  assert.equal((await submit(a.cookie,"assessment","agree",1,"https://foreign.example")).status,403);
  assert.equal((await submit(a.cookie,"assessment","invalid")).status,409);
  assert.equal((await submit(a.cookie,"wrong","agree")).status,400);
  assert.equal((await submit(a.cookie+"tampered","assessment","agree")).status,409);
  let response=await submit(a.cookie,"assessment","agree");assert.equal(response.status,200);
  let data=await response.json();assert.equal(data.ballots[0].total,1);assert.equal(data.ballots[1].total,undefined);
  // The other visitor does not learn the total until voting on that ballot.
  data=await(await fetch(endpoint,{headers:{...headers,Cookie:b.cookie}})).json();assert.equal(data.ballots[0].total,undefined);
  response=await submit(a.cookie,"assessment","disagree");data=await response.json();assert.equal(data.ballots[0].total,1);assert.equal(data.ballots[0].selected,"disagree");
  assert.equal(data.ballots[0].options.find((x:{key:string})=>x.key==="agree").count,0);
  response=await submit(b.cookie,"assessment","agree");data=await response.json();assert.equal(data.ballots[0].total,2);
  response=await submit(a.cookie,"participant","participant-1");data=await response.json();assert.equal(data.ballots[1].total,1);
  await Promise.all([submit(a.cookie,"assessment","agree"),submit(a.cookie,"assessment","agree")]);
  data=await(await fetch(endpoint,{headers:{...headers,Cookie:a.cookie}})).json();assert.equal(data.ballots[0].total,2);assert.equal(data.ballots[0].selected,"agree");
  const persisted=await engine.query<{n:string}>("SELECT count(*)::text AS n FROM synexadev.council_votes WHERE council_slug=$1",[sample.slug]);assert.equal(persisted.rows[0].n,"3");
  await assert.rejects(()=>engine.query("INSERT INTO synexadev.council_votes(council_slug,revision,ballot_type,voter_digest,option_key) VALUES($1,1,'assessment','raw','agree')",[sample.slug]));
  await assert.rejects(()=>engine.exec("TRUNCATE synexadev.council_votes"));
  const user=await engine.query<{id:string}>("INSERT INTO synexadev.users(email) VALUES('registered@example.test') RETURNING id");
  await engine.query("INSERT INTO synexadev.council_votes(council_slug,revision,ballot_type,user_id,option_key) VALUES($1,1,'assessment',$2,'agree')",[sample.slug,user.rows[0].id]);
  data=await(await fetch(endpoint,{headers:{...headers,Cookie:a.cookie}})).json();assert.equal(data.ballots[0].total,3);
  const c=await enter();
  for(let i=0;i<20;i++)assert.equal((await submit(c.cookie,"assessment","agree")).status,200);
  assert.equal((await submit(c.cookie,"assessment","agree")).status,429);
  await publish(db,{...sample,title:"New revision"});
  assert.equal((await submit(a.cookie,"assessment","agree",1)).status,409);
  data=await(await fetch(endpoint,{headers:{...headers,Cookie:a.cookie}})).json();assert.equal(data.revision,2);assert.equal(data.ballots[0].selected,null);
  assert.equal((await submit(a.cookie,"assessment","agree",2)).status,200);
  await unpublish(db,sample.slug);
  assert.equal((await fetch(endpoint,{headers:{...headers,Cookie:a.cookie}})).status,404);
  assert.equal((await submit(a.cookie,"participant","participant-1",2)).status,409);
 }finally{await new Promise<void>(resolve=>server.close(()=>resolve()));await engine.close();}
});
