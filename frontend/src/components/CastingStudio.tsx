"use client";
import Image from "next/image";
import { useEffect,useRef,useState } from "react";
import type {AvatarLook,VideoScript,VideoSpeaker} from "@/lib/video";
import {cinematicAvatars,cinematicCastValid,cinematicShotUrl,selectCinematic,starterCinematic,swapCinematicAvatar} from "@/lib/cinematic";
import {avatars,voices,studios,avatarUrl,voiceById,castWarnings,councilCast,voiceGroups,previewLanguage,isHindi} from "@/lib/production";

const castKey="synexa-production-cast-v1";
type SavedCast={name:string;studioId:string;avatarLook?:AvatarLook;speakers:Array<Pick<VideoSpeaker,"avatarId"|"voiceId"|"speed">>};
export function CastingStudio({script,onChange}:{script:VideoScript;onChange:(script:VideoScript)=>void}) {
  const [languageFilter,setLanguageFilter]=useState("all");
  const [genderFilter,setGenderFilter]=useState("all");
  const [auditionLanguage,setAuditionLanguage]=useState(previewLanguage(script.language));
  const [playing,setPlaying]=useState("");
  const [audioUrl,setAudioUrl]=useState("");
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [presets,setPresets]=useState<SavedCast[]>([]);
  const [presetName,setPresetName]=useState("");
  const [selectedPreset,setSelectedPreset]=useState("");
  const abort=useRef<AbortController|null>(null);
  useEffect(()=>{
    try {const parsed=JSON.parse(localStorage.getItem(castKey)||"[]");if(Array.isArray(parsed))setPresets(parsed.filter(p=>typeof p.name==="string"&&Array.isArray(p.speakers)));}catch{/* local storage optional */}
    return ()=>abort.current?.abort();
  },[]);
  useEffect(()=>()=>{if(audioUrl)URL.revokeObjectURL(audioUrl);},[audioUrl]);
  const warnings=castWarnings(script.speakers);
  const cinematic=script.studioId==="cinematic";
  const eligible=script.presentation!=="recap"&&cinematicAvatars(script.speakers.length).length>0;
  if(cinematic&&!cinematicCastValid(script.speakers))warnings.push("Select the cinematic studio again to restore its photographed cast.");
  function edit(id:string,changes:Partial<VideoSpeaker>){
    onChange({...script,speakers:script.speakers.map(s=>s.id===id?{...s,...changes}:s)});
  }
  async function audition(s?:VideoSpeaker){
    if(playing)return;
    const controller=new AbortController();abort.current=controller;
    setPlaying(s?.label??"cast");setError("");setAudioUrl("");
    try{
      const response=await fetch("/api/video/render",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify(s?{action:"voice-preview",voiceId:s.voiceId,speed:s.speed,language:auditionLanguage}:{action:"cast-preview",language:auditionLanguage,cast:script.speakers.map(({voiceId,speed})=>({voiceId,speed}))}),signal:controller.signal});
      if(!response.ok){const data=await response.json();throw new Error(data.error||"Unable to preview voice.");}
      if(!controller.signal.aborted)setAudioUrl(URL.createObjectURL(await response.blob()));
    }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:"Cannot preview voice.");}
    finally{if(!controller.signal.aborted)setPlaying("");}
  }
  function storePreset(){
    if(warnings.length||!presetName.trim())return;
    const name=presetName.trim().slice(0,60);
    const preset:SavedCast={name,studioId:script.studioId||"arena",avatarLook:script.avatarLook,speakers:script.speakers.map(({avatarId,voiceId,speed})=>({avatarId,voiceId,speed}))};
    const next=[...presets.filter(p=>p.name!==name),preset].slice(-20);
    try{localStorage.setItem(castKey,JSON.stringify(next));setPresets(next);setSelectedPreset(name);setNotice("Cast preset saved for reuse.");setError("");}
    catch{setError("Could not save the cast preset.");}
  }
  function applyPreset(){
    const preset=presets.find(p=>p.name===selectedPreset);
    if(!preset)return;
    if(preset.speakers.length!==script.speakers.length||castWarnings(preset.speakers).length||!studios.some(s=>s.id===preset.studioId)){
      setError("This preset requires the same number of speakers and valid production assets.");return;
    }
    const next={...script,studioId:preset.studioId,avatarLook:preset.avatarLook??script.avatarLook,speakers:script.speakers.map((s,i)=>({...s,...preset.speakers[i]}))};
    if(next.studioId==="cinematic"&&(!eligible||!cinematicCastValid(next.speakers)||next.avatarLook!=="human")){setError("This cinematic preset requires its matching photographed cast and debate format.");return;}
    onChange(next);setNotice("Cast preset applied.");setError("");
  }
  return <div className="manual-stack">
    <label className="manual-field"><span>Virtual studio</span><select value={script.studioId||"arena"} onChange={e=>onChange(e.target.value==="cinematic"?selectCinematic(script):{...script,studioId:e.target.value})}>
      {studios.filter(s=>s.id!=="cinematic"||eligible).map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
    </select></label>
    {cinematic&&<p className="manual-help">The cinematic studio uses a fixed physical cast for each table size. Swap guest identities below or choose another studio for all 12 avatars. Voices remain independently selectable; audition before approval.</p>}
    {script.presentation!=="recap"&&!cinematic&&<label className="manual-field"><span>Cast appearance</span><select value={script.avatarLook??"human"} onChange={e=>onChange({...script,avatarLook:e.target.value as AvatarLook})}><option value="human">Human panel (fictional AI avatars)</option><option value="android">Original android panel</option></select></label>}
    <div className="manual-columns">
      <label className="manual-field"><span>Voice language · {voices.length} profiles</span><select value={languageFilter} onChange={e=>setLanguageFilter(e.target.value)}><option value="all">All voice languages</option>{voiceGroups.map(v=><option key={v}>{v}</option>)}</select></label>
      <label className="manual-field"><span>Voice gender</span><select value={genderFilter} onChange={e=>setGenderFilter(e.target.value)}><option value="all">All</option><option>Female</option><option>Male</option></select></label>
      <label className="manual-field"><span>Audition language</span><select value={auditionLanguage} onChange={e=>setAuditionLanguage(e.target.value)}><option value="en">English</option><option value="hi">Hindi</option></select></label>
    </div>
    <p className="manual-help">Voice language describes training, not nationality or a guaranteed accent. English and Hindi narration use the council language. Cross-language voices are experimental; audition before approving.</p>
    {isHindi(script.language)&&script.speakers.length>4&&<p className="warning">Only four native Hindi voices are installed. A larger cast requires experimental cross-language voices; audition carefully.</p>}
    <div className="casting-grid">
      {script.speakers.map(s=><div key={s.id} className="cast-card manual-stack">
        <div className="cast-portrait"><Image src={cinematic?cinematicShotUrl(script,s.avatarId??"wide"):avatarUrl(s.avatarId,script.presentation==="recap"?"android":script.avatarLook??"human")} alt={s.label+" avatar"} width={480} height={cinematic?270:480}/><strong>{s.label}</strong></div>
        <label className="manual-field"><span>Avatar</span><select disabled={cinematic&&s.id==="moderator"} value={s.avatarId} onChange={e=>cinematic?onChange(swapCinematicAvatar(script,s.id,e.target.value)):edit(s.id,{avatarId:e.target.value})}>{avatars.filter(a=>!cinematic||(s.id==="moderator"?a.id==="adrian":a.id!=="adrian"&&cinematicAvatars(script.speakers.length).includes(a.id))).map(a=><option key={a.id} value={a.id}>{a.name} · {a.style}</option>)}</select></label>
        <label className="manual-field"><span>Neural voice</span><select value={s.voiceId} onChange={e=>edit(s.id,{voiceId:e.target.value,speed:voiceById(e.target.value)?.speed||1})}>{voiceGroups.map(group=>{const options=voices.filter(v=>v.nativeLanguage===group&&(v.id===s.voiceId||((languageFilter==="all"||languageFilter===group)&&(genderFilter==="all"||genderFilter===v.gender))));return options.length?<optgroup key={group} label={group}>{options.map(v=><option key={v.id} value={v.id}>{v.name} · {v.model}</option>)}</optgroup>:null;})}</select></label>
        <label className="manual-field"><span>Speaking pace: {(s.speed??1).toFixed(2)}×</span><input type="range" min=".85" max="1.15" step=".01" value={s.speed??1} onChange={e=>edit(s.id,{speed:Number(e.target.value)})}/></label>
        <button className="button secondary" disabled={!!playing} onClick={()=>void audition(s)}>{playing===s.label?"Preparing voice…":"Preview voice"}</button>
      </div>)}
    </div>
    <button className="button secondary" disabled={!!playing||!!warnings.length} onClick={()=>void audition()}>{playing==="cast"?"Preparing cast audition…":"Audition entire cast (sample conversation)"}</button>
    <p className="manual-help">The cast audition uses a short scripted practice discussion, not an actual council transcript.</p>
    {audioUrl&&<audio autoPlay controls src={audioUrl} className="voice-player"/>}
    {warnings.map(w=><p className="warning" role="alert" key={w}>{w}</p>)}
    <div className="manual-columns">
      <label className="manual-field"><span>Saved cast preset</span><select value={selectedPreset} onChange={e=>setSelectedPreset(e.target.value)}><option value="">Choose preset</option>{presets.map(p=><option value={p.name} key={p.name}>{p.name}</option>)}</select></label>
      <button className="button secondary" disabled={!selectedPreset} onClick={applyPreset}>Apply cast</button>
      <label className="manual-field"><span>New preset name</span><input value={presetName} maxLength={60} onChange={e=>setPresetName(e.target.value)} placeholder="My default cast"/></label>
      <button className="button secondary" disabled={!presetName.trim()||!!warnings.length} onClick={storePreset}>Save cast preset</button>
      <button className="button secondary" onClick={()=>{const next={...script,studioId:"arena",speakers:script.speakers.map((s,i)=>({...s,...councilCast(i,script.language)}))};onChange(cinematic?starterCinematic(next):next);}}>Restore starter cast</button>
    </div>
    {error&&<p role="alert" className="warning">{error}</p>}{notice&&<p role="status" className="manual-notice">{notice}</p>}
  </div>;
}
