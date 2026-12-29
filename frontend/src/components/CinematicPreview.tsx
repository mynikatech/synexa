"use client";
import Image from "next/image";
import {useState} from "react";
import type {VideoScript,VideoScene} from "@/lib/video";
import {cinematicShotUrl} from "@/lib/cinematic";
export function CinematicPreview({script,scene}:{script:VideoScript;scene:VideoScene}){
 const [camera,setCamera]=useState<"active"|"wide"|"overhead">("active");
 const speaker=script.speakers.find(s=>s.id===scene.speakerId)!;
 const shot=camera==="active"?(speaker.avatarId??"wide"):camera;
 return <div className={"cinematic-preview "+script.layout}>
   <div className="cinematic-image">
     <Image key={shot} src={cinematicShotUrl(script,shot)} alt={camera==="active"?speaker.label+" close-up":camera==="wide"?"Full roundtable":"Overhead view of the roundtable"} fill sizes="(max-width: 800px) 100vw, 850px" style={{objectFit:"cover"}}/>
     <div className="cinematic-brand"><strong>S Y N E X A</strong><small>AI-RECONSTRUCTED DISCUSSION</small></div>
     {camera==="active"&&<span className="cinematic-name">{speaker.label}</span>}
     <p className="cinematic-subtitle">{scene.narration.slice(0,180)}{scene.narration.length>180?"…":""}</p>
   </div>
   <div className="manual-actions cinematic-camera-controls" aria-label="Preview camera">
     {(["overhead","wide","active"] as const).map(view=><button key={view} className={"button "+(camera===view?"":"secondary")} onClick={()=>setCamera(view)}>{view==="overhead"?"Overhead":view==="wide"?"Wide table":"Speaker close-up"}</button>)}
   </div>
   <small>Camera preview · the finished video cuts between these views. Still-image avatars; no lip sync.</small>
 </div>;
}
