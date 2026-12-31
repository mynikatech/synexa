import {test} from "node:test";
import assert from "node:assert/strict";
import {PGlite} from "@electric-sql/pglite";
import {readFile} from "node:fs/promises";
import {publish,unpublish,listPublic,getPublic,getAdminPublication,schemaName,type Database} from "../src/repository.ts";
import {schemaForEnvironment,databaseForEnvironment,validateDatabaseTarget,validateDatabaseLogin} from "../src/db.ts";
import {createApp} from "../src/http.ts";
import {parseCouncil,parseCatalog} from "../../customer/src/catalog-contract.ts";
const sample=JSON.parse(await readFile(new URL("../examples/demo-council.json",import.meta.url),"utf8"));
test("public contract rejects private keys, invalid URLs, invalid alias/count, duplicates",()=>{
  assert.throws(()=>parseCouncil({...sample,privateNotes:"secret"}));
  assert.throws(()=>parseCouncil({...sample,positions:[{alias:"A",perspective:"x",prompt:"secret"}]}));
  assert.throws(()=>parseCouncil({...sample,media:{debate:"javascript:alert(1)"}}));
  assert.throws(()=>parseCouncil({...sample,media:{youtube:"https://example.com"}}));
  assert.throws(()=>parseCouncil({...sample,participantCount:1}));
  assert.throws(()=>parseCatalog({schema:1,councils:[sample,sample]}));
  assert.equal(parseCouncil(sample).slug,sample.slug);
});
test("Dedicated database target is enforced",()=>{
  for(const [environment,database] of [["local","synexa_dev"],["dev","synexa_dev"],["prod","synexa"]]){
    assert.equal(databaseForEnvironment(environment),database);
    validateDatabaseTarget("postgresql://reader:pw@localhost:5432/"+database+"?sslmode=require",environment);
    assert.throws(()=>validateDatabaseTarget("postgresql://reader:pw@localhost:5432/memgine",environment));
    assert.throws(()=>validateDatabaseTarget("postgresql://reader:pw@localhost:5432/"+database+"?database=memgine",environment));
  }
  assert.throws(()=>validateDatabaseTarget("postgresql://reader:pw@localhost:5432/synexa","local"));
  validateDatabaseLogin("postgresql://synexa_app_dev:pw@localhost:5432/synexa_dev","local","app");
  validateDatabaseLogin("postgresql://synexa_dev_user:pw@localhost:5432/synexa_dev","dev","migration");
  validateDatabaseLogin("postgresql://synexa_app_prod:pw@localhost:5432/synexa","prod","app");
  assert.throws(()=>validateDatabaseLogin("postgresql://synexa_dev_user:pw@localhost:5432/synexa_dev","local","app"));
  assert.throws(()=>validateDatabaseLogin("postgresql://synexa_app_dev:pw@localhost:5432/synexa_dev","local","migration"));
});
test("PostgreSQL schema, publication lifecycle and HTTP visibility",async()=>{
  const engine=new PGlite();const db:Database={schema:"synexadev",query:async(sql,params)=>{const result=await engine.query<Record<string,unknown>>(sql,params);return result;}};
  // Exercise exactly the SQL referenced by the Liquibase changesets.
  // PGlite does not execute the Java Liquibase runner or tracking tables.
  const changelog=await readFile(new URL("../../DB/liquibase/baseline/000-initial-baseline.yaml",import.meta.url),"utf8");
  const baselineFiles=[...changelog.matchAll(/^\s*path:\s*(sql\/[^\s]+\.sql)\s*$/gm)].map(match=>match[1]);
  assert.deepEqual(baselineFiles,["sql/001-schema-creation.sql","sql/010-tables.sql","sql/020-indexes.sql","sql/030-foreign-keys.sql","sql/040-validation-constraints.sql","sql/050-reference-data.sql"]);
  // The database administrator owns the physical database. A non-superuser
  // migration login owns the schema and executes the unchanged baseline.
  await engine.exec("CREATE ROLE synexa_dev_user LOGIN; CREATE ROLE synexa_app_dev LOGIN; CREATE ROLE synexa_prod_user LOGIN; CREATE ROLE synexa_app_prod LOGIN;");
  // PGlite runs in template1 and cannot modify database-level grants.
  // The real bootstrap grants CREATE on the dedicated database. In this
  // test, run the redundant CREATE SCHEMA IF NOT EXISTS as admin, then
  // execute the table/index/constraint/reference SQL as its actual owner.
  for(const schema of ["synexadev","synexa"]){
    const owner=schema==="synexadev"?"synexa_dev_user":"synexa_prod_user";
    await engine.exec("CREATE SCHEMA "+schema+" AUTHORIZATION "+owner+";");
    for(const file of baselineFiles){
      const sql=await readFile(new URL("../../DB/liquibase/baseline/"+file,import.meta.url),"utf8");
      if(file===baselineFiles[1])await engine.exec("SET ROLE "+owner+";");
      await engine.exec(sql.replaceAll("${schemaName}",schema));
    }
    await engine.exec("RESET ROLE");
  }
  // Baseline includes real launch reference rows but no demo councils or users.
  for(const schema of ["synexadev","synexa"]){
    for(const table of ["public_councils","users","council_votes","council_comments"]){
      const count=await engine.query<{count:number}>(`SELECT count(*)::int AS count FROM "${schema}".${table}`);
      assert.equal(count.rows[0].count,0);
    }
    const roles=await engine.query<{code:string}>(`SELECT code FROM "${schema}".roles ORDER BY code`);
    assert.deepEqual(roles.rows.map(r=>r.code),["admin","customer","moderator"]);
    const categories=await engine.query<{label:string}>(`SELECT label FROM "${schema}".council_categories ORDER BY sort_order`);
    assert.deepEqual(categories.rows.map(r=>r.label),["World affairs","Science & technology","Society","Economy","Sport","Education"]);
  }
  const acceptanceSql=await readFile(new URL("../../DB/tests/001-public-councils-baseline.sql",import.meta.url),"utf8");
  const acceptance=await engine.query<Record<string,unknown>>(acceptanceSql);
  assert.equal(acceptance.rows.length,2);
  for(const row of acceptance.rows){
    for(const key of ["has_launch_tables","has_publication_index","has_revision_fk","has_vote_option_fk","has_validation_constraints"])assert.equal(row[key],true,key);
  }
  // An unrelated public table must never be used by the customer API.
  await engine.exec("CREATE TABLE public.public_councils (slug text);");
  assert.equal(schemaForEnvironment("local"),"synexadev");
  assert.equal(schemaForEnvironment("dev"),"synexadev");
  assert.equal(schemaForEnvironment("prod"),"synexa");
  assert.throws(()=>schemaForEnvironment("staging"));
  assert.throws(()=>schemaName({schema:"public" as never}));
  const reviewed={...sample,coverUrl:"https://example.com/cover.jpg",media:{debate:"https://example.com/debate.mp4",teaser:"https://example.com/reel.mp4",youtube:"https://youtu.be/demo"}};
  // Test the actual post-baseline grants and non-superuser ownership.
  const grantScript=await readFile(new URL("../../DB/liquibase/sql/010-application-access.sql",import.meta.url),"utf8");
  const dmlScript=await readFile(new URL("../../DB/liquibase/sql/020-application-dml.sql",import.meta.url),"utf8");
  for(const [schema,owner,app] of [["synexadev","synexa_dev_user","synexa_app_dev"],["synexa","synexa_prod_user","synexa_app_prod"]]){
    await engine.exec("SET ROLE "+owner);
    // Liquibase creates these bookkeeping tables before applying the change.
    await engine.exec(`CREATE TABLE "${schema}".databasechangelog (id text); CREATE TABLE "${schema}".databasechangeloglock (id int);`);
    await engine.exec(grantScript.replaceAll("${schemaName}",schema).replaceAll("${appRole}",app));
    await engine.exec("RESET ROLE; SET ROLE "+app);
    await engine.query(`SELECT * FROM "${schema}".public_councils`);
    await assert.rejects(()=>engine.query(`SELECT * FROM "${schema}".users`));
    await engine.exec("RESET ROLE; SET ROLE "+owner);
    await engine.exec(dmlScript.replaceAll("${schemaName}",schema).replaceAll("${appRole}",app));
    for(const file of ["030-anonymous-voting.sql","040-council-functions.sql"]){
      const sql=await readFile(new URL("../../DB/liquibase/sql/"+file,import.meta.url),"utf8");
      await engine.exec(sql.replaceAll("${schemaName}",schema).replaceAll("${appRole}",app));
    }
    await engine.exec("RESET ROLE; SET ROLE "+app);
    const fn=await engine.query<{allowed:boolean}>( "SELECT has_function_privilege($1,$2,'EXECUTE') AS allowed",[app,schema+".fn_publish_council(jsonb)"]);
    assert.equal(fn.rows[0].allowed,true);
    const publicGrant=await engine.query("SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN LATERAL aclexplode(p.proacl) a WHERE n.nspname=$1 AND p.proname LIKE 'fn_%' AND a.grantee=0 AND a.privilege_type='EXECUTE'",[schema]);
    assert.equal(publicGrant.rows.length,0);
    const tables=await engine.query<{tablename:string}>(`SELECT tablename FROM pg_tables WHERE schemaname='${schema}' AND tablename NOT IN ('databasechangelog','databasechangeloglock')`);
    assert.equal(tables.rows.length,18);
    for(const {tablename} of tables.rows){
      for(const privilege of ["SELECT","INSERT","UPDATE","DELETE"]){
        const result=await engine.query<{allowed:boolean}>("SELECT has_table_privilege($1,$2) AS allowed",[schema+"."+tablename,privilege]);
        assert.equal(result.rows[0].allowed,true,tablename+" "+privilege);
      }
      for(const privilege of ["TRUNCATE","REFERENCES","TRIGGER","SELECT WITH GRANT OPTION"]){
        const result=await engine.query<{allowed:boolean}>("SELECT has_table_privilege($1,$2) AS allowed",[schema+"."+tablename,privilege]);
        assert.equal(result.rows[0].allowed,false,tablename+" "+privilege);
      }
    }
    await assert.rejects(()=>engine.query(`CREATE TABLE "${schema}".unauthorized(id int)`));
    await assert.rejects(()=>engine.query(`ALTER TABLE "${schema}".users ADD COLUMN unauthorized text`));
    await assert.rejects(()=>engine.query(`DROP TABLE "${schema}".users`));
    await assert.rejects(()=>engine.query(`TRUNCATE "${schema}".users CASCADE`));
    await assert.rejects(()=>engine.query(`SELECT * FROM "${schema}".databasechangelog`));
    await assert.rejects(()=>engine.query(`SELECT * FROM "${schema}".databasechangeloglock`));
    await engine.exec("RESET ROLE");
  }
  // Execute the entire publication and engagement lifecycle as the app role.
  await engine.exec("SET ROLE synexa_app_dev");
  await engine.query("DELETE FROM synexadev.council_categories WHERE label='Sport'");
  await assert.rejects(()=>publish(db,{...sample,slug:"invalid-reference",category:"Sport"}));
  assert.equal((await engine.query("SELECT 1 FROM synexadev.public_councils WHERE slug='invalid-reference'")).rows.length,0);
  await engine.query("INSERT INTO synexadev.council_categories(code,label,sort_order) VALUES('sport','Sport',5)");
  await publish(db,reviewed);
  assert.equal((await getPublic(db,sample.slug))?.title,sample.title);
  assert.deepEqual(await getAdminPublication(db,sample.slug),parseCouncil({...reviewed,publishedAt:new Date(reviewed.publishedAt).toISOString()}));
  assert.deepEqual((await getPublic(db,sample.slug))?.media,{debate:reviewed.media.debate});
  // The new revision pointer must not reference a missing publication.
  await assert.rejects(()=>engine.query("UPDATE synexadev.public_councils SET revision=999 WHERE slug=$1",[sample.slug]));
  const user=await engine.query<{id:string}>("INSERT INTO synexadev.users(email) VALUES('test@example.com') RETURNING id");
  const userId=user.rows[0].id;
  await assert.rejects(()=>engine.query("INSERT INTO synexadev.users(email) VALUES('test@example.com')"));
  await engine.query("INSERT INTO synexadev.user_profiles(user_id,display_name) VALUES($1,'Demo reader')",[userId]);
  await engine.query("UPDATE synexadev.user_profiles SET display_name='Updated reader' WHERE user_id=$1",[userId]);
  await engine.query("DELETE FROM synexadev.user_profiles WHERE user_id=$1",[userId]);
  await engine.query("INSERT INTO synexadev.user_profiles(user_id,display_name) VALUES($1,'Demo reader')",[userId]);
  await engine.query("INSERT INTO synexadev.user_roles(user_id,role_code) VALUES($1,'customer')",[userId]);
  await assert.rejects(()=>engine.query("INSERT INTO synexadev.user_roles(user_id,role_code) VALUES($1,'unknown')",[userId]));
  await assert.rejects(()=>engine.query("INSERT INTO synexadev.user_sessions(user_id,token_digest,expires_at) VALUES($1,'raw-token',now()+interval '1 day')",[userId]));
  await engine.query("INSERT INTO synexadev.user_sessions(user_id,token_digest,expires_at) VALUES($1,repeat('a',64),now()+interval '1 day')",[userId]);
  await engine.query("INSERT INTO synexadev.user_consents(user_id,consent_type,policy_version,granted) VALUES($1,'terms','v1',true)",[userId]);
  const options=await engine.query<{ballot_type:string}>(`SELECT ballot_type FROM synexadev.council_vote_options WHERE council_slug=$1 AND revision=1`,[sample.slug]);
  assert.equal(options.rows.filter(r=>r.ballot_type==="assessment").length,3);
  assert.equal(options.rows.filter(r=>r.ballot_type==="participant").length,sample.positions.length);
  const vote=(revision:number,key:string)=>engine.query("INSERT INTO synexadev.council_votes(council_slug,revision,ballot_type,user_id,option_key) VALUES($1,$2,'participant',$3,$4)",[sample.slug,revision,userId,key]);
  await assert.rejects(()=>vote(1,"non-existent"));
  await vote(1,"participant-1");
  await assert.rejects(()=>vote(1,"participant-2"));
  const comment=await engine.query<{id:string,status:string}>("INSERT INTO synexadev.council_comments(council_slug,revision,user_id,body) VALUES($1,1,$2,'A comment') RETURNING id,status",[sample.slug,userId]);
  assert.equal(comment.rows[0].status,"pending");
  await assert.rejects(()=>engine.query("INSERT INTO synexadev.council_comments(council_slug,revision,user_id,body) VALUES($1,1,$2,'  ')",[sample.slug,userId]));
  await engine.query("INSERT INTO synexadev.council_bookmarks(user_id,council_slug) VALUES($1,$2)",[userId,sample.slug]);
  await engine.query("INSERT INTO synexadev.council_daily_views(council_slug,view_date,view_count) VALUES($1,current_date,1)",[sample.slug]);
  await engine.query("INSERT INTO synexadev.content_reports(reporter_id,council_slug,comment_id,reason) VALUES($1,$2,$3,'Review comment')",[userId,sample.slug,comment.rows[0].id]);

  await publish(db,{...sample,slug:"future",publishedAt:"2099-01-01T00:00:00Z"});
  assert.equal((await listPublic(db)).councils.length,1);
  await assert.rejects(()=>listPublic({...db,schema:"synexa"}));
  await engine.exec("RESET ROLE; SET ROLE synexa_app_prod");
  assert.equal((await listPublic({...db,schema:"synexa"})).councils.length,0);
  await engine.exec("RESET ROLE; SET ROLE synexa_app_dev");
  assert.equal(await getPublic(db,"future"),null);
  await assert.rejects(()=>engine.query("INSERT INTO synexadev.content_reports(reporter_id,council_slug,comment_id,reason) VALUES($1,'future',$2,'Wrong council')",[userId,comment.rows[0].id]));
  assert.equal(await getPublic(db,"' OR 1=1 --"),null);
  const server=createApp(db,["https://synexa.local"]);
  await new Promise<void>(resolve=>server.listen(0,"127.0.0.1",resolve));
  try{
    const addr=server.address();assert(addr&&typeof addr!=="string");
    const base="http://127.0.0.1:"+addr.port;
    const response=await fetch(base+"/api/v1/councils",{headers:{Origin:"https://synexa.local"}});
    assert.equal(response.status,200);assert.equal(response.headers.get("access-control-allow-origin"),"https://synexa.local");
    const listed=(await response.json()).councils[0];assert.equal(listed.slug,sample.slug);assert.deepEqual(listed.media,{debate:reviewed.media.debate});
    assert.deepEqual((await(await fetch(base+"/api/v1/councils/"+sample.slug)).json()).media,{debate:reviewed.media.debate});
    assert.equal((await fetch(base+"/api/v1/councils/future")).status,404);
    assert.equal((await fetch(base+"/api/v1/councils",{method:"POST"})).status,405);
    assert.equal((await fetch(base+"/api/v1/councils",{headers:{Origin:"https://untrusted.example"}})).headers.get("access-control-allow-origin"),null);
    assert(await unpublish(db,sample.slug));assert.equal((await fetch(base+"/api/v1/councils/"+sample.slug)).status,404);
    await publish(db,{...sample,title:"Revised demo"});assert.equal((await getPublic(db,sample.slug))?.title,"Revised demo");
    assert.equal((await engine.query<{revision:number}>("SELECT revision FROM synexadev.public_councils WHERE slug=$1",[sample.slug])).rows[0].revision,2);
    assert.equal((await engine.query("SELECT 1 FROM synexadev.council_publications WHERE council_slug=$1",[sample.slug])).rows.length,2);
    const preserved=await engine.query<{option_key:string,revision:number}>("SELECT option_key,revision FROM synexadev.council_votes WHERE council_slug=$1",[sample.slug]);
    assert.equal(preserved.rows[0].revision,1);
    assert.equal(preserved.rows[0].option_key,"participant-1");
    await vote(2,"participant-2");
    assert.equal((await getPublic(db,sample.slug))?.media.debate,undefined);
    // A failed current-pointer update leaves the last valid revision intact.
    const before=await engine.query<{revision:number}>("SELECT revision FROM synexadev.public_councils WHERE slug=$1",[sample.slug]);
    await assert.rejects(()=>engine.query("UPDATE synexadev.public_councils SET revision=1000 WHERE slug=$1",[sample.slug]));
    assert.deepEqual(await engine.query("SELECT revision FROM synexadev.public_councils WHERE slug=$1",[sample.slug]).then(r=>r.rows),before.rows);
  }finally{await new Promise<void>(resolve=>server.close(()=>resolve()));await engine.close();}
});
