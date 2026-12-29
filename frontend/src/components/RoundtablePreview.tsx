"use client";
import Image from "next/image";
import type {VideoScript,VideoScene} from "@/lib/video";
import {avatarUrl,studioById} from "@/lib/production";
import {seatOrder} from "@/lib/roundtable";
export function RoundtablePreview({script,scene}:{script:VideoScript;scene:VideoScene}){
 const ordered=seatOrder(script.speakers);
 const current=script.speakers.find(s=>s.id===scene.speakerId)!;
 return <div className={"roundtable-preview "+script.layout} style={{background:studioById(script.studioId)?.background}}>
   <div className="roundtable-preview-head"><strong>SYNEXA</strong><span>{current.label} · Speaking</span></div>
   <h3>{script.title}</h3>
   <div className="roundtable-room">
     <div className="roundtable-desk"/>
     <div className="roundtable-seats" style={{gridTemplateColumns:`repeat(${ordered.length},minmax(0,1fr))`}}>
       {ordered.map((s,i)=><div key={s.id} className={"roundtable-seat "+(s.id===scene.speakerId?"active":"")} style={{transform:`translateY(${Math.abs(i-(ordered.length-1)/2)*2}px)`}}>
         <div className="roundtable-chair"/>
         <Image src={avatarUrl(s.avatarId,script.avatarLook??"human")} width={362} height={362} alt={s.label}/>
         <div className="roundtable-mic"/><strong>{s.label}</strong>
       </div>)}
     </div>
   </div>
   <p className="studio-preview-caption">{scene.narration.slice(0,220)}{scene.narration.length>220?"…":""}</p>
   <small>AI-narrated edited reconstruction · Wide seating preview</small>
 </div>;
}
