import catalog from "./promo-catalog.json";
export const promoPacks=catalog;
export type PromoVisuals={pack:string;images?:string[]};
export const maxPromoImages=4;
export const maxPromoImageChars=110_000;
export function promoPackFor(title:string,topic:string){
  const text=" "+(title+" "+topic).toLowerCase()+" ";
  const matches=(k:string)=>{
    const word=k.trim();
    if(!/^[a-z ]+$/.test(word))return text.includes(word);
    return new RegExp("(?:^|[^a-z0-9])"+word+(word==="ai"?"(?:$|[^a-z0-9])":"")).test(text);
  };
  return promoPacks.find(p=>p.keywords.some(matches))??promoPacks.at(-1)!;
}
export function validatePromo(v:unknown):PromoVisuals{
  if(!v||typeof v!=="object"||Array.isArray(v))throw new Error("Choose a promotional visual pack.");
  const p=v as Partial<PromoVisuals>;
  if(typeof p.pack!=="string"||!promoPacks.some(x=>x.id===p.pack))throw new Error("Unknown promotional visual pack.");
  if(p.images!==undefined&&(!Array.isArray(p.images)||p.images.length>maxPromoImages||p.images.some(s=>typeof s!=="string"||s.length>maxPromoImageChars||!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(s))))throw new Error("Choose up to four compressed JPEG promotional images.");
  return {pack:p.pack,...(p.images?.length?{images:[...p.images]}:{})};
}
export function packImages(pack:string){return (promoPacks.find(p=>p.id===pack)??promoPacks.at(-1)!).images.map(x=>"/production/promo/"+x+".jpg");}


/** Source-grounded trailer hook: prefer a real question over an editorial title.
 * No source verification or invented participant conclusions. */
export function teaserCopy(title:string,topic:string,hindi:boolean){
  const clean=(v:string)=>v.trim().replace(/\s+/gu," ");
  const words=(v:string)=>clean(v).split(/\s+/u).filter(Boolean).length;
  const t=clean(topic), name=clean(title), all=t+" "+name;
  const question=t.match(/^[^?]+\?/u)?.[0];
  const concise=(v:string|undefined,max:number)=>!!v&&words(v)<=max;
  const titleQuestion=name.endsWith("?")&&concise(name,12);
  // This explicit comparison in the supplied topic is framed conditionally;
  // it does not establish that the reported event occurred.
  const comparison=/\bCuba\b/i.test(t)&&/\bUkraine\b/i.test(t)&&/\bTaiwan\b/i.test(t)&&/\b(?:military|force|invasion|attack)\b/i.test(t)&&/\b(?:US|United States|American)\b/i.test(t);
  const olympic=/\bolympic/i.test(all)&&/wealth|money|prosper|econom/i.test(all);
  if(hindi){
    return {
      hook:concise(question,16)&&/[ऀ-ॿ]/u.test(question!)?question!:
        olympic?"क्या पैसा ओलंपिक में जीत की गारंटी दे सकता है?":
        "क्या एआई इस विषय को नए नज़रिये से देखेगा? "+(concise(name,10)?name:""),
      curiosity:"क्या एआई के तर्क आपकी सोच बदल सकते हैं?"
    };
  }
  if(comparison)return {
    hook:"If America's reported action against Cuba was justified, what about Ukraine and Taiwan?",
    curiosity:"One standard, or double standards?"
  };
  if(olympic)return {
    hook:"Can money really buy Olympic glory?",
    curiosity:"Is wealth enough, or does opportunity matter more?"
  };
  // Do not cut a long question mid-clause. Use a concise actual question,
  // a concise topic label, or the editor's title as a last resort.
  const hook=concise(question,16)?question!:
    titleQuestion?name:
    concise(t,10)? "What should we make of this: "+t.replace(/[.!।]$/u,"")+"?":
    concise(name,9)?"What would AI say about "+name.replace(/[.!?।]$/u,"")+"?":
    "Can AI challenge the assumptions behind this debate?";
  return {hook,curiosity:"Will AI change your mind?"};
}
