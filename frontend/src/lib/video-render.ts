import { neuralLanguageSupported, isHindi } from "./production";
import { narrationProblem } from "./spoken-dialogue";
import { validateVideoScript } from "./video";

export type RenderMode = "recorded" | "kokoro" | "windows" | "flite" | "preview";
export type RenderState = "running" | "succeeded" | "failed" | "interrupted";
export type RenderJob = {
  id: string;
  councilReference: string;
  title: string;
  presentation?: "debate" | "condensed" | "recap" | "reel";
  mode: RenderMode;
  fullHD: boolean;
  state: RenderState;
  scene: number;
  total: number;
  startedAt: string;
  message: string;
};

export function renderAccessAllowed(headers: Headers, enabled: boolean, mutation = false) {
  if (!enabled) return false;
  const host = headers.get("host");
  // No proxy trust, arbitrary hosts, or cross-site POSTs.
  if (host !== "localhost:3000" && host !== "127.0.0.1:3000") return false;
  const origin = headers.get("origin");
  return (origin === null ? !mutation : origin === "http://" + host)
    && (!mutation || headers.get("content-type")?.split(";")[0].trim().toLowerCase() === "application/json");
}

export function validateRenderRequest(value: unknown, platform: string) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid render request.");
  const v = value as Record<string, unknown>;
  if (v.approved !== true) throw new Error("Approve the script before generating a video.");
  if (v.mode !== "recorded" && v.mode !== "kokoro" && v.mode !== "windows" && v.mode !== "flite" && v.mode !== "preview") throw new Error("Choose a supported narration mode.");
  if (v.mode === "windows" && platform !== "win32") throw new Error("Windows voices require Windows.");
  if (typeof v.fullHD !== "boolean") throw new Error("Choose a supported resolution.");
  const script=validateVideoScript(v.script);
  for(const scene of script.scenes){const issue=narrationProblem(scene.narration);if(issue)throw new Error(scene.id+": "+issue);}
  const active=script.speakers.filter(s=>script.scenes.some(scene=>scene.speakerId===s.id));
  if(v.mode==="kokoro"&&!neuralLanguageSupported(script.language))throw new Error("Neural narration currently supports English and Hindi.");
  if(isHindi(script.language)&&(v.mode==="windows"||v.mode==="flite"))throw new Error("For Hindi narration choose Kokoro.");
  if(v.mode==="windows"&&new Set(active.map(s=>s.voice)).size!==active.length)throw new Error("Windows voice slots must be unique.");
  if(v.mode==="flite"&&new Set(active.map(s=>s.voice%5)).size!==active.length)throw new Error("Flite voices would repeat. Choose Kokoro.");
  if(v.mode==="recorded"){
    if(script.presentation!=="reel")throw new Error("Recorded narration upload is available for reels only.");
    if(!Array.isArray(v.recordings)||v.recordings.length!==script.scenes.length)throw new Error("Choose one WAV or MP3 recording per scene.");
    const recordings: Array<{id:string;ext:"wav"|"mp3";base64:string}>=[];
    let total=0;
    const ids=new Set<string>();
    for(const item of v.recordings){
      if(!item||typeof item!=="object"||typeof item.id!=="string"||!script.scenes.some(s=>s.id===item.id)||ids.has(item.id)||!["wav","mp3"].includes(item.ext)||typeof item.base64!=="string"||item.base64.length>4_000_000||item.base64.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(item.base64))throw new Error("Invalid or duplicate scene recording.");
      total+=item.base64.length;
      if(total>8_000_000)throw new Error("Recordings exceed the combined 6 MB audio limit.");
      ids.add(item.id);recordings.push({id:item.id,ext:item.ext,base64:item.base64});
    }
    return {script,mode:v.mode as RenderMode,fullHD:v.fullHD,recordings};
  }
  return { script, mode: v.mode as RenderMode, fullHD: v.fullHD };
}

export function renderSceneNumber(line: string, total: number): number | undefined {
  const match = /^Rendering scene (\d+)\/(\d+):/.exec(line);
  if (!match || Number(match[2]) !== total) return;
  const n = Number(match[1]);
  return n >= 1 && n <= total ? n : undefined;
}

export function validRenderId(id: string) {
  return /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id);
}
