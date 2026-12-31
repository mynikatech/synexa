import type {PublicCouncil} from "./catalog-contract";

// Deliberately conservative singular/plural normalization (not fuzzy guesses).
function terms(value:string):string[]{
 return (value.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().match(/[\p{L}\p{N}]+/gu)??[]).map(word=>{
  if(word.length>4&&word.endsWith("ies"))return word.slice(0,-3)+"y";
  if(word.length>3&&/(ches|shes|xes|zes|sses)$/.test(word))return word.slice(0,-2);
  if(word.length>3&&word.endsWith("s")&&!/(ss|us|is)$/.test(word))return word.slice(0,-1);
  return word;
 });
}
export function matchesCouncil(council:PublicCouncil,query:string){
 const requested=terms(query);
 if(!requested.length)return true;
 const index=new Set(terms([council.title,council.question,council.summary,council.category,council.language,...council.positions.map(p=>p.alias+" "+p.perspective)].join(" ")));
 return requested.every(word=>index.has(word)||[...index].some(token=>word.length>=3&&token.startsWith(word)));
}
export function latestCouncils(councils:PublicCouncil[]){
 return [...councils].sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt)||a.slug.localeCompare(b.slug));
}
