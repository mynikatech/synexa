import {callDbFunction,type Database} from "./repository.ts";
import type {AudiencePolls,AudienceBallot,BallotType,VoteRequest} from "../../customer/src/poll-contract.ts";

export async function readPolls(db:Database,slug:string,voterDigest:string,account=false):Promise<AudiencePolls|null>{
 const result=await callDbFunction(db,account?"fn_get_account_polls":"fn_get_council_polls",[slug,voterDigest]);
 if(!result.rows.length)return null;
 const ballots:AudienceBallot[]=[];
 for(const type of ["assessment","participant"] as BallotType[]){
  const rows=result.rows.filter(row=>row.ballot_type===type);
  if(!rows.length)continue;
  const selected=typeof rows[0].selected==="string"?rows[0].selected:null;
  // Do not reveal the aggregate for a ballot until this visitor has voted.
  const options=rows.map(row=>({key:String(row.option_key),label:String(row.label),...(selected?{count:Number(row.votes)}:{})}));
  ballots.push({type,selected,options,...(selected?{total:options.reduce((sum,o)=>sum+(o.count??0),0)}:{})});
 }
 return {revision:Number(result.rows[0].revision),ballots};
}

export async function castGuestVote(db:Database,slug:string,voterDigest:string,vote:VoteRequest,account=false):Promise<boolean>{
 const result=await callDbFunction(db,account?"fn_cast_account_vote":"fn_cast_guest_vote",[slug,vote.revision,voterDigest,vote.ballotType,vote.optionKey]);
 return result.rows[0]?.[account?"fn_cast_account_vote":"fn_cast_guest_vote"]===true;
}
