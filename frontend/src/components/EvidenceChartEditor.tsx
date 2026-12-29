"use client";
import {chartProblem,type EvidenceChart} from "@/lib/evidence-chart";
export function EvidenceChartEditor({chart,onChange}:{chart?:EvidenceChart;onChange:(chart:EvidenceChart|undefined)=>void}){
 if(!chart)return <button className="button secondary" onClick={()=>onChange({title:"",unit:"%",source:"",values:[{label:"",value:0}]})}>Add evidence chart to this scene</button>;
 const issue=chartProblem(chart);
 const max=chart.unit==="%"?100:Math.max(1,...chart.values.map(v=>v.value));
 return <details open className="manual-stack">
   <summary>Evidence chart Â· displayed during this turn</summary>
   <p className="manual-help">Enter only figures actually discussed, with their source or attribution. Synexa does not verify the numbers. The speaker&apos;s narration continues during the chart insert.</p>
   <label className="manual-field"><span>Chart title</span><input maxLength={100} value={chart.title} onChange={e=>onChange({...chart,title:e.target.value})}/></label>
   <label className="manual-field"><span>Unit (e.g. %, medals, years)</span><input maxLength={24} value={chart.unit} onChange={e=>onChange({...chart,unit:e.target.value})}/></label>
   <label className="manual-field"><span>Discussion/source attribution</span><input maxLength={140} value={chart.source} onChange={e=>onChange({...chart,source:e.target.value})}/></label>
   {chart.values.map((v,i)=><div className="manual-columns" key={i}>
    <label className="manual-field"><span>Label {i+1}</span><input maxLength={45} value={v.label} onChange={e=>onChange({...chart,values:chart.values.map((row,j)=>j===i?{...row,label:e.target.value}:row)})}/></label>
    <label className="manual-field"><span>Value</span><input type="number" inputMode="decimal" min="0" max={chart.unit==="%"?100:1e12} step="any" value={Number.isFinite(v.value)?v.value:""} onChange={e=>onChange({...chart,values:chart.values.map((row,j)=>j===i?{...row,value:e.target.valueAsNumber}:row)})}/></label>
    <button className="button secondary" disabled={chart.values.length===1} onClick={()=>onChange({...chart,values:chart.values.filter((_,j)=>j!==i)})}>Remove row</button>
   </div>)}
   <div className="manual-actions"><button className="button secondary" disabled={chart.values.length>=5} onClick={()=>onChange({...chart,values:[...chart.values,{label:"",value:0}]})}>Add row</button><button className="button secondary" onClick={()=>onChange(undefined)}>Remove chart</button></div>
   {issue?<p className="warning">{issue}</p>:<div style={{background:"#081521",padding:16,borderRadius:10}}>
     <strong>{chart.title}</strong>
     {chart.values.map(v=><div key={v.label} style={{marginTop:12}}><div style={{display:"flex",justifyContent:"space-between"}}><span>{v.label}</span><strong>{v.value} {chart.unit}</strong></div><div style={{height:12,background:"#203343",borderRadius:3}}><div style={{width:(v.value/max*100)+"%",height:"100%",background:"#7ddbdc",borderRadius:3}}/></div></div>)}
     <small>{chart.source} Â· Not independently verified</small>
   </div>}
 </details>;
}

