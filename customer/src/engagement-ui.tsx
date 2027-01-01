import React,{useEffect,useRef,useState} from "react";
import {Pressable,Text,TextInput,View,StyleSheet} from "react-native";
import {Link,useRouter} from "expo-router";
import {Ionicons} from "@expo/vector-icons";
import {s} from "./ui";
import {colors as c} from "./theme";
import {customerRequest,ensureGuestBrowser,useSession} from "./session";
export const fields=StyleSheet.create({
 panel:{borderColor:c.line,borderWidth:1,borderRadius:12,padding:16,gap:12,backgroundColor:c.panel},
 input:{borderColor:c.line,borderWidth:1,borderRadius:8,padding:12,color:c.ink,backgroundColor:c.bg,minHeight:46,fontSize:15},
 label:{color:c.ink,fontWeight:"700",fontSize:14},
 error:{color:c.warm,lineHeight:20},notice:{color:c.accent,lineHeight:20}
});

export function CouncilBookmark({slug,demo}:{slug:string;demo:boolean}){
 const {user,loading}=useSession(),router=useRouter();
 const [saved,setSaved]=useState(false),[busy,setBusy]=useState(false),[ready,setReady]=useState(false),[error,setError]=useState("");
 const scope=useRef(0);
 useEffect(()=>{
  const current=++scope.current;setSaved(false);setReady(!user);setError("");setBusy(false);
  if(user&&!demo)customerRequest<{bookmarks:{slug:string}[]}>("engagement/bookmarks").then(v=>{if(scope.current===current){setSaved(v.bookmarks.some(b=>b.slug===slug));setReady(true);}}).catch(()=>{if(scope.current===current)setError("Save unavailable");});
  return()=>{scope.current++;};
 },[slug,user?.user_id,demo]);
 async function toggle(){
  if(!user){router.push("/account");return;}
  const current=scope.current;
  setBusy(true);setError("");
  try{await customerRequest("engagement/bookmarks",{slug,saved:!saved});if(current===scope.current)setSaved(!saved);}
  catch{if(current===scope.current)setError("Could not save");}
  finally{if(current===scope.current)setBusy(false);}
 }
 const disabled=demo||loading||busy||!ready;
 return <View style={{gap:3}}>
  <Pressable accessibilityRole="button" accessibilityLabel={user?saved?"Remove saved council":"Save council":"Join to save council"} disabled={disabled} onPress={()=>void toggle()} style={[u.bookmark,disabled&&{opacity:.45}]}>
   <Ionicons name={saved?"bookmark":"bookmark-outline"} size={18} color={c.accent}/><Text style={u.link}>{saved?"Saved":"Save"}</Text>
  </Pressable>{!!error&&<Text accessibilityRole="alert" style={[s.meta,{color:c.warm}]}>{error}</Text>}
 </View>;
}

