import catalog from "./production-catalog.json";

export const avatars = catalog.avatars;
export const voices = catalog.voices;
export const studios = catalog.studios;
export const catalogVersion = catalog.version;
export const voiceById = (id: unknown) => voices.find(v=>v.id===id);
export const avatarById = (id: unknown) => avatars.find(v=>v.id===id);
export const studioById = (id: unknown) => studios.find(v=>v.id===id);
export const defaultCast = (index: number) => ({
  avatarId: avatars[index].id, voiceId: voices[index].id, speed: voices[index].speed,
});
export function validSpeed(value: unknown): value is number {
  return typeof value==="number" && Number.isFinite(value) && value>=0.85 && value<=1.15;
}
export function castWarnings(speakers: Array<{avatarId?:string;voiceId?:string;speed?:number}>) {
  const errors:string[]=[];
  if (speakers.some(s=>!avatarById(s.avatarId))) errors.push("Every speaker requires an available avatar.");
  if (speakers.some(s=>!voiceById(s.voiceId)||!validSpeed(s.speed))) errors.push("Every speaker requires an available Kokoro voice and pace.");
  if (new Set(speakers.map(s=>s.avatarId)).size!==speakers.length) errors.push("Each speaker must have a different avatar.");
  if (new Set(speakers.map(s=>voiceById(s.voiceId)?.model)).size!==speakers.length) errors.push("Each speaker must have a different actual model voice.");
  return errors;
}
export function avatarUrl(id: string | undefined, look: "human"|"android"="android") {
  return (look==="human"?"/production/humans/":"/production/avatars/")+(avatarById(id)?.id ?? avatars[0].id)+".png";
}

export const isHindi = (language: string) => /^(?:hindi|hi(?:-in)?|हिंदी|हिन्दी)$/iu.test(language.trim());
export const isEnglish = (language: string) => /^en(?:glish(?:\b.*)?|$|-(?:us|gb)$)/i.test(language.trim());
export const neuralLanguageSupported = (language: string) => isHindi(language)||isEnglish(language);
export const previewLanguage = (language: string) => isHindi(language)?"hi":"en";
export const voiceGroups = [...new Set(voices.map(v=>v.nativeLanguage))];
export function councilCast(index:number,language:string){
  if(!isHindi(language))return defaultCast(index);
  const hindi=voices.filter(v=>v.nativeLanguage==="Hindi");
  const preferred=[hindi[2],hindi[0],hindi[3],hindi[1],...voices.filter(v=>v.nativeLanguage!=="Hindi")][index];
  return {...defaultCast(index),voiceId:preferred.id,speed:preferred.speed};
}
