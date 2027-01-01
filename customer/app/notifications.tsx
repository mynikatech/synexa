import React,{useEffect,useRef,useState} from "react";
import {Text,View} from "react-native";
import {useRouter} from "expo-router";
import {Button,Page,SectionTitle,s} from "../src/ui";
import {fields} from "../src/engagement-ui";
import {customerRequest,useSession} from "../src/session";
type Notice={id:string;kind:"reply"|"topic_approved"|"topic_rejected"|"topic_completed";council_slug:string|null;created_at:string;read:boolean};
const messages={reply:"Someone replied to your comment.",topic_approved:"Your topic suggestion was approved.",topic_rejected:"Your topic suggestion was not approved.",topic_completed:"A topic you suggested or followed has a completed council."};
export default function Notifications(){
 const {user,loading}=useSession(),router=useRouter();
 const [items,setItems]=useState<Notice[]>([]),[cursor,setCursor]=useState<string|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const scope=useRef(0),lock=useRef(false);
 async function run(fn:(generation:number)=>Promise<void>){
  if(lock.current)return;const generation=scope.current;lock.current=true;setBusy(true);setError("");
  try{await fn(generation);}catch(e){if(scope.current===generation)setError(e instanceof Error?e.message:"Could not load notifications.");}
  finally{if(scope.current===generation){lock.current=false;setBusy(false);}}
 }
 async function load(generation:number,before:string|null=null){
  const data=await customerRequest<{items:Notice[];nextCursor:string|null}>("engagement/notifications"+(before?"?before="+encodeURIComponent(before):""));
  if(scope.current===generation){setItems(old=>before?[...old,...data.items.filter(n=>!old.some(o=>o.id===n.id))]:data.items);setCursor(data.nextCursor);}
 }
 useEffect(()=>{scope.current++;lock.current=false;setItems([]);setCursor(null);setError("");setBusy(false);if(user)void run(g=>load(g));return()=>{scope.current++;};},[user?.user_id]);
 const mark=(id:string|null)=>run(async g=>{await customerRequest("engagement/notifications",{id});if(scope.current===g)setItems(old=>old.map(n=>id===null||n.id===id?{...n,read:true}:n));});
 return <Page><View style={[fields.panel,{maxWidth:760,width:"100%",alignSelf:"center"}]}><SectionTitle title="Notifications"/>
  {loading?<Text style={s.muted}>Loading…</Text>:!user?<Button label="Join or sign in" onPress={()=>router.push("/account")}/>:<>
  <View style={{flexDirection:"row",flexWrap:"wrap",gap:8}}><Button label="Refresh" secondary disabled={busy} onPress={()=>void run(g=>load(g))}/><Button label="Mark all as read" secondary disabled={busy||!items.some(n=>!n.read)} onPress={()=>void mark(null)}/></View>
  {!!error&&<Text accessibilityRole="alert" style={fields.error}>{error}</Text>}
  {items.length?items.map(n=><View key={n.id} style={fields.panel}><Text style={fields.label}>{n.read?"":"New · "}{messages[n.kind]}</Text><Text style={s.meta}>{new Date(n.created_at).toLocaleString()}</Text>
  <View style={{flexDirection:"row",flexWrap:"wrap",gap:8}}>{n.council_slug&&<Button label="Open council" secondary disabled={busy} onPress={()=>{void mark(n.id);router.push({pathname:"/council/[slug]",params:{slug:n.council_slug!}});}}/>}{!n.read&&<Button label="Mark read" secondary disabled={busy} onPress={()=>void mark(n.id)}/>}</View></View>):<Text style={s.muted}>{busy?"Loading…":"No notifications yet."}</Text>}
  {cursor&&<Button label="More notifications" secondary disabled={busy} onPress={()=>void run(g=>load(g,cursor))}/>}
  </>}
 </View></Page>;
}
