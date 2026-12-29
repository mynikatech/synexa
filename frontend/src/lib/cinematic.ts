import cast from "./cinematic-cast.json";
import { councilCast, isHindi } from "./production";
import type {VideoScript,VideoSpeaker} from "./video";
export const cinematicStudioId="cinematic";
export function cinematicAvatars(count:number): readonly string[] {
 return cast[String(count) as keyof typeof cast]??[];
}
export function cinematicCastValid(speakers:VideoSpeaker[]):boolean {
 const allowed=cinematicAvatars(speakers.length);
 return allowed.length>0 && speakers.find(s=>s.id==="moderator")?.avatarId==="adrian" &&
   allowed.every(id=>speakers.some(s=>s.avatarId===id));
}
/** Establish the photographed room's physical cast; preserve selected voices. */
export function selectCinematic(script:VideoScript):VideoScript {
 const allowed=cinematicAvatars(script.speakers.length);
 if(!allowed.length||script.presentation==="recap")throw new Error("Cinematic roundtable requires a debate or reel with 3–9 total speakers, including the moderator.");
 let i=1;
 const speakers=cinematicCastValid(script.speakers)?script.speakers:script.speakers.map(s=>({...s,avatarId:s.id==="moderator"?"adrian":allowed[i++]}));
 return {...script,studioId:cinematicStudioId,avatarLook:"human",speakers};
}
/** All guest identities are present in every shot; swapping preserves uniqueness. */
export function swapCinematicAvatar(script:VideoScript,id:string,avatarId:string):VideoScript {
 const target=script.speakers.find(s=>s.id===id),other=script.speakers.find(s=>s.avatarId===avatarId);
 if(!target||!other||target.id==="moderator"||other.id==="moderator")return script;
 return {...script,speakers:script.speakers.map(s=>s.id===target.id?{...s,avatarId}:s.id===other.id?{...s,avatarId:target.avatarId}:s)};
}
export function cinematicShotUrl(script:VideoScript,shot:string):string {
 const allowed=[...cinematicAvatars(script.speakers.length),"wide","overhead","reverse",...(script.speakers.length===4?["reaction"]:[])];
 return "/production/cinematic/"+script.speakers.length+"/"+(allowed.includes(shot)?shot:"wide")+".jpg";
}

/** Default cast for a newly created or explicitly reset cinematic production. */
export function starterCinematic(script:VideoScript):VideoScript {
 const selected=selectCinematic(script);
 if(selected.speakers.length!==4||isHindi(script.language))return selected;
 const v=councilCast(4,script.language);
 return {...selected,speakers:selected.speakers.map(s=>s.avatarId==="lyra"?{...s,voiceId:v.voiceId,speed:v.speed}:s)};
}
