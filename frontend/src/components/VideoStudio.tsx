"use client";
import { PromoVisualEditor } from "./PromoVisualEditor";
import { EvidenceChartEditor } from "./EvidenceChartEditor";
import { chartProblem } from "@/lib/evidence-chart";
import { narrationProblem } from "@/lib/spoken-dialogue";
import { useEffect,useState } from "react";
import { AdminTabs } from "./AdminTabs";
import Image from "next/image";
import { CinematicPreview } from "./CinematicPreview";
import { cinematicAvatars, cinematicCastValid, cinematicShotUrl, selectCinematic } from "@/lib/cinematic";
import { RoundtablePreview } from "./RoundtablePreview";
import { CastingStudio } from "./CastingStudio";
import { avatarUrl, castWarnings, studioById } from "@/lib/production";
import { VideoRenderPanel } from "./VideoRenderPanel";
import { type ManualCouncil, wordCount } from "@/lib/manual";
import { createVideoScript, estimatedVideoSeconds, importVideoScenes, maxNarration, maxVideoScenes, polishVideoNarration, repairFlaggedNarration, validateVideoScript, videoPrivacyWarnings, videoScriptPrompt, deliveryOptions, type SceneDelivery, type VideoScene, type VideoScript, type VideoPresentation } from "@/lib/video";

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], {type:"application/json"}));
  const a = document.createElement("a"); a.href=url; a.download=name; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000);
}
type VideoProduct="full"|"condensed"|"reel";
function storageKey(c: ManualCouncil, product:VideoProduct="full") { return "synexa-video-script-v1:" + c.id + (product==="full"?"":":"+product); }
function load(c: ManualCouncil, product:VideoProduct="full"): {script: VideoScript; error: string; saved?:boolean} {
  const base = createVideoScript(c,product==="full"?"debate":product);
  try {
    const saved = localStorage.getItem(storageKey(c,product));
    if (!saved) return {script:base,error:""};
    const script = validateVideoScript(JSON.parse(saved));
    if (product==="full"?script.presentation==="reel"||script.presentation==="condensed":script.presentation!==product)throw new Error("Saved draft is the wrong video format.");
    if (script.councilReference !== c.reference || script.speakers.map(s=>s.id+":"+s.label).join("|") !== base.speakers.map(s=>s.id+":"+s.label).join("|")) throw new Error("Saved script belongs to a different council.");
    return {script,error:"",saved:true};
  } catch { return {script:base,error:"Saved video draft could not be loaded. The council is unchanged; save explicitly to replace the separate video draft."}; }
}
export function VideoStudio({c,onBack,onDirtyChange}:{c:ManualCouncil;onBack:()=>void;onDirtyChange?:(dirty:boolean)=>void}) {
  const [section,setSection]=useState<"script"|"cast"|"scenes"|"render">("script");
  const [product,setProduct]=useState<VideoProduct>("full");
  const [loaded] = useState(()=>load(c));
  const [script,setScript] = useState(loaded.script);
  const [error,setError] = useState(loaded.error);
  const [notice,setNotice] = useState("");
  const [selected,setSelected] = useState(script.scenes[0].id);
  const [importText,setImportText] = useState("");
  const [reviewed,setReviewed] = useState(false);
  const [dirty,setDirty] = useState(false);
  useEffect(()=>{onDirtyChange?.(dirty);},[dirty,onDirtyChange]);
  const scene = script.scenes.find(s=>s.id===selected) ?? script.scenes[0];
  const speaker=script.speakers.find(s=>s.id===scene.speakerId)!;
  const cinematicPromo=script.reelStyle==="cinematic-promo";
  const hostTrailer=script.reelStyle==="host-trailer"||cinematicPromo;
  const seconds=estimatedVideoSeconds(script);
  const warnings=videoPrivacyWarnings(c,script);
  const castingErrors=castWarnings(script.speakers);
  const dialogueErrors=script.scenes.flatMap((s,i)=>{const issue=narrationProblem(s.narration)||(s.chart?(script.studioId!=="cinematic"&&!cinematicPromo?"Evidence chart requires cinematic roundtable.":chartProblem(s.chart)):undefined);return issue?[`Scene ${i+1}: ${issue}`]:[];});
  if(script.studioId==="cinematic"&&!cinematicCastValid(script.speakers))castingErrors.push("The photographed cast is incomplete. Select Cinematic roundtable again to restore it.");
  function change(next:VideoScript) {setScript(next);setReviewed(false);setDirty(true);setError("");setNotice("");}
  function switchProduct(next:VideoProduct){
    if(next===product)return;
    if(dirty&&!window.confirm("Switch video format without saving this draft?"))return;
    const draft=load(c,next);
    const inheritCinematic=next==="reel"&&draft.script.studioId==="cinematic";
    const inherited={...draft.script,speakers:script.speakers,studioId:inheritCinematic?"cinematic":script.studioId==="cinematic"&&draft.script.presentation==="recap"?"arena":script.studioId,avatarLook:script.avatarLook};
    setSection("script");setProduct(next);setScript(draft.saved?draft.script:inherited.studioId==="cinematic"?selectCinematic(inherited):inherited);setSelected(draft.script.scenes[0].id);setReviewed(false);setDirty(false);setImportText("");setError(draft.error);setNotice("");
  }
  function regenerate(presentation:VideoPresentation){
    if(!window.confirm("Replace the current video script with a new draft from the locked council? Save the current draft first if needed."))return;
    try{
      const next=createVideoScript(c,presentation);
      const studioId=presentation==="reel"&&next.studioId==="cinematic"?"cinematic":presentation==="recap"&&script.studioId==="cinematic"?"arena":script.studioId;
      const updated={...next,...(presentation==="reel"&&script.promo?{promo:script.promo}:{}),speakers:script.speakers,studioId,avatarLook:script.avatarLook,layout:presentation==="reel"?"portrait" as const:presentation==="condensed"?"landscape" as const:script.layout};
      change(studioId==="cinematic"?selectCinematic(updated):updated);
      setSelected(next.scenes[0].id);setNotice(presentation==="reel"?"New moderator-led promotional trailer. Review the five voiceover beats before approval.":"New script created from submitted council responses. Review the excerpts and context before approval.");
    }catch(e){setError(e instanceof Error?e.message:"Could not create script.");}
  }
  function polishNarration(){
    const result=polishVideoNarration(script);
    if(!result.changed){setNotice("No recognized formatting problems were found. Review the individual dialogue turns.");return;}
    change(result.script);
    setNotice(`Polished ${result.changed} scene(s). Original council, cast and charts are unchanged. Review the dialogue before approval.`);
  }
  function repairNarration(){
    try{
      const result=repairFlaggedNarration(c,script);
      if(!result.repaired){setNotice("No matching flagged scenes could be repaired automatically. Review their original responses.");return;}
      change(result.script);
      setNotice(`Repaired ${result.repaired} flagged scene(s) using the locked council responses. Review the repaired dialogue before approval.`);
    }catch(e){setError(e instanceof Error?e.message:"Could not repair flagged narration.");}
  }
  function editScene(fields:Partial<VideoScene>) {change({...script,scenes:script.scenes.map(s=>s.id===scene.id?{...s,...fields}:s)});}
  function move(delta:number) {
    const i=script.scenes.findIndex(s=>s.id===scene.id);const next=[...script.scenes];
    if(i+delta<0 || i+delta>=next.length)return;
    [next[i],next[i+delta]]=[next[i+delta],next[i]];change({...script,scenes:next});
  }
  function save() {
    try {const valid=validateVideoScript(script);localStorage.setItem(storageKey(c,product),JSON.stringify(valid));setDirty(false);setError("");setNotice("Video draft saved separately from the completed council.");}
    catch(e){setError(e instanceof Error?e.message:"Video draft could not be saved.");}
  }
  function importScenes() {
    try {const next=importVideoScenes(importText,script,c.rounds);change(next);setSelected(next.scenes[0].id);setImportText("");setNotice("Video script imported. Review every scene before exporting.");}
    catch(e){setError(e instanceof Error?e.message:"Script import failed.");}
  }
  function exportScript() {
    try {if(!reviewed)throw new Error("Review the script and confirm it is ready.");const valid=validateVideoScript(script);download(c.reference+(product==="reel"?"-reel-script.json":product==="condensed"?"-youtube-script.json":"-video-script.json"),JSON.stringify(valid,null,2));setError("");setNotice("Script downloaded. Generate the video here or use the local command-line renderer.");}
    catch(e){setError(e instanceof Error?e.message:"Video export failed.");}
  }
  return <div className="video-studio manual-stack">
    <div className="manual-actions">
      <button className="button secondary" onClick={onBack}>← Council review</button>
      <button className="button secondary" onClick={save}>Save video draft</button>
      <button className="button" disabled={!reviewed} onClick={exportScript}>Export video script</button>
    </div>
    <div className="panel manual-stack">
      <div className="eyebrow">{c.reference} · VIDEO STUDIO</div>
      <h2>{c.title}</h2>
      <p>Create a full debate, condensed YouTube edition or promotional reel directly from the completed council. The original discussion stays locked.</p>
      <div className="manual-actions production-tabs">
        <button className={"button "+(product==="full"?"":"secondary")} onClick={()=>switchProduct("full")}>Full debate</button>
        <button className={"button "+(product==="condensed"?"":"secondary")} onClick={()=>switchProduct("condensed")}>Condensed YouTube debate</button>
        <button className={"button "+(product==="reel"?"":"secondary")} onClick={()=>switchProduct("reel")}>30-second social reel</button>
      </div>
      <AdminTabs group="video" label="Video production sections" value={section} onChange={setSection} tabs={[{id:"script",label:"Script & format"},{id:"cast",label:"Casting & voices"},{id:"scenes",label:"Scenes & preview"},{id:"render",label:"Review & render"}]}/>
      <div className="manual-stack" hidden={section!=="script"}>
      <div className="manual-actions">
        <button className="button" onClick={()=>regenerate(product==="full"?"debate":product)}>{product==="reel"?"Generate cinematic promotional teaser":product==="condensed"?"Generate condensed script":"Generate conversational script"}</button>
        <button className="button secondary" onClick={polishNarration}>Polish narration formatting</button>
        {product==="full"&&<button className="button secondary" onClick={()=>regenerate("recap")}>Generate recap instead</button>}
      </div>
      {product==="reel"&&!cinematicPromo&&<p className="warning">This is a saved legacy reel. Generate a cinematic promotional teaser to upgrade it.</p>}
      {script.presentation==="recap"&&<p className="warning">This is an existing recap draft. Generate a conversational script to replace third-person reporting; changing the cast does not rewrite narration.</p>}
      {script.presentation!=="recap"&&script.studioId!=="cinematic"&&cinematicAvatars(script.speakers.length).length>0&&<div className="manual-actions"><button className="button" onClick={()=>change(selectCinematic(script))}>Use cinematic roundtable</button><span className="manual-help">Uses the matching roundtable cast; preserves your dialogue and selected voices.</span></div>}
      <p className="manual-help">{product==="reel"?"A separate promotional trailer: the moderator asks the question, introduces the AI panel, builds curiosity and invites viewers to visit Synexa. No participant speeches or verdict. The finished video is 30 seconds.":product==="condensed"?"Shortened source-based discussion with all participants, moderator assessment and a call to view the full debate. Target 3–5 minutes when source length permits.":"The debate opens with a 6.5-second original music and tagline sequence. The council shares a fixed roundtable set with automatic wide and multi-person camera cuts. Spoken turns are drawn from the original responses; review excerpts and refine the dialogue before rendering."}</p>
      <div className="manual-columns">
        <label className="manual-field"><span>Video title</span><input maxLength={200} value={script.title} onChange={e=>change({...script,title:e.target.value})}/></label>
        <label className="manual-field"><span>Aspect ratio</span><select disabled={product!=="full"} value={script.layout} onChange={e=>change({...script,layout:e.target.value as VideoScript["layout"]})}><option value="landscape">16:9 · YouTube / web</option><option value="portrait">9:16 · Reels / Shorts</option></select></label>
      </div>
      <div className="manual-summary"><span>{script.scenes.length} scenes</span><span>{hostTrailer?1:script.speakers.length} voices</span><span>{product==="reel"?"Target 30 seconds":`Estimated ${Math.floor(seconds/60)}m ${seconds%60}s`}</span><span>{dirty?"Unsaved video draft":"No unsaved edits"}</span></div>
      {product==="reel"&&<p className="manual-help">Narration: {script.scenes.reduce((sum,s)=>sum+wordCount(s.narration),0)} words. Aim for 32–38 words to leave time for pauses and branding. Kokoro can automatically fit a small timing overrun; longer scripts still need editing.</p>}
      {cinematicPromo&&script.promo&&<PromoVisualEditor value={script.promo} onChange={promo=>change({...script,promo})}/>}
      <details>
        <summary>Optional: rewrite with an external AI</summary>
        <p>Copy the recap prompt to a separate chat, then paste the returned JSON here. Only authoritative discussion text and public aliases are included; review the resulting claims before use.</p>
        <button className="button secondary" onClick={async()=>{try{await navigator.clipboard.writeText(videoScriptPrompt(c,script.presentation));setNotice("Recap prompt copied.");setError("");}catch{setError("Clipboard unavailable.");}}}>Copy video-script prompt</button>
        <label className="manual-field"><span>Paste generated scenes JSON</span><textarea value={importText} onChange={e=>setImportText(e.target.value)} placeholder={'{"scenes":[...]}'} /></label>
        <button className="button secondary" disabled={!importText.trim()||(product==="reel"&&!cinematicPromo)} onClick={importScenes}>Import scenes</button>
      </details>
      </div>
      <div className="manual-stack" hidden={section!=="cast"}>
        <h3>Casting Studio</h3>
        <CastingStudio key={product} script={script} onChange={change}/>
      </div>
    </div>
    <div className="video-workspace" hidden={section!=="scenes"}>
      <aside className="panel manual-nav">
        <h2>Scenes</h2>
        {script.scenes.map((s,i)=><button key={s.id} className={s.id===scene.id?"selected-nav":""} onClick={()=>setSelected(s.id)}><strong>{i+1}. {script.speakers.find(v=>v.id===s.speakerId)?.label}</strong><small>{s.headline} · {wordCount(s.narration)} words</small></button>)}
        <button className="button secondary" disabled={hostTrailer||script.scenes.length>=maxVideoScenes} onClick={()=>{const id="scene-"+crypto.randomUUID();change({...script,scenes:[...script.scenes,{id,speakerId:"moderator",round:null,headline:"New scene",narration:""}]});setSelected(id);}}>+ Add scene</button>
      </aside>
      <div className="panel manual-stack">
        {hostTrailer?<div className="panel manual-stack"><div className="eyebrow">PROMOTIONAL TRAILER · BEAT {script.scenes.indexOf(scene)+1} OF {script.scenes.length}</div><h3>{scene.headline}</h3><p>{scene.narration}</p><div className="studio-preview-others">{(script.scenes.indexOf(scene)===(cinematicPromo?2:1)?script.speakers.filter(s=>s.id!=="moderator"):[speaker]).map(s=><div key={s.id}><Image src={script.studioId==="cinematic"?cinematicShotUrl(script,s.avatarId??"wide"):script.avatarLook==="human"&&s.avatarId?"/production/humans/"+s.avatarId+".png":avatarUrl(s.avatarId)} width={128} height={128} alt={s.label}/><small>{s.label}</small></div>)}</div><small>Storyboard preview · the renderer uses the photographed panel where available.</small></div>:script.presentation!=="recap"?(script.studioId==="cinematic"?<CinematicPreview script={script} scene={scene}/>:<RoundtablePreview script={script} scene={scene}/>):<div className={"video-preview studio-preview "+script.layout} style={{background:studioById(script.studioId)?.background}}>
          <div className="video-preview-brand">SYNEXA <span>· {product==="reel"?"SOCIAL REEL":"AI COUNCIL"}</span></div>
          <h3>{script.title}</h3>
          <div className="studio-preview-set">
            <div className="studio-preview-speaker"><Image src={avatarUrl(speaker.avatarId)} width={480} height={480} alt={speaker.label}/><strong>{speaker.label}</strong><small>{scene.round?"Round "+scene.round:"Host"} · Speaking</small></div>
            <div className="studio-preview-panel"><h3>{scene.headline}</h3><div className="studio-preview-others">{script.speakers.filter(s=>s.id!==speaker.id).map(s=><div key={s.id}><Image src={avatarUrl(s.avatarId)} width={128} height={128} alt={s.label}/><small>{s.label}</small></div>)}</div></div>
          </div>
          <p className="studio-preview-caption">{scene.narration.slice(0,160)}{scene.narration.length>160?"…":""}</p>
          <small>AI-NARRATED EDITED RECONSTRUCTION</small>
        </div>}
        <div className="manual-actions">
          <button className="button secondary" disabled={hostTrailer||script.scenes[0].id===scene.id} onClick={()=>move(-1)}>Move up</button>
          <button className="button secondary" disabled={hostTrailer||script.scenes.at(-1)?.id===scene.id} onClick={()=>move(1)}>Move down</button>
          <button className="button secondary" disabled={hostTrailer||script.scenes.length===1} onClick={()=>{if(window.confirm("Remove this video scene?")){const next=script.scenes.filter(s=>s.id!==scene.id);change({...script,scenes:next});setSelected(next[0].id);}}}>Remove scene</button>
        </div>
        <label className="manual-field"><span>Speaker</span><select disabled={hostTrailer} value={scene.speakerId} onChange={e=>editScene({speakerId:e.target.value,round:e.target.value==="moderator"?scene.round:scene.round??1})}>{script.speakers.map(s=><option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
        <label className="manual-field"><span>Round</span><select disabled={hostTrailer} value={scene.round??0} onChange={e=>editScene({round:Number(e.target.value)||null})}>{scene.speakerId==="moderator"&&<option value={0}>Opening / assessment / closing</option>}{Array.from({length:c.rounds},(_,i)=><option key={i+1} value={i+1}>Round {i+1}</option>)}</select></label>
        <label className="manual-field"><span>On-screen headline</span><input maxLength={180} value={scene.headline} onChange={e=>editScene({headline:e.target.value})}/></label>
        <label className="manual-field"><span>Voice delivery · Kokoro</span><select value={scene.delivery??"auto"} onChange={e=>editScene({delivery:e.target.value as SceneDelivery})}>{deliveryOptions.map(v=><option key={v} value={v}>{({auto:"Automatic conversational",measured:"Measured / analytical",challenging:"Challenging / rebuttal",reflective:"Reflective / concluding",energetic:"Energetic / hosting"})[v]}</option>)}</select></label>
        <small>Delivery adjusts phrasing, pace and pauses without changing the words or voice. It does not animate the face.</small>
        <label className="manual-field"><span>Narration</span><textarea maxLength={maxNarration} value={scene.narration} onChange={e=>editScene({narration:e.target.value})}/></label>
        {((!hostTrailer&&(script.studioId==="cinematic"||scene.chart))||(cinematicPromo&&script.scenes.indexOf(scene)===3))&&<EvidenceChartEditor chart={scene.chart} onChange={chart=>editScene({chart})}/>}
        <p>{wordCount(scene.narration)} words · Audio file: {scene.id}.mp3 (or .wav)</p>
      </div>
    </div>
    <div className="panel manual-stack" hidden={section!=="render"}>
      <h2>Review and generate</h2>
      {warnings.map(w=><p className="warning" key={w}>{w}</p>)}
      <p>Confirm that the edited dialogue reflects the recorded council positions, protects private information and makes clear that narration is AI-generated. Video exports do not publish or change the council.</p>
      <label><input type="checkbox" checked={reviewed} disabled={!!castingErrors.length||!!dialogueErrors.length} onChange={e=>setReviewed(e.target.checked)}/> I have reviewed the narration and approve this script for video production.</label>
      {product!=="reel"&&script.scenes.some(s=>s.narration.startsWith("[Review required:"))&&<button className="button secondary" onClick={repairNarration}>Repair flagged narration from council</button>}
      {dialogueErrors.map(w=><p key={w} className="warning">{w}</p>)}
      {castingErrors.map(w=><p key={w} className="warning">{w}</p>)}
      <VideoRenderPanel key={product} script={script} councilId={c.id+(product==="full"?"":":"+product)} reviewed={reviewed&&!castingErrors.length&&!dialogueErrors.length}/>
      <button className="button secondary" disabled={!reviewed} onClick={exportScript}>Export video script (JSON)</button>
    </div>
    {error&&<p className="warning" role="alert">{error}</p>}{notice&&<p className="manual-notice" role="status">{notice}</p>}
  </div>;
}
