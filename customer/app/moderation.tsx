import React,{useEffect,useRef,useState} from "react";
import {Text,View} from "react-native";
import {Button,Page,SectionTitle,s} from "../src/ui";
import {fields} from "../src/engagement-ui";
import {customerRequest,useSession} from "../src/session";
type Pending={kind:"topic"|"comment";id:string;body:string;context:string};
type Published={id:string;body:string;context:string;status:"visible"|"hidden"};
export default function Moderation(){
 const {user}=useSession();
 const [tab,setTab]=useState<"pending"|"published">("pending"),[pending,setPending]=useState<Pending[]>([]),[published,setPublished]=useState<Published[]>([]),[cursor,setCursor]=useState<string|null>(null);
 const [error,setError]=useState(""),[busy,setBusy]=useState(false);
 const scope=useRef(0);
 async function load(which:typeof tab,before:string|null=null){
  const current=scope.current;
  if(which==="pending"){
   const data=await customerRequest<{items:Pending[]}>("engagement/moderation");if(current===scope.current)setPending(data.items);
  }else{
   const data=await customerRequest<{items:Published[];nextCursor:string|null}>("engagement/comment-moderation"+(before?"?before="+encodeURIComponent(before):""));
   if(current===scope.current){setPublished(old=>before?[...old,...data.items.filter(i=>!old.some(p=>p.id===i.id))]:data.items);setCursor(data.nextCursor);}
  }
 }
 async function run(fn:()=>Promise<void>){
  const current=scope.current;setBusy(true);setError("");
  try{await fn();}catch(e){if(current===scope.current)setError(e instanceof Error?e.message:"Request failed.");}finally{if(current===scope.current)setBusy(false);}
 }
 useEffect(()=>{scope.current++;setPending([]);setPublished([]);setCursor(null);setError("");setBusy(false);if(user)void run(()=>load(tab));return()=>{scope.current++;};},[user?.user_id,tab]);
 async function decide(item:Pending,approve:boolean){await run(async()=>{await customerRequest("engagement/moderation",{kind:item.kind,id:item.id,approve});await load("pending");});}
 async function visibility(item:Published){await run(async()=>{await customerRequest("engagement/comment-moderation",{id:item.id,visible:item.status==="hidden"});await load("published");});}
 return <Page><View style={fields.panel}><SectionTitle title="Moderation"/>
  {!user?<Text style={s.muted}>Sign in as a moderator.</Text>:<>
   <View style={{flexDirection:"row",flexWrap:"wrap",gap:8}}><Button label="Pending review" secondary={tab!=="pending"} disabled={busy} onPress={()=>setTab("pending")}/><Button label="Published / hidden" secondary={tab!=="published"} disabled={busy} onPress={()=>setTab("published")}/><Button label="Refresh" secondary disabled={busy} onPress={()=>void run(()=>load(tab))}/></View>
   {!!error?<Text accessibilityRole="alert" style={fields.error}>{error}</Text>:tab==="pending"?pending.length?pending.map(item=><View style={fields.panel} key={item.kind+item.id}><Text style={fields.label}>{item.kind==="topic"?"Topic suggestion":"Comment"}</Text><Text style={s.muted}>{item.body}</Text><Text style={s.meta}>{item.context}</Text><View style={{flexDirection:"row",flexWrap:"wrap",gap:8}}><Button label="Approve" disabled={busy} onPress={()=>void decide(item,true)}/><Button label="Reject" secondary disabled={busy} onPress={()=>void decide(item,false)}/></View></View>):<Text style={s.muted}>{busy?"Loading…":"No pending submissions."}</Text>:<>
    <Text style={s.muted}>Hide inappropriate comments or replies after publication. Hiding a parent also hides its replies from public view.</Text>
    {published.length?published.map(item=><View style={fields.panel} key={item.id}><Text style={fields.label}>{item.status==="visible"?"Published":"Hidden"}</Text><Text style={s.muted}>{item.body}</Text><Text style={s.meta}>{item.context}</Text><Button label={item.status==="visible"?"Hide comment":"Restore comment"} secondary disabled={busy} onPress={()=>void visibility(item)}/></View>):<Text style={s.muted}>{busy?"Loading…":"No published or hidden comments."}</Text>}
    {cursor&&<Button label="More comments" secondary disabled={busy} onPress={()=>void run(()=>load("published",cursor))}/>}
   </>}
  </>}
 </View></Page>;
}
