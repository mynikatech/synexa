"use client";
import Image from "next/image";
import { useState } from "react";
import { maxPromoImages, maxPromoImageChars, packImages, promoPacks, type PromoVisuals } from "@/lib/promo";

async function compress(file:File){
 if(!["image/jpeg","image/png","image/webp"].includes(file.type)||file.size>10*1024*1024)throw new Error("Select a JPEG, PNG or WebP image under 10 MB.");
 const image=await createImageBitmap(file);
 try{
  const canvas=document.createElement("canvas");
  const ratio=Math.min(1,720/Math.max(image.width,image.height));
  canvas.width=Math.max(1,Math.round(image.width*ratio));canvas.height=Math.max(1,Math.round(image.height*ratio));
  const ctx=canvas.getContext("2d");if(!ctx)throw new Error("Cannot resize image on this browser.");
  ctx.fillStyle="#081522";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
  let result=canvas.toDataURL("image/jpeg",.76);
  for(let q=.66;result.length>maxPromoImageChars&&q>=.25;q-=.1)result=canvas.toDataURL("image/jpeg",q);
  if(result.length>maxPromoImageChars)throw new Error("Image is too detailed after compression. Choose a smaller image.");
  return result;
 }finally{image.close();}
}
export function PromoVisualEditor({value,onChange}:{value:PromoVisuals;onChange:(v:PromoVisuals)=>void}){
 const [error,setError]=useState("");const [busy,setBusy]=useState(false);
 return <details open className="manual-stack"><summary>Topic visuals · promotional footage</summary>
  <p className="manual-help">Select the automatically suggested pack or upload approved topic-specific stills. Built-in scenes are illustrative, not documentary footage. Uploaded photos are compressed and stored in this separate video draft; review rights, privacy and factual context.</p>
  <label className="manual-field"><span>Visual pack</span><select disabled={busy} value={value.pack} onChange={e=>onChange({...value,pack:e.target.value})}>{promoPacks.map(p=><option key={p.id} value={p.id}>{p.label}</option>)}</select></label>
  <div className="studio-preview-others">{packImages(value.pack).map(src=><Image key={src} src={src} width={100} height={100} alt="Illustrative topic visual" style={{objectFit:"cover"}}/>)}</div>
  <label className="manual-field"><span>Custom images ({value.images?.length??0}/{maxPromoImages})</span><input type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={busy||(value.images?.length??0)>=maxPromoImages} onChange={async e=>{
   const input=e.currentTarget;const files=Array.from(input.files??[]);input.value="";if(!files.length)return;
   setBusy(true);setError("");try{const remaining=maxPromoImages-(value.images?.length??0);if(files.length>remaining)throw new Error("Choose no more than "+remaining+" additional image(s).");const images=await Promise.all(files.map(compress));onChange({...value,images:[...(value.images??[]),...images]});}catch(e){setError(e instanceof Error?e.message:"Could not import images.");}finally{setBusy(false);}
  }}/></label>
  {busy&&<p role="status">Compressing images…</p>}{error&&<p className="warning" role="alert">{error}</p>}
  <div className="studio-preview-others">{value.images?.map((src,i)=><div key={i}><Image unoptimized src={src} width={100} height={100} alt={"Uploaded topic image "+(i+1)}/><button type="button" className="button secondary" disabled={busy} onClick={()=>onChange({...value,images:value.images?.filter((_,j)=>j!==i)})}>Remove</button></div>)}</div>
 </details>;
}
