export type BallotType="assessment"|"participant";
export type PollOption={key:string;label:string;count?:number};
export type AudienceBallot={type:BallotType;options:PollOption[];selected:string|null;total?:number};
export type AudiencePolls={revision:number;ballots:AudienceBallot[]};
export type VoteRequest={revision:number;ballotType:BallotType;optionKey:string};
export function isVoteRequest(value:unknown):value is VoteRequest{
 if(!value||typeof value!=="object"||Array.isArray(value))return false;
 const v=value as Record<string,unknown>;
 return Object.keys(v).length===3&&Number.isInteger(v.revision)&&Number(v.revision)>0&&Number(v.revision)<=2147483647&&
 (v.ballotType==="assessment"||v.ballotType==="participant")&&typeof v.optionKey==="string"&&/^[a-z0-9-]{1,60}$/.test(v.optionKey);
}