type Comment={id:string;display_name:string;body:string;created_at:string;guest:boolean;current_revision:boolean;reply_count:number|string};
type CommentPage={comments:Comment[];nextCursor:string|null;approvalRequired:boolean};
type Thread={items:Comment[];nextCursor:string|null;loading:boolean;open:boolean};
const appendUnique=(previous:Comment[],next:Comment[])=>[...previous,...next.filter(item=>!previous.some(old=>old.id===item.id))];
function Action({label,onPress,disabled=false,primary=false,icon}:{label:string;onPress:()=>void;disabled?:boolean;primary?:boolean;icon?:React.ComponentProps<typeof Ionicons>["name"]}){
 return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress} style={({pressed})=>[u.action,primary&&u.primary,disabled&&{opacity:.45},pressed&&{opacity:.75}]}>{icon&&<Ionicons name={icon} size={16} color={primary?c.accentDark:c.accent}/>}<Text style={[u.link,primary&&{color:c.accentDark}]}>{label}</Text></Pressable>;
}
function CommentText({item,reply=false}:{item:Comment;reply?:boolean}){
 return <View style={u.commentRow}>
  <View style={[u.avatar,reply&&{width:26,height:26,borderRadius:13}]}><Text style={{color:c.accent,fontWeight:"800",fontSize:reply?11:13}}>{item.display_name.slice(0,1).toUpperCase()}</Text></View>
  <View style={{flex:1,minWidth:0,gap:3}}>
   <View style={{flexDirection:"row",flexWrap:"wrap",alignItems:"center",columnGap:7,rowGap:2}}><Text style={fields.label}>{item.display_name}</Text>{item.guest&&item.display_name!=="Guest"&&<Text style={s.meta}>Guest</Text>}<Text style={s.meta}>{new Date(item.created_at).toLocaleDateString()}</Text></View>
   {!item.current_revision&&<Text style={s.meta}>Earlier council version</Text>}
   <Text style={u.commentBody} selectable>{item.body}</Text>
  </View>
 </View>;
}
export function CouncilEngagement({slug,demo}:{slug:string;demo:boolean}){
 const {user,loading:sessionLoading}=useSession();
 const [reportId,setReportId]=useState<string|null>(null),[reported,setReported]=useState<string[]>([]);
 const [comments,setComments]=useState<Comment[]>([]);
 const [cursor,setCursor]=useState<string|null>(null),[loading,setLoading]=useState(true),[ready,setReady]=useState(false),[approvalRequired,setApprovalRequired]=useState(true);
 const [threads,setThreads]=useState<Record<string,Thread>>({});
 const [body,setBody]=useState(""),[expanded,setExpanded]=useState(false),[displayName,setDisplayName]=useState(""),[replyTo,setReplyTo]=useState<string|null>(null),[replyBody,setReplyBody]=useState("");
 const [notice,setNotice]=useState(""),[noticeParent,setNoticeParent]=useState<string|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 const scope=useRef(0),requestInProgress=useRef(false),threadRequests=useRef(new Set<string>()),writing=useRef(false);
 const endpoint="engagement/councils/"+encodeURIComponent(slug)+"/comments";
 async function loadComments(before:string|null=null){
  if(demo||requestInProgress.current)return;
  requestInProgress.current=true;const current=scope.current;setLoading(true);setError("");
  try{
   await ensureGuestBrowser().catch(()=>{});
   const page=await customerRequest<CommentPage>(endpoint+(before?"?before="+encodeURIComponent(before):""));
   if(scope.current!==current)return;
   setComments(old=>before?appendUnique(old,page.comments):page.comments);setCursor(page.nextCursor);setReady(true);setApprovalRequired(page.approvalRequired!==false);
  }catch(e){if(scope.current===current)setError(e instanceof Error?e.message:"Could not load comments.");}
  finally{if(scope.current===current){requestInProgress.current=false;setLoading(false);}}
 }
 useEffect(()=>{
  scope.current++;requestInProgress.current=false;threadRequests.current.clear();writing.current=false;
  setReportId(null);setReported([]);setComments([]);setThreads({});setCursor(null);setReady(false);setReplyTo(null);setReplyBody("");setBody("");setExpanded(false);setBusy(false);setNotice("");setError("");
  if(!demo)void loadComments();
  return()=>{scope.current++;};
 },[slug,user?.user_id,demo]);
 async function loadReplies(root:string,before:string|null=null){
  if(threadRequests.current.has(root))return;
  const current=scope.current;threadRequests.current.add(root);setError("");
  setThreads(old=>({...old,[root]:{items:old[root]?.items??[],nextCursor:old[root]?.nextCursor??null,loading:true,open:true}}));
  try{
   const page=await customerRequest<CommentPage>(endpoint+"?parentId="+encodeURIComponent(root)+(before?"&before="+encodeURIComponent(before):""));
   if(scope.current!==current)return;
   setThreads(old=>({...old,[root]:{items:before?appendUnique(old[root]?.items??[],page.comments):page.comments,nextCursor:page.nextCursor,loading:false,open:true}}));
  }catch(e){
   if(scope.current===current){setError(e instanceof Error?e.message:"Could not load replies.");setThreads(old=>({...old,[root]:{...old[root],loading:false,open:false}}));}
  }finally{if(scope.current===current)threadRequests.current.delete(root);}
 }
 async function submit(parentId:string|null){
  if(writing.current||requestInProgress.current||threadRequests.current.size)return;
  const draft=parentId?replyBody:body,current=scope.current;
  writing.current=true;setBusy(true);setError("");setNotice("");
  try{
   const result=await customerRequest<{ok:boolean;status:"visible"|"pending"}>(endpoint,{body:draft,parentId,...(!user?{displayName:displayName.trim()}: {})});
   if(scope.current!==current)return;
   if(parentId){setReplyBody("");setReplyTo(null);}else{setBody("");setExpanded(false);}
   setNoticeParent(parentId);
   if(result.status==="visible"){
    setNotice(parentId?"Reply posted.":"Comment posted.");
    if(parentId){
     setComments(old=>old.map(row=>row.id===parentId?{...row,reply_count:Number(row.reply_count)+1}:row));
     await loadReplies(parentId);
    }else{
     setThreads({});setReplyTo(null);setReplyBody("");
     await loadComments();
    }
   }else setNotice(parentId?"Reply awaiting approval.":"Comment awaiting approval.");
  }catch(e){if(scope.current===current)setError(e instanceof Error?e.message:"Could not post. Try again.");}
  finally{if(scope.current===current){writing.current=false;setBusy(false);}}
 }
 async function report(id:string,reason:string){
  if(writing.current)return;const current=scope.current;writing.current=true;setBusy(true);setError("");
  try{await ensureGuestBrowser();await customerRequest("engagement/report-comment",{id,reason});if(scope.current===current){setReported(old=>[...old,id]);setReportId(null);}}
  catch(e){if(scope.current===current)setError(e instanceof Error?e.message:"Could not report comment.");}
  finally{if(scope.current===current){writing.current=false;setBusy(false);}}
 }
 const unavailable=busy||!ready||sessionLoading||loading||Object.values(threads).some(t=>t.loading);
 const nameField=()=><TextInput accessibilityLabel="Guest display name (optional)" placeholder="Display name (optional)" placeholderTextColor={c.muted} maxLength={80} value={displayName} onChangeText={setDisplayName} style={[fields.input,u.nameInput]}/>;
 const reportControl=(id:string)=><View style={{gap:3}}>{reported.includes(id)?<Text style={s.meta}>Reported for review</Text>:reportId===id?<View style={{flexDirection:"row",flexWrap:"wrap",gap:4}}>
  {([["spam","Spam"],["abuse","Abuse"],["misinformation","Misleading"],["other","Other"]] as const).map(([reason,label])=><Action key={reason} label={label} disabled={unavailable} onPress={()=>void report(id,reason)}/>)}<Action label="Cancel" disabled={busy} onPress={()=>setReportId(null)}/></View>:<Action label="Report" icon="flag-outline" disabled={unavailable} onPress={()=>setReportId(id)}/>}</View>;
 const openReply=(id:string)=>{if(replyTo!==id)setReplyBody("");setReplyTo(id);setNotice("");};
 if(demo)return null;
 return <View style={{gap:9}}>
  <Text style={s.meta}>{ready&&approvalRequired?"Comments are reviewed · No account needed":"Public discussion · No account needed"}</Text>
  <TextInput accessibilityLabel="Your comment" placeholder="Add a comment…" placeholderTextColor={c.muted} multiline maxLength={2000} value={body} onFocus={()=>setExpanded(true)} onChangeText={v=>{setBody(v);setExpanded(true);}} style={[fields.input,u.composer,expanded&&{minHeight:80}]}/>
  {expanded&&<View style={{gap:7}}>
   {!user&&!sessionLoading&&nameField()}
   <View style={u.actions}><Action label="Cancel" disabled={busy} onPress={()=>{setExpanded(false);setBody("");}}/><Action label="Post comment" primary disabled={unavailable||!body.trim()} onPress={()=>void submit(null)}/></View>
  </View>}
  {!!notice&&!noticeParent&&<Text accessibilityRole="alert" style={fields.notice}>{notice}</Text>}
  {!!error&&<Text accessibilityRole="alert" style={fields.error}>{error}</Text>}
  <View style={u.listHeader}><Text style={fields.label}>Latest comments</Text><Pressable accessibilityRole="button" accessibilityLabel="Refresh comments" disabled={busy||loading||Object.values(threads).some(t=>t.loading)} onPress={()=>{setThreads({});setReplyTo(null);setReplyBody("");void loadComments();}} style={{padding:8}}><Ionicons name="refresh" color={c.accent} size={19}/></Pressable></View>
  {loading&&!comments.length?<Text style={s.muted}>Loading comments…</Text>:!comments.length?<Text style={s.muted}>No comments yet. Share the first perspective.</Text>:comments.map(item=>{
   const thread=threads[item.id],count=Number(item.reply_count);
   return <View key={item.id} style={u.comment}>
    <CommentText item={item}/>
    {!!notice&&noticeParent===item.id&&<Text accessibilityRole="alert" style={[fields.notice,{marginLeft:42}]}>{notice}</Text>}
    <View style={u.commentActions}>
     <Action label="Reply" disabled={unavailable} onPress={()=>openReply(item.id)}/>{reportControl(item.id)}
     {count>0&&<Action label={thread?.open?"Hide replies":count+" "+(count===1?"reply":"replies")} icon={thread?.open?"chevron-up":"chevron-down"} disabled={busy||!!thread?.loading} onPress={()=>thread?.open?setThreads(old=>({...old,[item.id]:{...old[item.id],open:false}})):void loadReplies(item.id)}/>}
    </View>
    {thread?.open&&<View style={u.thread}>
     {thread.items.map(reply=><View key={reply.id}><CommentText item={reply} reply/>{reportControl(reply.id)}</View>)}
     {thread.loading&&<Text style={s.muted}>Loading replies…</Text>}
     {thread.nextCursor&&<Action label="More replies" disabled={busy||thread.loading} onPress={()=>void loadReplies(item.id,thread.nextCursor)}/>}
    </View>}
    {replyTo===item.id&&<View style={u.thread}><Text style={fields.label}>Reply to {item.display_name}</Text><TextInput accessibilityLabel="Your reply" placeholder="Add a reply…" placeholderTextColor={c.muted} multiline maxLength={2000} style={[fields.input,u.composer,{minHeight:72}]} value={replyBody} onChangeText={setReplyBody}/>{!user&&!sessionLoading&&nameField()}<View style={u.actions}><Action label="Cancel reply" disabled={busy} onPress={()=>{setReplyTo(null);setReplyBody("");}}/><Action label="Post reply" primary disabled={unavailable||!replyBody.trim()} onPress={()=>void submit(item.id)}/></View></View>}
   </View>;
  })}
  {cursor&&<Action label="More comments" disabled={loading||busy} onPress={()=>void loadComments(cursor)}/>}
  <Link href="/privacy" style={{color:c.muted,fontSize:12,paddingVertical:7}}>Community guidelines & privacy</Link>
 </View>;
}
const u=StyleSheet.create({
 bookmark:{minHeight:38,flexDirection:"row",gap:5,alignItems:"center",paddingHorizontal:10,paddingVertical:7,borderWidth:1,borderColor:c.line,borderRadius:8},
 composer:{minHeight:44,textAlignVertical:"top",paddingVertical:11},nameInput:{minHeight:40,paddingVertical:9,fontSize:13},
 action:{minHeight:36,paddingHorizontal:8,paddingVertical:8,flexDirection:"row",alignItems:"center",justifyContent:"center",gap:5,borderRadius:7},
 primary:{backgroundColor:c.accent,paddingHorizontal:13}, link:{color:c.accent,fontSize:13,fontWeight:"700"},
 actions:{flexDirection:"row",justifyContent:"flex-end",flexWrap:"wrap",gap:5},
 listHeader:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",borderBottomWidth:1,borderColor:c.line},
 comment:{gap:4,borderBottomWidth:1,borderColor:c.line,paddingVertical:6},
 commentRow:{flexDirection:"row",alignItems:"flex-start",gap:9},
 avatar:{width:32,height:32,borderRadius:16,backgroundColor:c.panel2,borderColor:c.line,borderWidth:1,alignItems:"center",justifyContent:"center"},
 commentBody:{color:c.ink,fontSize:14,lineHeight:20},commentActions:{marginLeft:33,flexDirection:"row",flexWrap:"wrap",gap:4},
 thread:{marginLeft:20,paddingLeft:10,borderLeftWidth:2,borderColor:c.line,gap:10,paddingVertical:4}
});
