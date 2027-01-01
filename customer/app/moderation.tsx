import React,{useEffect,useRef,useState} from "react";
import {Text,TextInput,View} from "react-native";
import {Button,Page,SectionTitle,s} from "../src/ui";
import {fields} from "../src/engagement-ui";
import {customerRequest,useSession} from "../src/session";
type Pending={kind:"topic"|"comment";id:string;body:string;context:string};
type Report={id:string;comment_id:string;body:string;council_slug:string;reason:string;status:string};
type Audit={id:string;kind:string;target_id:string;actor_name:string;action:string;created_at:string};
type Published={id:string;body:string;context:string;status:"visible"|"hidden"};
export default function Moderation(){
 const {user}=useSession();
 const [tab,setTab]=useState<"pending"|"published"|"reports"|"audit"|"approved">("reports"),[pending,setPending]=useState<Pending[]>([]),[published,setPublished]=useState<Published[]>([]),[cursor,setCursor]=useState<string|null>(null);
 const [approved,setApproved]=useState<{id:string;question:string}[]>([]),[slugs,setSlugs]=useState<Record<string,string>>({});
 const [reports,setReports]=useState<Report[]>([]),[audit,setAudit]=useState<Audit[]>([]);
 const [error,setError]=useState(""),[busy,setBusy]=useState(false);
 const scope=useRef(0);
 async function load(which:typeof tab,before:string|null=null){
  const current=scope.current;
  if(which==="pending"){
   const data=await customerRequest<{items:Pending[]}>("engagement/moderation");if(current===scope.current)setPending(data.items);
  }else if(which==="approved"){
   const data=await customerRequest<{items:{id:string;question:string}[]}>("engagement/approved-topics");if(current===scope.current)setApproved(data.items);
  }else if(which==="reports"){
   const data=await customerRequest<{items:Report[]}>("engagement/reports");if(current===scope.current)setReports(data.items);
  }else if(which==="audit"){
   const data=await customerRequest<{items:Audit[]}>("engagement/moderation-audit");if(current===scope.current)setAudit(data.items);
  }else{
   const data=await customerRequest<{items:Published[];nextCursor:string|null}>("engagement/comment-moderation"+(before?"?before="+encodeURIComponent(before):""));
   if(current===scope.current){setPublished(old=>before?[...old,...data.items.filter(i=>!old.some(p=>p.id===i.id))]:data.items);setCursor(data.nextCursor);}
  }
 }
 async function run(fn:()=>Promise<void>){
  const current=scope.current;setBusy(true);setError("");
  try{await fn();}catch(e){if(current===scope.current)setError(e instanceof Error?e.message:"Request failed.");}finally{if(current===scope.current)setBusy(false);}
 }
 useEffect(()=>{scope.current++;setPending([]);setPublished([]);setReports([]);setAudit([]);setApproved([]);setSlugs({});setCursor(null);setError("");setBusy(false);if(user)void run(()=>load(tab));return()=>{scope.current++;};},[user?.user_id,tab]);
 async function decide(item:Pending,approve:boolean){await run(async()=>{await customerRequest("engagement/moderation",{kind:item.kind,id:item.id,approve});await load("pending");});}
 async function visibility(item:Published){await run(async()=>{await customerRequest("engagement/comment-moderation",{id:item.id,visible:item.status==="hidden"});await load("published");});}
 return <Page><View style={fields.panel}><SectionTitle title="Moderation"/>
  {!user?<Text style={s.muted}>Sign in as a moderator.</Text>:<>
   <View style={{flexDirection:"row",flexWrap:"wrap",gap:8}}><Button label="Reports" secondary={tab!=="reports"} disabled={busy} onPress={()=>setTab("reports")}/><Button label="Approved topics" secondary={tab!=="approved"} disabled={busy} onPress={()=>setTab("approved")}/><Button label="Audit log" secondary={tab!=="audit"} disabled={busy} onPress={()=>setTab("audit")}/><Button label="Pending review" secondary={tab!=="pending"} disabled={busy} onPress={()=>setTab("pending")}/><Button label="Published / hidden" secondary={tab!=="published"} disabled={busy} onPress={()=>setTab("published")}/><Button label="Refresh" secondary disabled={busy} onPress={()=>void run(()=>load(tab))}/></View>
   {!!error?<Text accessibilityRole="alert" style={fields.error}>{error}</Text>:tab==="approved"?approved.length?approved.map(item=><View style={fields.panel} key={item.id}><Text style={fields.label}>{item.question}</Text><Text style={s.muted}>Link to an already published council to notify followers.</Text><TextInput accessibilityLabel="Published council slug" placeholder="council-slug" autoCapitalize="none" autoCorrect={false} value={slugs[item.id]??""} onChangeText={v=>setSlugs(old=>({...old,[item.id]:v}))} style={fields.input}/><Button label="Mark completed" secondary disabled={busy||!slugs[item.id]?.trim()} onPress={()=>void run(async()=>{await customerRequest("engagement/approved-topics",{id:item.id,slug:slugs[item.id].trim()});await load("approved");})}/></View>):<Text style={s.muted}>{busy?"Loading…":"No approved topics."}</Text>:tab==="reports"?reports.length?reports.map(item=><View style={fields.panel} key={item.id}><Text style={fields.label}>{item.reason} · {item.status}</Text><Text style={s.muted}>{item.body}</Text><Text style={s.meta}>{item.council_slug}</Text><View style={{flexDirection:"row",flexWrap:"wrap",gap:8}}>{(["hide","dismiss"] as const).map(decision=><Button key={decision} label={decision==="hide"?"Hide comment":"Dismiss report"} secondary={decision==="dismiss"} disabled={busy} onPress={()=>void run(async()=>{await customerRequest("engagement/reports",{id:item.id,decision});await load("reports");})}/>)}</View></View>):<Text style={s.muted}>{busy?"Loading…":"No open reports."}</Text>:tab==="audit"?audit.length?audit.map(item=><View style={fields.panel} key={item.id}><Text style={fields.label}>{item.action} · {item.kind} #{item.target_id}</Text><Text style={s.meta}>{item.actor_name} · {new Date(item.created_at).toLocaleString()}</Text></View>):<Text style={s.muted}>{busy?"Loading…":"No moderation activity yet."}</Text>:tab==="pending"?pending.length?pending.map(item=><View style={fields.panel} key={item.kind+item.id}><Text style={fields.label}>{item.kind==="topic"?"Topic suggestion":"Comment"}</Text><Text style={s.muted}>{item.body}</Text><Text style={s.meta}>{item.context}</Text><View style={{flexDirection:"row",flexWrap:"wrap",gap:8}}><Button label="Approve" disabled={busy} onPress={()=>void decide(item,true)}/><Button label="Reject" secondary disabled={busy} onPress={()=>void decide(item,false)}/></View></View>):<Text style={s.muted}>{busy?"Loading…":"No pending submissions."}</Text>:<>
    <Text style={s.muted}>Hide inappropriate comments or replies after publication. Hiding a parent also hides its replies from public view.</Text>
    {published.length?published.map(item=><View style={fields.panel} key={item.id}><Text style={fields.label}>{item.status==="visible"?"Published":"Hidden"}</Text><Text style={s.muted}>{item.body}</Text><Text style={s.meta}>{item.context}</Text><Button label={item.status==="visible"?"Hide comment":"Restore comment"} secondary disabled={busy} onPress={()=>void visibility(item)}/></View>):<Text style={s.muted}>{busy?"Loading…":"No published or hidden comments."}</Text>}
    {cursor&&<Button label="More comments" secondary disabled={busy} onPress={()=>void run(()=>load("published",cursor))}/>}
   </>}
  </>}
 </View></Page>;
}
