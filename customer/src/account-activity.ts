export type CustomerVote={
 slug:string;title:string;revision:number;ballot_type:string;choice:string;current_revision:boolean;
};

export type CouncilVotes={slug:string;title:string;revisions:{revision:number;current:boolean;votes:CustomerVote[]}[]};

// Keep every recorded ballot, including votes on archived revisions, but
// render the council link only once. Preserve the API's council ordering.
export function groupCouncilVotes(votes:readonly CustomerVote[]):CouncilVotes[]{
 const groups=new Map<string,CouncilVotes>();
 for(const vote of votes){
  let group=groups.get(vote.slug);
  if(!group){group={slug:vote.slug,title:vote.title,revisions:[]};groups.set(vote.slug,group);}
  let revision=group.revisions.find(r=>r.revision===vote.revision);
  if(!revision){revision={revision:vote.revision,current:vote.current_revision,votes:[]};group.revisions.push(revision);}
  revision.current=revision.current||vote.current_revision;
  revision.votes.push(vote);
  if(vote.current_revision)group.title=vote.title;
 }
 for(const group of groups.values())group.revisions.sort((a,b)=>Number(b.current)-Number(a.current)||b.revision-a.revision);
 return [...groups.values()];
}
