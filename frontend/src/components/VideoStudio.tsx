"use client";
import { useState } from "react";
import { VideoRenderPanel } from "./VideoRenderPanel";
import { type ManualCouncil, wordCount } from "@/lib/manual";
import { createVideoScript, estimatedVideoSeconds, importVideoScenes, maxNarration, maxVideoScenes, validateVideoScript, videoPrivacyWarnings, videoScriptPrompt, type VideoScene, type VideoScript } from "@/lib/video";

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], {type:"application/json"}));
  const a = document.createElement("a"); a.href=url; a.download=name; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function storageKey(c: ManualCouncil) { return "synexa-video-script-v1:" + c.id; }
function load(c: ManualCouncil): {script: VideoScript; error: string} {
  const base = createVideoScript(c);
  try {
    const saved = localStorage.getItem(storageKey(c));
    if (!saved) return {script:base,error:""};
    const script = validateVideoScript(JSON.parse(saved));
    if (script.councilReference !== c.reference || script.speakers.map(s=>s.id+":"+s.label).join("|") !== base.speakers.map(s=>s.id+":"+s.label).join("|")) throw new Error("Saved script belongs to a different council.");
    return {script,error:""};
  } catch { return {script:base,error:"Saved video draft could not be loaded. The council is unchanged; save explicitly to replace the separate video draft."}; }
}
export function VideoStudio({c,onBack}:{c:ManualCouncil;onBack:()=>void}) {
  const [loaded] = useState(()=>load(c));
  const [script,setScript] = useState(loaded.script);
  const [error,setError] = useState(loaded.error);
  const [notice,setNotice] = useState("");
  const [selected,setSelected] = useState(script.scenes[0].id);
  const [importText,setImportText] = useState("");
  const [reviewed,setReviewed] = useState(false);
  const [dirty,setDirty] = useState(false);
  const scene = script.scenes.find(s=>s.id===selected) ?? script.scenes[0];
  const speaker=script.speakers.find(s=>s.id===scene.speakerId)!;
  const seconds=estimatedVideoSeconds(script);
  const warnings=videoPrivacyWarnings(c,script);
  function change(next:VideoScript) {setScript(next);setReviewed(false);setDirty(true);setError("");setNotice("");}
  function editScene(fields:Partial<VideoScene>) {change({...script,scenes:script.scenes.map(s=>s.id===scene.id?{...s,...fields}:s)});}
  function move(delta:number) {
    const i=script.scenes.findIndex(s=>s.id===scene.id);const next=[...script.scenes];
    if(i+delta<0 || i+delta>=next.length)return;
    [next[i],next[i+delta]]=[next[i+delta],next[i]];change({...script,scenes:next});
  }
  function save() {
    try {const valid=validateVideoScript(script);localStorage.setItem(storageKey(c),JSON.stringify(valid));setDirty(false);setError("");setNotice("Video draft saved separately from the completed council.");}
    catch(e){setError(e instanceof Error?e.message:"Video draft could not be saved.");}
  }
  function importScenes() {
    try {const next=importVideoScenes(importText,script,c.rounds);change(next);setSelected(next.scenes[0].id);setImportText("");setNotice("Video script imported. Review every scene before exporting.");}
    catch(e){setError(e instanceof Error?e.message:"Script import failed.");}
  }
  function exportScript() {
    try {if(!reviewed)throw new Error("Review the script and confirm it is ready.");const valid=validateVideoScript(script);download(c.reference+"-video-script.json",JSON.stringify(valid,null,2));setError("");setNotice("Script downloaded. Generate the video here or use the local command-line renderer.");}
    catch(e){setError(e instanceof Error?e.message:"Video export failed.");}
  }
  return <div className="video-studio manual-stack">
    <div className="manual-actions">
      <button className="button secondary" onClick={()=>{if(!dirty||window.confirm("Leave without saving the video draft?"))onBack();}}>← Council review</button>
      <button className="button secondary" onClick={save}>Save video draft</button>
      <button className="button" disabled={!reviewed} onClick={exportScript}>Export video script</button>
    </div>
    <div className="panel manual-stack">
      <div className="eyebrow">{c.reference} · VIDEO STUDIO</div>
      <h2>{c.title}</h2>
      <p>Prepare an edited, AI-narrated recap of the completed council. The original discussion stays locked.</p>
      <div className="manual-columns">
        <label className="manual-field"><span>Video title</span><input maxLength={200} value={script.title} onChange={e=>change({...script,title:e.target.value})}/></label>
        <label className="manual-field"><span>Aspect ratio</span><select value={script.layout} onChange={e=>change({...script,layout:e.target.value as VideoScript["layout"]})}><option value="landscape">16:9 · YouTube / web</option><option value="portrait">9:16 · Reels / Shorts</option></select></label>
      </div>
      <div className="manual-summary"><span>{script.scenes.length} scenes</span><span>{script.speakers.length} voices</span><span>Estimated {Math.floor(seconds/60)}m {seconds%60}s</span><span>{dirty?"Unsaved video draft":"No unsaved edits"}</span></div>
      <details>
        <summary>Generate a more engaging script using an external AI</summary>
        <p>Copy the recap prompt to a separate chat, then paste the returned JSON here. Only authoritative discussion text and public aliases are included; review the resulting claims before use.</p>
        <button className="button secondary" onClick={async()=>{try{await navigator.clipboard.writeText(videoScriptPrompt(c));setNotice("Recap prompt copied.");setError("");}catch{setError("Clipboard unavailable.");}}}>Copy video-script prompt</button>
        <label className="manual-field"><span>Paste generated scenes JSON</span><textarea value={importText} onChange={e=>setImportText(e.target.value)} placeholder={'{"scenes":[...]}'} /></label>
        <button className="button secondary" disabled={!importText.trim()} onClick={importScenes}>Import scenes</button>
      </details>
      <details>
        <summary>Speaker voice assignment</summary>
        <p>Each speaker has a stable voice slot. The local renderer maps these to available Windows voices; prerecorded speech can be supplied instead.</p>
        {script.speakers.map(s=><label className="manual-field" key={s.id}><span>{s.label}</span><select value={s.voice} onChange={e=>change({...script,speakers:script.speakers.map(v=>v.id===s.id?{...v,voice:Number(e.target.value)}:v)})}>{Array.from({length:9},(_,i)=><option key={i} value={i}>Voice {i+1}</option>)}</select></label>)}
      </details>
    </div>
    <div className="video-workspace">
      <aside className="panel manual-nav">
        <h2>Scenes</h2>
        {script.scenes.map((s,i)=><button key={s.id} className={s.id===scene.id?"selected-nav":""} onClick={()=>setSelected(s.id)}><strong>{i+1}. {script.speakers.find(v=>v.id===s.speakerId)?.label}</strong><small>{s.headline} · {wordCount(s.narration)} words</small></button>)}
        <button className="button secondary" disabled={script.scenes.length>=maxVideoScenes} onClick={()=>{const id="scene-"+crypto.randomUUID();change({...script,scenes:[...script.scenes,{id,speakerId:"moderator",round:null,headline:"New scene",narration:""}]});setSelected(id);}}>+ Add scene</button>
      </aside>
      <div className="panel manual-stack">
        <div className={"video-preview "+script.layout}>
          <div className="video-preview-brand">SYNEXA <span>· AI COUNCIL</span></div>
          <div className="video-preview-content"><div className="video-preview-round">{scene.round? "ROUND "+scene.round:"MODERATOR"}</div><h2>{scene.headline}</h2><div className="video-preview-avatar">{speaker.label.slice(0,2).toUpperCase()}</div><strong>{speaker.label}</strong><p>{scene.narration.slice(0,160)}{scene.narration.length>160?"…":""}</p></div>
          <small>AI-NARRATED EDITED RECAP</small>
        </div>
        <div className="manual-actions">
          <button className="button secondary" disabled={script.scenes[0].id===scene.id} onClick={()=>move(-1)}>Move up</button>
          <button className="button secondary" disabled={script.scenes.at(-1)?.id===scene.id} onClick={()=>move(1)}>Move down</button>
          <button className="button secondary" disabled={script.scenes.length===1} onClick={()=>{if(window.confirm("Remove this video scene?")){const next=script.scenes.filter(s=>s.id!==scene.id);change({...script,scenes:next});setSelected(next[0].id);}}}>Remove scene</button>
        </div>
        <label className="manual-field"><span>Speaker</span><select value={scene.speakerId} onChange={e=>editScene({speakerId:e.target.value,round:e.target.value==="moderator"?scene.round:scene.round??1})}>{script.speakers.map(s=><option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
        <label className="manual-field"><span>Round</span><select value={scene.round??0} onChange={e=>editScene({round:Number(e.target.value)||null})}>{scene.speakerId==="moderator"&&<option value={0}>Opening / assessment / closing</option>}{Array.from({length:c.rounds},(_,i)=><option key={i+1} value={i+1}>Round {i+1}</option>)}</select></label>
        <label className="manual-field"><span>On-screen headline</span><input maxLength={180} value={scene.headline} onChange={e=>editScene({headline:e.target.value})}/></label>
        <label className="manual-field"><span>Narration</span><textarea maxLength={maxNarration} value={scene.narration} onChange={e=>editScene({narration:e.target.value})}/></label>
        <p>{wordCount(scene.narration)} words · Audio file: {scene.id}.mp3 (or .wav)</p>
      </div>
    </div>
    <div className="panel manual-stack">
      <h2>Review and generate</h2>
      {warnings.map(w=><p className="warning" key={w}>{w}</p>)}
      <p>Confirm that the recap reflects the recorded council positions, protects private information and makes clear that narration is AI-generated. Video exports do not publish or change the council.</p>
      <label><input type="checkbox" checked={reviewed} onChange={e=>setReviewed(e.target.checked)}/> I have reviewed the narration and approve this script for video production.</label>
      <VideoRenderPanel script={script} councilId={c.id} reviewed={reviewed}/>
      <button className="button secondary" disabled={!reviewed} onClick={exportScript}>Export video script (JSON)</button>
    </div>
    {error&&<p className="warning" role="alert">{error}</p>}{notice&&<p className="manual-notice" role="status">{notice}</p>}
  </div>;
}
