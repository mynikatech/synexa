import {parseCouncil,type PublicCouncil} from "../../../customer/src/catalog-contract";
export const publicationFiles=[["debate","full-debate.mp4","Full debate"],["condensed","condensed-debate.mp4","Condensed YouTube debate"],["teaser","social-reel.mp4","Social reel"],["cover","thumbnail.webp","Thumbnail"]] as const;
export type PublicationAsset=typeof publicationFiles[number][0];
const validText=(value:string,max:number)=>!!value.trim()&&value.length<=max;
export function publicationReview(draft:PublicCouncil,youtube:string,assets:PublicationAsset[],available:string[],textOnly:boolean,connected:boolean){
 const present=assets.every(key=>available.includes(publicationFiles.find(f=>f[0]===key)?.[1]??""));
 const hasVideo=assets.includes("debate");
 const checks=[
  {id:"details",label:"Public title and question",ok:validText(draft.title,180)&&validText(draft.question,1000)},
  {id:"details",label:"Public summary",ok:validText(draft.summary,6000)},
  {id:"perspectives",label:"All participant perspectives",ok:draft.positions.length===draft.participantCount&&draft.positions.every(p=>validText(p.perspective,3000))},
  {id:"assessment",label:"Moderator assessment and evidence limitations",ok:validText(draft.assessment,10000)&&validText(draft.caveats,4000)},
  {id:"media",label:"Selected media available; full debate or intentional text-only publication",ok:present&&(hasVideo||textOnly)},
  {id:"review",label:"Publisher connected",ok:connected}
 ] as const;
 let document:PublicCouncil|undefined;
 let validationError="";
 try{document=parseCouncil({...draft,media:youtube.trim()?{youtube:youtube.trim()}:{} });}catch(e){validationError=e instanceof Error?e.message:"Invalid publication data.";}
 return {checks,document,validationError,ready:checks.every(c=>c.ok)&&!!document};
}
