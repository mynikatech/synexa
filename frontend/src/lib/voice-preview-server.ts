import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { voiceById, validSpeed, catalogVersion } from "./production";

const videoDir=path.resolve(process.cwd(),"../video");
const cacheDir=path.join(videoDir,"output","voice-samples");
const root=globalThis as typeof globalThis & {synexaVoicePreview?:boolean};
export function neuralAssetsAvailable() {
  return ["kokoro-v1.0.onnx","voices-v1.0.bin"].every(name=>existsSync(path.join(videoDir,"models","kokoro",name)));
}
export function voicePreviewActive(){return root.synexaVoicePreview===true;}
function audioBytes(file:string){return new Uint8Array(readFileSync(file));}
async function runPreview(args:string[],final:string){
  if(!neuralAssetsAvailable())throw new Error("Install the local Kokoro model first using video/setup-kokoro.ps1.");
  mkdirSync(cacheDir,{recursive:true});
  if(existsSync(final)&&statSync(final).size>44)return audioBytes(final);
  if(voicePreviewActive())throw new Error("Another voice preview is being generated. Please wait.");
  root.synexaVoicePreview=true;
  const tmp=path.join(cacheDir,randomUUID()+".wav");
  try{
    await new Promise<void>((resolve,reject)=>{
      const child=spawn(process.env.SYNEXA_PYTHON||(process.platform==="win32"?"python":"python3"),[
        "-u",path.join(videoDir,"neural_voice.py"),...args,"--output",tmp,
      ],{cwd:videoDir,shell:false,windowsHide:true,stdio:["ignore","ignore","pipe"],env:{...process.env,PYTHONIOENCODING:"utf-8"}});
      let stderr="";
      child.stderr.setEncoding("utf8").on("data",(chunk:string)=>{stderr=(stderr+chunk).slice(-3000);});
      let timedOut=false;
      const timeout=setTimeout(()=>{timedOut=true;child.kill();},240000);
      child.on("error",error=>{clearTimeout(timeout);reject(error);});
      child.on("close",code=>{clearTimeout(timeout);if(timedOut)reject(new Error("Voice preview timed out."));else if(code===0)resolve();else reject(new Error(stderr.trim()||"Neural voice preview failed."));});
    });
    if(!existsSync(tmp)||statSync(tmp).size<=44)throw new Error("No voice audio was generated.");
    renameSync(tmp,final);
    return audioBytes(final);
  }finally{
    if(existsSync(tmp))unlinkSync(tmp);
    root.synexaVoicePreview=false;
  }
}
export async function generateVoicePreview(voiceId:unknown,speed:unknown,language:unknown="en"):Promise<Uint8Array> {
  if(language!=="en"&&language!=="hi")throw new Error("Choose English or Hindi audition.");
  const voice=voiceById(voiceId);
  if(!voice||!validSpeed(speed))throw new Error("Choose a supported voice and speaking pace (0.85–1.15).");
  const normalizedSpeed=Math.round(speed*100)/100;
  const final=path.join(cacheDir,`v2-${catalogVersion}-${language}-${voice.id}-${Math.round(normalizedSpeed*100)}.wav`);
  return runPreview(["--voice",voice.id,"--language",language,"--speed",String(normalizedSpeed)],final);
}
export async function generateCastPreview(value:unknown,language:unknown="en"):Promise<Uint8Array>{
  if(language!=="en"&&language!=="hi")throw new Error("Choose English or Hindi audition.");
  if(!Array.isArray(value)||value.length<2||value.length>9)throw new Error("Choose a cast of two to nine speakers.");
  const cast=value.map((s:unknown)=>{
    if(!s||typeof s!=="object")throw new Error("Invalid cast.");
    const v=s as Record<string,unknown>;
    const voice=voiceById(v.voiceId);
    if(!voice||!validSpeed(v.speed))throw new Error("Select a valid voice and pace for every speaker.");
    return {voiceId:voice.id,speed:Math.round(v.speed*100)/100,model:voice.model};
  });
  if(new Set(cast.map(v=>v.model)).size!==cast.length)throw new Error("Cast preview requires unique actual model voices.");
  if(!neuralAssetsAvailable())throw new Error("Install the local Kokoro model first using video/setup-kokoro.ps1.");
  mkdirSync(cacheDir,{recursive:true});
  const digest=createHash("sha256").update(JSON.stringify(cast)).digest("hex");
  const final=path.join(cacheDir,`cast-v2-${catalogVersion}-${language}-${digest}.wav`);
  const manifest=path.join(cacheDir,randomUUID()+".json");
  writeFileSync(manifest,JSON.stringify(cast),"utf8");
  try{return await runPreview(["--cast",manifest,"--language",language],final);}
  finally{unlinkSync(manifest);}
}
