import {createHmac} from "node:crypto";
import type {IncomingMessage,ServerResponse} from "node:http";
import {callDbFunction,type Database} from "./repository.ts";
import {allowedMutation,customerSession,jsonBody,safeName,sessionDigest} from "./customer-auth.ts";
import {clientAddress,cookieToken,guestDigest,guestTokenCookie,issueGuestToken,type GuestVotingConfig} from "./guest-voting.ts";

const validId=(v:unknown):v is string=>typeof v==="string"&&/^[1-9][0-9]{0,17}$/.test(v);
const commentsPath=/^\/api\/v1\/engagement\/councils\/([a-z0-9]+(?:-[a-z0-9]+)*)\/comments$/;
const pageSize=50;
export function createCustomerEngagement(db:Database,origins:string[],config:GuestVotingConfig={}){
 const secret=config.secret??"",guestEnabled=/^[a-f0-9]{64}$/i.test(secret);
 const limits=new Map<string,{count:number;until:number}>();
 let sweep=0;
 function allow(key:string,max:number,window:number){
  const now=Date.now();
  if(now-sweep>=60_000||limits.size>=10000){for(const [k,v] of limits)if(v.until<=now)limits.delete(k);sweep=now;}
  if(limits.size>=10000&&!limits.has(key))return false;
  let b=limits.get(key);if(!b||b.until<=now){b={count:0,until:now+window};limits.set(key,b);}
  if(b.count>=max)return false;b.count++;return true;
 }
 return async(req:IncomingMessage,res:ServerResponse,path:string)=>{
  const send=(status:number,value:unknown)=>{res.writeHead(status,{"Content-Type":"application/json; charset=utf-8"});res.end(JSON.stringify(value));};
  const limited=(seconds=60)=>{res.setHeader("Retry-After",String(seconds));send(429,{error:"Too many requests. Please try again later."});};
  const rawSession=sessionDigest(req),session=rawSession&&await customerSession(db,req)?rawSession:null;
  let guest=(!session&&guestEnabled)?guestDigest(secret,cookieToken(req)):null;
  // Rate-limit using a keyed IP digest only in memory, never persisted.
  const ip=createHmac("sha256",secret).update(clientAddress(req,config.trustLoopbackProxy===true)).digest("hex");
  const match=commentsPath.exec(path);
  const comments=match&&match[1].length<=100?match:null;
  if(req.method==="GET"){
   if(req.headers.origin!==undefined&&!origins.includes(req.headers.origin)){send(403,{error:"Origin not allowed."});return;}
   if(path==="/api/v1/engagement/account-settings"||path==="/api/v1/engagement/notifications"){
    if(!session){send(401,{error:"Sign in first."});return;}
    if(path.endsWith("/account-settings")){
     const settings=(await callDbFunction(db,"fn_account_settings",[session])).rows[0];
     send(settings?200:401,settings?{...settings,active_sessions:Number(settings.active_sessions)}:{error:"Sign in first."});return;
    }
    const before=new URL(req.url??"/","https://example.invalid").searchParams.get("before");
    if(before!==null&&!validId(before)){send(400,{error:"Invalid notification page."});return;}
    const rows=(await callDbFunction(db,"fn_list_notifications",[session,before])).rows;
    const items=rows.slice(0,pageSize);send(200,{items,nextCursor:rows.length>pageSize?items[items.length-1].id:null});return;
   }
   if(path==="/api/v1/engagement/approved-topics"){
    if(!session||(await callDbFunction(db,"fn_is_moderator",[session])).rows[0]?.fn_is_moderator!==true){send(403,{error:"Moderator access required."});return;}
    send(200,{items:(await callDbFunction(db,"fn_list_approved_topics",[session])).rows});return;
   }
   if(path==="/api/v1/engagement/reports"||path==="/api/v1/engagement/moderation-audit"){
    if(!session||(await callDbFunction(db,"fn_is_moderator",[session])).rows[0]?.fn_is_moderator!==true){send(403,{error:"Moderator access required."});return;}
    send(200,{items:(await callDbFunction(db,path.endsWith("/reports")?"fn_list_reports":"fn_list_moderation_audit",[session])).rows});return;
   }
   if(path==="/api/v1/engagement/comment-moderation"){
    if(!session||(await callDbFunction(db,"fn_is_moderator",[session])).rows[0]?.fn_is_moderator!==true){send(403,{error:"Moderator access required."});return;}
    const before=new URL(req.url??"/","https://example.invalid").searchParams.get("before");
    if(before!==null&&!validId(before)){send(400,{error:"Invalid moderation page."});return;}
    const rows=(await callDbFunction(db,"fn_list_comment_moderation",[session,before])).rows;
    const page=rows.slice(0,pageSize);
    send(200,{items:page,nextCursor:rows.length>pageSize?page[page.length-1].id:null});return;
   }
   if(path==="/api/v1/engagement/moderation"){
    if(!session||(await callDbFunction(db,"fn_is_moderator",[session])).rows[0]?.fn_is_moderator!==true){send(403,{error:"Moderator access required."});return;}
    send(200,{items:(await callDbFunction(db,"fn_moderation_queue",[session])).rows});return;
   }
   if(path==="/api/v1/engagement/guest-session"||path==="/api/v1/engagement/topics"||comments){
    if(!allow("read:"+ip,300,60_000)){limited();return;}
    // Initialize a guest session on read, never mint identities on writes.
    if(!session&&!guest&&guestEnabled){
     if(!allow("new:"+ip,120,600_000)){limited(600);return;}
     const token=issueGuestToken(secret);guest=guestDigest(secret,token);
     res.setHeader("Set-Cookie",guestTokenCookie(token));
    }
    if(path==="/api/v1/engagement/guest-session"){
     send(session||guest?200:503,session||guest?{ok:true}:{error:"Guest engagement is not configured."});return;
    }
    if(path==="/api/v1/engagement/topics"){
     send(200,{topics:(await callDbFunction(db,"fn_list_public_topics",[session,guest])).rows});return;
    }
    const params=new URL(req.url??"/","https://example.invalid").searchParams;
    const before=params.get("before"),parent=params.get("parentId");
    if((before!==null&&!validId(before))||(parent!==null&&!validId(parent))){send(400,{error:"Invalid comment page."});return;}
    const rows=(await callDbFunction(db,"fn_read_comment_thread",[comments![1],parent,before])).rows.map(row=>({...row,reply_count:Number(row.reply_count),id:row.id}));
    const page=rows.slice(0,pageSize);
    const approvalRequired=(await callDbFunction(db,"fn_comment_approval_required")).rows[0]?.fn_comment_approval_required!==false;
    send(200,{comments:page,nextCursor:rows.length>pageSize?page[page.length-1].id:null,approvalRequired});return;
   }
   if(path==="/api/v1/engagement/voting-history"||path==="/api/v1/engagement/followed-topics"){
    if(!session){send(401,{error:"Sign in first."});return;}
    if(path.endsWith("/voting-history"))send(200,{votes:(await callDbFunction(db,"fn_list_customer_votes",[session])).rows});
    else send(200,{topics:(await callDbFunction(db,"fn_list_followed_topics",[session])).rows});return;
   }
   if(path==="/api/v1/engagement/bookmarks"){
    if(!session){send(401,{error:"Sign in first."});return;}
    send(200,{bookmarks:(await callDbFunction(db,"fn_list_bookmarks",[session])).rows});return;
   }
   send(404,{error:"Not found."});return;
  }
  if(req.method!=="POST"){send(405,{error:"Method not allowed."});return;}
  if(!allowedMutation(req,origins)){send(403,{error:"Origin not allowed."});return;}
  const report=path==="/api/v1/engagement/report-comment";
  const publicWrite=report||!!comments||path==="/api/v1/engagement/topics"||path==="/api/v1/engagement/topic-vote";
  if(!session&&!publicWrite){send(401,{error:"Sign in first."});return;}
  if(!session&&!guest){
   send(guestEnabled?409:503,{error:guestEnabled?"Refresh the page and allow cookies to participate.":"Guest engagement is not configured."});return;
  }
  if(!session){
   // Persistent per-guest content limits are additionally enforced in SQL.
   // IP limits also constrain repeated cookie creation; topic votes are
   // idempotent per browser and topic, not proof of a unique human.
   const kind=report?"report":comments?"comment":path.endsWith("/topic-vote")?"vote":"suggest";
   const [ipMax,visitorMax,window]=kind==="report"?[30,10,86_400_000]:kind==="comment"?[20,5,3_600_000]:kind==="suggest"?[10,3,86_400_000]:[120,20,60_000];
   if(!allow(kind+"-ip:"+ip,ipMax,window)||!allow(kind+"-guest:"+guest,visitorMax,window)){limited(Math.ceil(window/1000));return;}
  }
  const b=await jsonBody(req);if(!b){send(400,{error:"Invalid request."});return;}
  let ok=false;
  if(path==="/api/v1/engagement/approved-topics"){
   if((await callDbFunction(db,"fn_is_moderator",[session])).rows[0]?.fn_is_moderator!==true){send(403,{error:"Moderator access required."});return;}
   if(!validId(b.id)||typeof b.slug!=="string"||b.slug.length>100||! /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(b.slug)){send(400,{error:"Invalid topic completion."});return;}
   ok=(await callDbFunction(db,"fn_complete_topic",[session,b.id,b.slug])).rows[0]?.fn_complete_topic===true;
   send(ok?200:409,ok?{ok:true}:{error:"Topic or published council unavailable."});return;
  }
  if(report){
   if(!validId(b.id)||typeof b.reason!=="string"||!["spam","abuse","misinformation","other"].includes(b.reason)){send(400,{error:"Invalid report."});return;}
   if(session&&!allow("report-account:"+session,20,86_400_000)){limited(86400);return;}
   ok=(await callDbFunction(db,"fn_report_comment",[session,guest,b.id,b.reason])).rows[0]?.fn_report_comment===true;
   send(ok?200:409,ok?{ok:true}:{error:"Report unavailable or daily limit reached."});return;
  }
  if(path==="/api/v1/engagement/reports"){
   if((await callDbFunction(db,"fn_is_moderator",[session])).rows[0]?.fn_is_moderator!==true){send(403,{error:"Moderator access required."});return;}
   if(!validId(b.id)||!["hide","dismiss"].includes(String(b.decision))){send(400,{error:"Invalid report decision."});return;}
   ok=(await callDbFunction(db,"fn_resolve_report",[session,b.id,b.decision])).rows[0]?.fn_resolve_report===true;
   send(ok?200:409,ok?{ok:true}:{error:"Report already reviewed."});return;
  }
  if(path==="/api/v1/engagement/account-settings"&&typeof b.replyNotifications==="boolean"&&typeof b.topicNotifications==="boolean"){
   ok=(await callDbFunction(db,"fn_save_notification_preferences",[session,b.replyNotifications,b.topicNotifications])).rows[0]?.fn_save_notification_preferences===true;
  }else if(path==="/api/v1/engagement/revoke-other-sessions"&&b.confirm===true){
   ok=(await callDbFunction(db,"fn_revoke_other_sessions",[session])).rows[0]?.fn_revoke_other_sessions===true;
  }else if(path==="/api/v1/engagement/account-deletion"&&typeof b.requested==="boolean"&&(!b.requested||b.confirmation==="DELETE")){
   ok=(await callDbFunction(db,"fn_request_account_deletion",[session,b.requested])).rows[0]?.fn_request_account_deletion===true;
  }else if(path==="/api/v1/engagement/notifications"&&(b.id===null||validId(b.id))){
   ok=(await callDbFunction(db,"fn_read_notifications",[session,b.id])).rows[0]?.fn_read_notifications===true;
  }else if(path==="/api/v1/engagement/account-settings"||path==="/api/v1/engagement/revoke-other-sessions"||path==="/api/v1/engagement/account-deletion"||path==="/api/v1/engagement/notifications"){
   send(400,{error:"Invalid account request."});return;
  }
  if(["/api/v1/engagement/account-settings","/api/v1/engagement/revoke-other-sessions","/api/v1/engagement/account-deletion","/api/v1/engagement/notifications"].includes(path)){
   send(ok?200:409,ok?{ok:true}:{error:"Could not save account changes."});return;
  }
  if(path==="/api/v1/engagement/comment-moderation"){
   if((await callDbFunction(db,"fn_is_moderator",[session])).rows[0]?.fn_is_moderator!==true){send(403,{error:"Moderator access required."});return;}
   if(!validId(b.id)||typeof b.visible!=="boolean"){send(400,{error:"Invalid moderation request."});return;}
   ok=(await callDbFunction(db,"fn_set_comment_visibility",[session,b.id,b.visible])).rows[0]?.fn_set_comment_visibility===true;
   send(ok?200:409,ok?{ok:true}:{error:"Comment visibility has changed or the comment is unavailable."});return;
  }
  if(path==="/api/v1/engagement/moderation"){
   if((await callDbFunction(db,"fn_is_moderator",[session])).rows[0]?.fn_is_moderator!==true){send(403,{error:"Moderator access required."});return;}
   if((b.kind!=="topic"&&b.kind!=="comment")||!validId(b.id)||typeof b.approve!=="boolean"){send(400,{error:"Invalid moderation request."});return;}
   ok=(await callDbFunction(db,"fn_moderate_item",[session,b.kind,b.id,b.approve])).rows[0]?.fn_moderate_item===true;
   send(ok?200:409,ok?{ok:true}:{error:"Item no longer pending."});return;
  }
  if(path==="/api/v1/engagement/bookmarks"&&typeof b.slug==="string"&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(b.slug)&&b.slug.length<=100&&typeof b.saved==="boolean"){
   ok=(await callDbFunction(db,"fn_set_bookmark",[session,b.slug,b.saved])).rows[0]?.fn_set_bookmark===true;
  }else if(path==="/api/v1/engagement/topics"&&typeof b.category==="string"&&typeof b.question==="string"&&b.question.trim().length>=10&&b.question.trim().length<=300&&typeof b.context==="string"&&b.context.length<=2000){
   const args=[b.category,b.question.trim(),b.context.trim()];
   ok=session?(await callDbFunction(db,"fn_suggest_topic",[session,...args])).rows[0]?.fn_suggest_topic===true:
    (await callDbFunction(db,"fn_guest_suggest_topic",[guest,...args])).rows[0]?.fn_guest_suggest_topic===true;
  }else if(path==="/api/v1/engagement/topic-vote"&&validId(b.id)&&typeof b.voted==="boolean"){
   ok=session?(await callDbFunction(db,"fn_vote_topic",[session,b.id,b.voted])).rows[0]?.fn_vote_topic===true:
    (await callDbFunction(db,"fn_guest_vote_topic",[guest,b.id,b.voted])).rows[0]?.fn_guest_vote_topic===true;
  }else if(path==="/api/v1/engagement/topic-follow"&&validId(b.id)&&typeof b.followed==="boolean"){
   ok=(await callDbFunction(db,"fn_set_topic_follow",[session,b.id,b.followed])).rows[0]?.fn_set_topic_follow===true;
  }else if(comments&&typeof b.body==="string"&&b.body.trim().length>=1&&b.body.trim().length<=2000&&(b.parentId===undefined||b.parentId===null||validId(b.parentId))){
   // A guest nickname is optional and clearly labelled as unverified.
   const name=session?null:b.displayName===undefined||b.displayName===""?"Guest":safeName(b.displayName);
   if(!session&&!name){send(400,{error:"Enter a valid display name or leave it blank."});return;}
   const result=(await callDbFunction(db,"fn_post_thread_comment",[session,guest,name,comments[1],b.body.trim(),b.parentId??null])).rows[0]?.fn_post_thread_comment;
   if(result==="visible"||result==="pending"){send(200,{ok:true,status:result});return;}
   send(409,{error:"Could not save. The item may be unavailable or the participation limit reached."});return;
  }else{send(400,{error:"Invalid request."});return;}
  send(ok?200:409,ok?{ok:true}:{error:"Could not save. The item may be unavailable or the participation limit reached."});
 };
}
