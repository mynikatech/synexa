import {categories,type PublicCouncil} from "../../../customer/src/catalog-contract";
import {publicationFiles,type PublicationAsset} from "./publish-review";

export const publicationStages=["details","perspectives","assessment","media","review"] as const;
export type PublicationStage=typeof publicationStages[number];
export type PublicationDraft={
 draft:PublicCouncil;
 selection:PublicationAsset[];
 youtube:string;
 textOnly:boolean;
 stage:PublicationStage;
 participant:number;
};
type DraftStorage=Pick<Storage,"getItem"|"setItem">;
const key=(councilId:string)=>"synexa-publication-draft-v1:"+councilId;

export function initialPublicationDraft(draft:PublicCouncil):PublicationDraft {
 return {draft,selection:[],youtube:"",textOnly:false,stage:"details",participant:0};
}

/** A draft can be incomplete. Final publication validation is deliberately separate. */
export function savePublicationDraft(storage:DraftStorage,councilId:string,state:PublicationDraft,now=new Date().toISOString()){
 const {title,question,category,summary,positions,assessment,caveats,featured,slug}=state.draft;
 storage.setItem(key(councilId),JSON.stringify({
  schema:1,councilId,slug,savedAt:now,
  fields:{title,question,category,summary,positions:positions.map(({alias,perspective})=>({alias,perspective})),assessment,caveats,featured},
  selection:state.selection,youtube:state.youtube,textOnly:state.textOnly,stage:state.stage,participant:state.participant
 }));
 return now;
}

export function loadPublicationDraft(storage:DraftStorage,councilId:string,base:PublicCouncil):{state:PublicationDraft;savedAt:string}{
 const raw=storage.getItem(key(councilId));
 if(raw===null)return {state:initialPublicationDraft(base),savedAt:""};
 const data=JSON.parse(raw);
 const fields=data?.fields;
 if(data?.schema!==1||data.councilId!==councilId||data.slug!==base.slug||typeof data.savedAt!=="string"||!Number.isFinite(Date.parse(data.savedAt))||
 !fields||!["title","question","summary","assessment","caveats"].every(k=>typeof fields[k]==="string")||
 !categories.includes(fields.category)||typeof fields.featured!=="boolean"||
 !Array.isArray(fields.positions)||fields.positions.length!==base.positions.length||
 !fields.positions.every((p:unknown,i:number)=>!!p&&typeof p==="object"&&"alias" in p&&p.alias===base.positions[i].alias&&"perspective" in p&&typeof p.perspective==="string")||
 !Array.isArray(data.selection)||new Set(data.selection).size!==data.selection.length||!data.selection.every((k:unknown)=>publicationFiles.some(f=>f[0]===k))||
 typeof data.youtube!=="string"||typeof data.textOnly!=="boolean"||!publicationStages.includes(data.stage)||
 !Number.isInteger(data.participant)||data.participant<0||data.participant>=base.positions.length)
  throw new Error("Saved publication draft is invalid or belongs to a different council.");
 const draft:PublicCouncil={...base,title:fields.title,question:fields.question,category:fields.category,summary:fields.summary,assessment:fields.assessment,caveats:fields.caveats,featured:fields.featured,positions:fields.positions.map((p:{alias:string;perspective:string})=>({alias:p.alias,perspective:p.perspective}))};
 return {state:{draft,selection:data.selection,youtube:data.youtube,textOnly:data.textOnly,stage:data.stage,participant:data.participant},savedAt:data.savedAt};
}
