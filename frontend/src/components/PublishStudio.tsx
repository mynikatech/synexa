"use client";
import {useEffect,useRef,useState,type ReactNode} from "react";
import type {ManualCouncil} from "@/lib/manual";
import {splitModeratorReport} from "@/lib/spoken-dialogue";
import {categories,type PublicCouncil,type Category,type Artwork} from "../../../customer/src/catalog-contract";
import {AdminTabs} from "./AdminTabs";
import {publicationFiles as files,publicationReview} from "@/lib/publish-review";
type Inbox={inbox:string;files:string[];configured:boolean};
import {initialPublicationDraft,loadPublicationDraft,savePublicationDraft,type PublicationDraft,type PublicationStage as Stage} from "@/lib/publication-draft";
const stages=[{id:"details",label:"Public details"},{id:"perspectives",label:"Perspectives"},{id:"assessment",label:"Assessment"},{id:"media",label:"Media"},{id:"review",label:"Review & publish"}] as const;
function category(c:string):Category{
 if(c==="Sports")return "Sport";
 if(c==="Education")return "Education";
 if(["Politics and Public Policy","History"].includes(c))return "World affairs";
 if(["Economics","Business","Finance"].includes(c))return "Economy";
 if(["Artificial Intelligence","Technology","Science","Environment","Future Predictions"].includes(c))return "Science & technology";
 return "Society";
}
function field(title:string,child:ReactNode){return <label className="manual-field"><span>{title}</span>{child}</label>;}
export function PublishStudio({c,onBack,onDirtyChange,onBusyChange}:{c:ManualCouncil;onBack:()=>void;onDirtyChange?:(dirty:boolean)=>void;onBusyChange?:(busy:boolean)=>void}){
 const slug=c.reference.toLowerCase(), selectedCategory=category(c.category), report=splitModeratorReport(c.moderator.submitted);
 const artwork:Artwork=selectedCategory==="Sport"?"sport":selectedCategory==="Education"?"education":selectedCategory==="Science & technology"?"technology":"council";
 const [loaded]=useState(()=>{
  const base:PublicCouncil=({slug,title:c.title,question:c.topic,category:selectedCategory,language:c.language,publishedAt:new Date().toISOString(),participantCount:c.participants.length,roundCount:c.rounds,summary:"",positions:c.participants.map(p=>({alias:p.alias,perspective:""})),assessment:report.spoken??"",caveats:"AI-generated perspectives are not independent verification. Review the underlying evidence and limitations.",artwork,featured:false,media:{}});
  try{return {...loadPublicationDraft(localStorage,c.id,base),error:""};}
  catch{return {state:initialPublicationDraft(base),savedAt:"",error:"Saved publication draft could not be loaded. Use Save draft to explicitly replace it; automatic saving is paused."};}
 });
 const [snapshot,setSnapshot]=useState(loaded.state);
 const current=useRef(loaded.state);
 const overwriteRequired=useRef(!!loaded.error);
 const {draft,stage,participant,selection,textOnly,youtube}=snapshot;
 const [savedAt,setSavedAt]=useState(loaded.savedAt);
 const [draftError,setDraftError]=useState(loaded.error);
 const [inbox,setInbox]=useState<Inbox>();
 const [approved,setApproved]=useState(false);
 const [dirty,setDirty]=useState(false);
 const [busy,setBusy]=useState(false);
 const [refreshing,setRefreshing]=useState(false);
 const [notice,setNotice]=useState("");
 const [error,setError]=useState("");
 const [published,setPublished]=useState<PublicCouncil|null>(null);
 const [known,setKnown]=useState(false);
 const [preview,setPreview]=useState(false);
 const review=publicationReview(draft,youtube,selection,inbox?.files??[],textOnly,known&&!!inbox?.configured&&!refreshing);
 useEffect(()=>{onDirtyChange?.(dirty);},[dirty,onDirtyChange]);
 useEffect(()=>{onBusyChange?.(busy);return()=>onBusyChange?.(false);},[busy,onBusyChange]);
 useEffect(()=>{
  if(!dirty)return;
  const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue="";};
  window.addEventListener("beforeunload",warn);return()=>window.removeEventListener("beforeunload",warn);
 },[dirty]);
 function persistDraft(state:PublicationDraft,explicit=false){
  if(overwriteRequired.current&&!explicit){setDirty(true);return false;}
  if(overwriteRequired.current&&!window.confirm("Replace the unreadable saved draft with the current draft?"))return false;
  try{setSavedAt(savePublicationDraft(localStorage,c.id,state));setDraftError("");setDirty(false);overwriteRequired.current=false;return true;}
  catch{setDraftError("Draft could not be saved to this browser. Keep this page open and retry Save draft before leaving.");setDirty(true);return false;}
 }
 function updateDraft(patch:Partial<PublicationDraft>,invalidate=true){
  const next={...current.current,...patch};current.current=next;setSnapshot(next);
  if(invalidate)setApproved(false);
  return persistDraft(next);
 }
 function change(p:Partial<PublicCouncil>){updateDraft({draft:{...current.current.draft,...p}});}
 function changeStage(next:Stage){if(stage!==next)updateDraft({stage:next});}
 function saveStage(){if(persistDraft(current.current,true))setNotice("Publishing draft saved locally. No content has been published.");}
 async function request(body:unknown){const r=await fetch("/api/publish",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});const v=await r.json();if(!r.ok)throw new Error(v.error||"Request failed.");return v;}
 async function refresh(){
  setError("");setKnown(false);setApproved(false);setRefreshing(true);
  try{const r=await fetch("/api/publish?slug="+encodeURIComponent(slug));const data=await r.json();if(!r.ok)throw new Error(data.error);setInbox(data);if(data.configured){const v=await request({action:"status",slug});setPublished(v.published??null);setKnown(true);}}
  catch(e){setError(e instanceof Error?e.message:"Could not load publishing status.");}finally{setRefreshing(false);}
 }
 useEffect(()=>{void refresh(); // eslint-disable-next-line react-hooks/exhaustive-deps
 },[slug]);
 function loadPublished(){if(!published)return;if((dirty||savedAt)&&!window.confirm("Replace the saved publishing draft with the current publication?"))return;setPreview(false);updateDraft({draft:{...draft,title:published.title,question:published.question,category:published.category,summary:published.summary,positions:draft.positions.map(p=>({alias:p.alias,perspective:published.positions.find(x=>x.alias===p.alias)?.perspective??""})),assessment:published.assessment,caveats:published.caveats,featured:published.featured},youtube:published.media.youtube??"",textOnly:false,selection:[],stage:"details",participant:0});}
 async function submit(action:"publish"|"unpublish"){
  if(busy||!known||refreshing)return;
  if(action==="publish"&&(stage!=="review"||!approved||!review.ready||!review.document||dirty||!!draftError))return;
  if(action==="unpublish"&&!window.confirm("Unpublish this council from the customer site?"))return;
  if(action==="publish"&&published&&!window.confirm("Create a new publication revision with the selected media and reviewed metadata?"))return;
  setBusy(true);setNotice("");setError("");
  try{
   if(action==="unpublish"){await request({action,slug,approved:true});setPublished(null);setNotice("Council unpublished.");}
   else{const v=await request({action,slug,approved:true,textOnly,assets:selection,council:review.document});setPublished(v.published);setNotice("Published successfully. Refresh the customer website.");}
   setApproved(false);
  }catch(e){setError(e instanceof Error?e.message:"Publication failed.");setKnown(false);setApproved(false);}finally{setBusy(false);}
 }
 const position=draft.positions[participant];
 const original=c.responses.find(r=>r.participantId===c.participants[participant]?.id&&r.round===c.rounds)?.submitted||"";
 const editPosition=(perspective:string)=>change({positions:draft.positions.map((item,i)=>i===participant?{...item,perspective}:item)});
 return <div className="manual-stack">
  <div className="panel manual-stack">
   <div className="manual-row"><div><div className="eyebrow">{c.reference} · LOCAL PUBLISHING</div><h2>{c.title}</h2><p>{known?(published?"Published":"Not published"):refreshing?"Checking publisher…":"Publisher unavailable"}{dirty?" · Unsaved publication draft":savedAt?" · Draft saved locally at "+new Date(savedAt).toLocaleString():" · Draft not yet saved"}</p></div><button className="button secondary" disabled={busy||refreshing} onClick={()=>void refresh()}>Refresh status and assets</button></div>
   {draftError&&<p className="warning" role="alert">{draftError}</p>}{error&&<p className="warning" role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
   {inbox&&!inbox.configured&&<p className="warning">Configure server/scripts/env/local/https/synexa.env using synexa_app_dev; then refresh.</p>}
   {published&&<div className="manual-actions"><a className="button secondary" href={"https://synexa.local/council/"+slug} target="_blank" rel="noreferrer">Open customer page ↗</a><button className="button secondary" onClick={loadPublished} disabled={busy}>Load published text</button><button className="button secondary" disabled={busy||!known} onClick={()=>void submit("unpublish")}>Unpublish</button></div>}
   <AdminTabs group="publish" label="Publishing sections" value={stage} onChange={changeStage} disabled={busy} tabs={stages.map(s=>({...s}))}/>
  </div>
  <fieldset disabled={busy} className="panel manual-stack">
   {stage==="details"&&<>
    <h3>Public details</h3>
    {field("Public title",<input value={draft.title} maxLength={180} onChange={e=>change({title:e.target.value})}/>)}
    {field("Public question",<textarea value={draft.question} maxLength={1000} rows={3} onChange={e=>change({question:e.target.value})}/>)}
    {field("Category",<select value={draft.category} onChange={e=>change({category:e.target.value as Category})}>{categories.map(x=><option key={x}>{x}</option>)}</select>)}
    {field("Summary",<textarea rows={5} maxLength={6000} value={draft.summary} onChange={e=>change({summary:e.target.value})}/>)}
    <label><input type="checkbox" checked={draft.featured} onChange={e=>change({featured:e.target.checked})}/> Feature on the homepage</label>
   </>}
   {stage==="perspectives"&&<>
    <h3>Participant perspectives</h3>
    <div className="admin-tabs">{draft.positions.map((p,i)=><button type="button" className={"admin-tab"+(i===participant?" current":"")} aria-pressed={i===participant} key={p.alias} onClick={()=>updateDraft({participant:i},false)}>{p.alias} · {p.perspective.trim()?"Ready":"Needed"}</button>)}</div>
    {position&&<>{field(position.alias,<textarea rows={7} value={position.perspective} maxLength={3000} onChange={e=>editPosition(e.target.value)}/>)}<details><summary>Original final response (private)</summary><p className="preserve">{original||"No final response recorded."}</p>{original&&original.length<=3000&&<button type="button" className="button secondary" onClick={()=>editPosition(original)}>Use response as editable draft</button>}</details></>}
   </>}
   {stage==="assessment"&&<>
    <h3>Moderator assessment and caveats</h3>
    {field("Moderator assessment",<textarea rows={6} maxLength={10000} value={draft.assessment} onChange={e=>change({assessment:e.target.value})}/>)}
    <details><summary>Original moderator report (private)</summary><p className="preserve">{report.report}</p></details>
    {field("Evidence limitations and caveats",<textarea rows={4} maxLength={4000} value={draft.caveats} onChange={e=>change({caveats:e.target.value})}/>)}
   </>}
   {stage==="media"&&<>
    <div className="manual-row"><h3>Approved local media</h3><button type="button" className="button secondary" disabled={refreshing||busy} onClick={()=>void refresh()}>Refresh assets</button></div>
    <p>Copy approved media into this inbox, then refresh. Only the full debate and thumbnail are visible to customers. Condensed and teaser videos are for administrator distribution.</p>
    {inbox&&<code style={{overflowWrap:"anywhere"}}>{inbox.inbox}</code>}
    <div className="admin-table-scroll"><table className="admin-table"><thead><tr><th>Include</th><th>Asset</th><th>Filename</th><th>Availability</th><th>Audience</th><th>Local preview</th></tr></thead><tbody>{files.map(([key,name,label])=><tr key={key}><td><input aria-label={"Include "+label} type="checkbox" disabled={!selection.includes(key)&&!inbox?.files.includes(name)} checked={selection.includes(key)} onChange={e=>updateDraft({selection:e.target.checked?[...current.current.selection,key]:current.current.selection.filter(k=>k!==key),textOnly:false})}/></td><td>{label}</td><td>{name}</td><td>{inbox?.files.includes(name)?"Available":"Not found"}</td><td>{key==="debate"||key==="cover"?"Customers":"Admin only"}</td><td>{inbox?.files.includes(name)&&<a href={"/api/publish/media?slug="+encodeURIComponent(slug)+"&asset="+encodeURIComponent(name)} target="_blank" rel="noreferrer">Open ↗</a>}</td></tr>)}</tbody></table></div>
    {field("YouTube link (admin distribution only)",<input value={youtube} onChange={e=>updateDraft({youtube:e.target.value,textOnly:false})} placeholder="https://youtu.be/..."/>)}
    {!selection.includes("debate")&&<label><input type="checkbox" checked={textOnly} onChange={e=>updateDraft({textOnly:e.target.checked})}/> Intentionally publish without a full debate (text-only customer council).</label>}
    <p className="manual-help">A new revision replaces the previous media selection. Choose every asset that should remain public.</p>
   </>}
   {stage==="review"&&<>
    <h3>Publication requirements</h3>
    <div className="admin-table-scroll"><table className="admin-table"><thead><tr><th>Requirement</th><th>Status</th><th>Action</th></tr></thead><tbody>{review.checks.map((check,i)=><tr key={i}><td>{check.label}</td><td><span className={check.ok?"admin-pass":"warning"}>{check.ok?"Ready":"Required"}</span></td><td>{check.id!=="review"&&<button type="button" className="admin-tab" onClick={()=>changeStage(check.id)}>{check.ok?"Review":"Complete"}</button>}</td></tr>)}</tbody></table></div>
    {review.validationError&&<p className="warning" role="status">{review.validationError}</p>}
    <button className="button secondary" onClick={()=>setPreview(v=>!v)}>{preview?"Hide":"Preview"} public content</button>
    {preview&&<div className="panel manual-stack"><h2>{draft.title}</h2><p>{draft.question}</p><p>{draft.category} · {draft.language} · {draft.participantCount} participants</p><p className="preserve">{draft.summary}</p>{draft.positions.map(p=><details key={p.alias}><summary>{p.alias}</summary><p className="preserve">{p.perspective}</p></details>)}<details><summary>Moderator assessment</summary><p className="preserve">{draft.assessment}</p></details><details><summary>Evidence and uncertainty</summary><p className="preserve">{draft.caveats}</p></details><p>Media: {selection.length?selection.map(k=>files.find(f=>f[0]===k)?.[2]).join(", "):"None"}{youtube.trim()?" · YouTube":""}</p></div>}
    <label><input type="checkbox" checked={approved} disabled={!review.ready||dirty||!!draftError||!savedAt} onChange={e=>setApproved(e.target.checked)}/> I confirm the reviewed public content, media, evidence limitations and privacy checks. Approve publication.</label>
    <button className="button" disabled={!approved||!review.ready||busy||dirty||!!draftError||!savedAt} onClick={()=>void submit("publish")}>{busy?"Publishing…":published?"Publish new revision":"Publish council"}</button>
   </>}
   <div className="admin-footer manual-actions"><button type="button" className="button secondary" onClick={stage==="details"?onBack:()=>changeStage(stages[stages.findIndex(s=>s.id===stage)-1].id)}>{stage==="details"?"← Council review":"← Previous"}</button><button type="button" className="button secondary" onClick={saveStage}>Save draft</button>{stage!=="review"&&<button type="button" className="button" onClick={()=>{if(persistDraft(current.current,true))changeStage(stages[stages.findIndex(s=>s.id===stage)+1].id);}}>Save &amp; next →</button>}</div>
  </fieldset>
 </div>;
}
