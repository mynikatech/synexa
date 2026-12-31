import {test} from "node:test";
import assert from "node:assert/strict";
import {createResendOtpSender,generateSecureOtp} from "../src/customer-auth.ts";
import {createApp} from "../src/http.ts";
import type {Database} from "../src/repository.ts";

test("secure OTP generator always returns six digits including possible leading zeros",()=>{
 for(let i=0;i<100;i++)assert.match(generateSecureOtp(),/^\d{6}$/);
});

test("Resend adapter builds the expected server-side request without network access",async()=>{
 let calls=0;
 const mock:typeof fetch=async(url,init)=>{
  calls++;
  assert.equal(url,"https://api.resend.com/emails");
  assert.equal(init?.method,"POST");
  const headers=new Headers(init?.headers);
  assert.equal(headers.get("authorization"),"Bearer test-resend-key");
  assert.equal(headers.get("idempotency-key"),"synexa-otp-"+"a".repeat(64));
  assert.equal(headers.get("content-type"),"application/json");
  assert(init?.signal instanceof AbortSignal);
  const body=JSON.parse(String(init?.body));
  assert.deepEqual(body.to,["reader@example.test"]);
  assert.equal(body.from,"Synexa <login@example.test>");
  assert.equal(body.subject,"Your Synexa sign-in code");
  assert.match(body.text,/012345/);
  assert.match(body.text,/5 minutes/);
  return new Response(JSON.stringify({id:"fake-email-id"}),{status:200});
 };
 await createResendOtpSender("test-resend-key","Synexa <login@example.test>",mock)("reader@example.test","012345","a".repeat(64));
 assert.equal(calls,1);
});

test("Resend rejection or transport failure rejects delivery",async()=>{
 const errors:typeof fetch=async()=>new Response("provider-only diagnostic",{status:429});
 await assert.rejects(createResendOtpSender("fake","fake",errors)("reader@example.test","012345","id"),{message:"Email delivery failed."});
 const unavailable:typeof fetch=async()=>{throw new Error("network unavailable");};
 await assert.rejects(createResendOtpSender("fake","fake",unavailable)("reader@example.test","012345","id"));
});

test("missing credentials fail closed, without mock or database access",async()=>{
 const db:Database={schema:"synexadev",query:async()=>{throw new Error("Unexpected DB call");}};
 const server=createApp(db,["https://synexa.local"],undefined,{}, {secret:"ab".repeat(32)});
 try{
  await new Promise<void>(r=>server.listen(0,"127.0.0.1",r));
  const addr=server.address();assert(addr&&typeof addr!=="string");
  const url="http://127.0.0.1:"+addr.port+"/api/v1/auth/";
  assert.deepEqual(await(await fetch(url+"config")).json(),{email:false,google:false});
  for(const path of ["email/start","email/verify","google/start"]){
   const r=await fetch(url+path,{method:"POST",headers:{Origin:"https://synexa.local","Content-Type":"application/json"},body:JSON.stringify({email:"reader@example.test",consent:true})});
   assert.equal(r.status,503);
  }
 }finally{await new Promise<void>(r=>server.close(()=>r()));}
});

test("Google OAuth starts with state, nonce and S256 PKCE; mismatched state is rejected locally",async()=>{
 const db:Database={schema:"synexadev",query:async()=>{throw new Error("Unexpected DB call");}};
 const server=createApp(db,["https://synexa.local"],undefined,{},{
  secret:"ab".repeat(32),googleClientId:"mock-client-id",googleClientSecret:"mock-secret",
  webOrigin:"https://synexa.local",apiOrigin:"https://api.synexa.local"
 });
 try{
  await new Promise<void>(r=>server.listen(0,"127.0.0.1",r));
  const addr=server.address();assert(addr&&typeof addr!=="string");
  const url="http://127.0.0.1:"+addr.port+"/api/v1/auth/";
  assert.deepEqual(await(await fetch(url+"config")).json(),{email:false,google:true});
  const start=await fetch(url+"google/start",{method:"POST",headers:{Origin:"https://synexa.local","Content-Type":"application/json"},body:JSON.stringify({consent:true})});
  assert.equal(start.status,200);
  const authorize=new URL((await start.json()).url);
  assert.equal(authorize.protocol,"https:");
  assert.equal(authorize.searchParams.get("client_id"),"mock-client-id");
  assert.equal(authorize.searchParams.get("redirect_uri"),"https://api.synexa.local/api/v1/auth/google/callback");
  assert.equal(authorize.searchParams.get("code_challenge_method"),"S256");
  assert(authorize.searchParams.get("code_challenge"));
  assert.match(authorize.searchParams.get("nonce")??"",/^[a-f0-9]{64}$/);
  const state=authorize.searchParams.get("state");assert.match(state??"",/^[a-f0-9]{64}$/);
  const cookie=start.headers.getSetCookie()[0];assert(cookie.includes("HttpOnly"));assert(cookie.includes("__Host-synexa_oauth="+state));
  const denied=await fetch(url+"google/callback?state=wrong&code=never-exchanged",{headers:{Cookie:cookie.split(";")[0]},redirect:"manual"});
  assert.equal(denied.status,303);assert.equal(denied.headers.get("location"),"https://synexa.local/account?error=google");
 }finally{await new Promise<void>(r=>server.close(()=>r()));}
});
