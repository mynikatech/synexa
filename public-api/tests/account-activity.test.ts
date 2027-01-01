import assert from "node:assert/strict";
import test from "node:test";
import {groupCouncilVotes,type CustomerVote} from "../../customer/src/account-activity.ts";

const ballot=(overrides:Partial<CustomerVote>={}):CustomerVote=>({
 slug:"olympic-glory",title:"Can Money Buy Olympic Glory?",revision:2,
 ballot_type:"assessment",choice:"Agree",current_revision:true,...overrides
});

test("account groups both poll choices under one council link",()=>{
 const input=[ballot(),ballot({ballot_type:"participant",choice:"Blaze"})];
 const groups=groupCouncilVotes(input);
 assert.equal(groups.length,1);
 assert.equal(groups[0].revisions.length,1);
 assert.deepEqual(groups[0].revisions[0].votes,input);
});

test("account keeps distinct councils and previous-revision votes",()=>{
 const archived=ballot({revision:1,current_revision:false,title:"Old title",choice:"Not sure"});
 const current=ballot();
 const other=ballot({slug:"school-week",title:"Four-day school week"});
 const input=[archived,other,current];
 const snapshot=structuredClone(input);
 const groups=groupCouncilVotes(input);
 assert.deepEqual(groups.map(g=>g.slug),["olympic-glory","school-week"]);
 assert.equal(groups[0].title,current.title);
 assert.deepEqual(groups[0].revisions.map(r=>[r.revision,r.current]),[[2,true],[1,false]]);
 assert.deepEqual(groups[0].revisions.flatMap(r=>r.votes),[current,archived]);
 assert.deepEqual(input,snapshot);
});

test("account vote history supports an empty list",()=>assert.deepEqual(groupCouncilVotes([]),[]));
