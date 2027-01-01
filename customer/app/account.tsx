import React,{useEffect,useMemo,useRef,useState} from "react";
import {ActivityIndicator,Platform,Switch,Pressable,Text,TextInput,View,useWindowDimensions,StyleSheet} from "react-native";
import {Ionicons} from "@expo/vector-icons";
import {Link,Redirect,useLocalSearchParams,useRouter} from "expo-router";
import {Button,Page,SectionTitle,s} from "../src/ui";
import {colors as c} from "../src/theme";
import {fields} from "../src/engagement-ui";
import {customerRequest,useSession} from "../src/session";
import {groupCouncilVotes,type CustomerVote} from "../src/account-activity";

const sections=[
 {id:"profile",label:"Profile",icon:"person-outline"},
 {id:"activity",label:"My activity",icon:"bookmark-outline"},
 {id:"preferences",label:"Settings",icon:"settings-outline"},
 {id:"privacy",label:"Privacy",icon:"shield-checkmark-outline"}
] as const;
const activityTabs=[
 {id:"saved",label:"Saved"},
 {id:"votes",label:"Votes"},
 {id:"followed",label:"Topics"}
] as const;
const PAGE_SIZE=8;
type Section=typeof sections[number]["id"];
type ActivityTab=typeof activityTabs[number]["id"];

function CouncilLink({title,onPress}:{title:string;onPress:()=>void}){
 return <Pressable accessibilityRole="link" onPress={onPress} style={({pressed})=>[a.councilLink,pressed&&{opacity:.7}]}><Text style={[fields.label,{color:c.accent,flex:1}]}>{title}</Text><Ionicons name="chevron-forward" color={c.accent} size={18}/></Pressable>;
}

export default function Account(){
 const {user,loading,refresh,signOut}=useSession(),router=useRouter();
 const {width}=useWindowDimensions(),wide=width>=880;
 const [section,setSection]=useState<Section>("profile"),[activityTab,setActivityTab]=useState<ActivityTab>("saved"),[visible,setVisible]=useState(PAGE_SIZE);
 const [reload,setReload]=useState(0);
 const q=useLocalSearchParams<{error?:string;login?:string}>();
 const [config,setConfig]=useState({email:false,google:false}),[email,setEmail]=useState(""),[name,setName]=useState(""),[language,setLanguage]=useState("English"),[code,setCode]=useState(""),[challenge,setChallenge]=useState(""),[consent,setConsent]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState(""),[resendAt,setResendAt]=useState(0),[expiresAt,setExpiresAt]=useState(0),[now,setNow]=useState(Date.now());
 const [configLoading,setConfigLoading]=useState(true),[configError,setConfigError]=useState(""),[profileRequired,setProfileRequired]=useState(false);
 const [googleConsent,setGoogleConsent]=useState(false);
 const actionLock=useRef(false);
 const [saved,setSaved]=useState<{slug:string;title:string}[]>([]);
 const [moderator,setModerator]=useState(false);
 const [votes,setVotes]=useState<CustomerVote[]>([]);
 const [followed,setFollowed]=useState<{id:string;question:string;category:string}[]>([]);
 const [activityError,setActivityError]=useState(""),[settingsError,setSettingsError]=useState("");
 const [activityLoading,setActivityLoading]=useState(true),[settingsLoading,setSettingsLoading]=useState(true);
 const voteGroups=useMemo(()=>groupCouncilVotes(votes),[votes]);
 const total=activityTab==="saved"?saved.length:activityTab==="votes"?voteGroups.length:followed.length;
 const openCouncil=(slug:string)=>router.push({pathname:"/council/[slug]",params:{slug}});
 const [settings,setSettings]=useState<{reply_notifications:boolean;topic_notifications:boolean;deletion_requested:boolean;active_sessions:number}|null>(null);
 const [deleteText,setDeleteText]=useState(""),[confirmSessions,setConfirmSessions]=useState(false);
 const loadSettings=async()=>setSettings(await customerRequest<NonNullable<typeof settings>>("engagement/account-settings"));
 async function loadConfig(){
  setConfigLoading(true);setConfigError("");
  try{setConfig(await customerRequest<typeof config>("auth/config"));}
  catch{setConfigError("Could not load sign-in options. Try again.");}
  finally{setConfigLoading(false);}
 }
 useEffect(()=>{void loadConfig();},[]);
 useEffect(()=>{
  setSettings(null);setDeleteText("");setConfirmSessions(false);setSaved([]);setVotes([]);setFollowed([]);setModerator(false);setActivityError("");setSettingsError("");setActivityLoading(true);setSettingsLoading(true);
  if(!user||q.login==="google")return;
  let active=true;setName(user.display_name);setLanguage(user.preferred_language);
  void Promise.all([
   customerRequest<{bookmarks:typeof saved}>("engagement/bookmarks"),
   customerRequest<{votes:typeof votes}>("engagement/voting-history"),
   customerRequest<{topics:typeof followed}>("engagement/followed-topics")
  ]).then(([b,v,f])=>{if(active){setSaved(b.bookmarks);setVotes(v.votes);setFollowed(f.topics);}}).catch(()=>{if(active)setActivityError("Could not load your activity.");}).finally(()=>{if(active)setActivityLoading(false);});
  void customerRequest<NonNullable<typeof settings>>("engagement/account-settings").then(v=>{if(active)setSettings(v);}).catch(()=>{if(active)setSettingsError("Could not load account settings.");}).finally(()=>{if(active)setSettingsLoading(false);});
  void customerRequest("engagement/moderation").then(()=>{if(active)setModerator(true);}).catch(()=>{});
  return()=>{active=false;};
 },[user,q.login,reload]);
 useEffect(()=>{setSection("profile");setActivityTab("saved");setVisible(PAGE_SIZE);},[user?.user_id]);
 useEffect(()=>{if(!challenge||user)return;const i=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(i);},[challenge,user]);
 async function action(fn:()=>Promise<void>){if(actionLock.current)return;actionLock.current=true;setBusy(true);setError("");setNotice("");try{await fn();}catch(e){setError(e instanceof Error?e.message:"Could not complete request.");}finally{actionLock.current=false;setBusy(false);}}
 const requestCode=()=>action(async()=>{
  const result=await customerRequest<{challengeId:string;resendAfter:number;expiresIn:number}>("auth/email/start",{email:email.trim()});
  const time=Date.now();setChallenge(result.challengeId);setProfileRequired(false);setCode("");setNow(time);setResendAt(time+result.resendAfter*1000);setExpiresAt(time+result.expiresIn*1000);setNotice("Check your inbox and spam folder for the six-digit code.");
 });
 const resetChallenge=()=>{setChallenge("");setProfileRequired(false);setCode("");setName("");setConsent(false);setExpiresAt(0);setResendAt(0);setNotice("");setError("");};
 const verify=()=>action(async()=>{
  const result=await customerRequest<{ok:boolean;status:"profile_required"|"signed_in"}>("auth/email/verify",{
   challengeId:challenge,code,...(profileRequired?{displayName:name.trim(),consent}:{})
  });
  if(result.status==="profile_required"){setProfileRequired(true);setNotice("");return;}
  if(!result.ok||result.status!=="signed_in")throw new Error("Could not complete verification. Try again.");
  resetChallenge();
  const signedIn=await refresh();
  if(!signedIn)throw new Error("The code was verified, but your browser did not retain the session. Allow cookies for Synexa and request a new code.");
  router.replace("/");
 });
 const seconds=Math.max(0,Math.ceil((resendAt-now)/1000));
 const remaining=Math.max(0,Math.ceil((expiresAt-now)/1000));
 const expiryLabel=Math.floor(remaining/60)+":"+String(remaining%60).padStart(2,"0");
 // Google uses this callback marker only on success. Confirm the session
 // before navigating so a missing cookie still shows the existing error.
 if(!loading&&user&&q.login==="google")return <Redirect href="/"/>;
 return <Page><View style={user?{width:"100%",maxWidth:980,alignSelf:"center",gap:14}:[fields.panel,{width:"100%",maxWidth:570,alignSelf:"center"}]}>
  {user?<View style={a.heading}><View style={{flex:1,minWidth:0,gap:3}}><SectionTitle title="My account"/><Text selectable style={s.muted}>{user.email}</Text></View><View style={{alignSelf:"flex-start"}}><Button label="Sign out" secondary disabled={busy} onPress={()=>void action(async()=>{await signOut();resetChallenge();setGoogleConsent(false);router.replace("/");})}/></View></View>:<SectionTitle title={profileRequired?"Complete your profile":challenge?"Verify your email":"Join Synexa"}/>}
  {loading?<ActivityIndicator color={c.accent}/>:user?<>
   {!!notice&&<Text accessibilityRole="alert" style={fields.notice}>{notice}</Text>}
   {!!error&&<Text accessibilityRole="alert" style={fields.error}>{error}</Text>}
   <View style={{flexDirection:wide?"row":"column",gap:12,alignItems:"stretch"}}>
    <View style={[fields.panel,a.navigation,wide?{width:216,alignSelf:"flex-start"}:{flexDirection:"row",flexWrap:"wrap"}]}>
     {sections.map(item=><Pressable key={item.id} accessibilityRole="tab" accessibilityState={{selected:section===item.id,disabled:busy}} disabled={busy} onPress={()=>{setSection(item.id);setConfirmSessions(false);setDeleteText("");setError("");setNotice("");}} style={({pressed})=>[a.navItem,!wide&&{width:"48%",flexGrow:1},section===item.id&&a.selected,pressed&&{opacity:.8}]}>
      <Ionicons name={item.icon} size={19} color={section===item.id?c.accent:c.muted}/><Text style={[a.navLabel,section===item.id&&{color:c.accent}]}>{item.label}</Text>
     </Pressable>)}
     {moderator&&<Pressable accessibilityRole="link" onPress={()=>router.push("/moderation")} style={[a.navItem,!wide&&{width:"100%"}]}><Ionicons name="flag-outline" size={19} color={c.accent}/><Text style={[a.navLabel,{color:c.accent}]}>Moderation queue</Text></Pressable>}
    </View>
    <View style={[fields.panel,{flex:1,minWidth:0,gap:12}]}>
     {section==="profile"&&<>
      <SectionTitle title="Profile"/>
   <Text style={fields.label}>Display name</Text><TextInput accessibilityLabel="Display name" value={name} onChangeText={setName} maxLength={80} style={fields.input}/>
   <Text style={fields.label}>Preferred language</Text><TextInput accessibilityLabel="Preferred language" value={language} onChangeText={setLanguage} maxLength={40} style={fields.input}/>
   <Button label="Save profile" disabled={busy||!name.trim()||!language.trim()} onPress={()=>void action(async()=>{await customerRequest("auth/profile",{displayName:name,language});await refresh();setNotice("Profile saved.");})}/>
     </>}
     {section==="activity"&&<>
      <SectionTitle title="My activity"/>
      <View style={a.tabs}>
       {activityTabs.map(item=><Pressable key={item.id} accessibilityRole="tab" accessibilityState={{selected:activityTab===item.id}} onPress={()=>{setActivityTab(item.id);setVisible(PAGE_SIZE);}} style={[a.tab,activityTab===item.id&&a.selected]}><Text style={[a.navLabel,activityTab===item.id&&{color:c.accent}]}>{item.label}{!activityLoading&&!activityError?" ("+(item.id==="saved"?saved.length:item.id==="votes"?voteGroups.length:followed.length)+")":""}</Text></Pressable>)}
      </View>
      {activityLoading?<ActivityIndicator color={c.accent}/>:activityError?<><Text accessibilityRole="alert" style={fields.error}>{activityError}</Text><Button label="Retry" secondary onPress={()=>setReload(v=>v+1)}/></>:<>
       {activityTab==="saved"&&(saved.length?saved.slice(0,visible).map(item=><View key={item.slug} style={a.listItem}><CouncilLink title={item.title} onPress={()=>openCouncil(item.slug)}/></View>):<Text style={s.muted}>No saved councils yet.</Text>)}
       {activityTab==="votes"&&(voteGroups.length?voteGroups.slice(0,visible).map(group=><View key={group.slug} style={a.listItem}>
        <CouncilLink title={group.title} onPress={()=>openCouncil(group.slug)}/>
        {group.revisions.map(revision=><View key={revision.revision} style={{gap:5,paddingTop:4}}>
         {!revision.current&&<Text style={s.meta}>Previous revision {revision.revision}</Text>}
         {revision.votes.map(v=><View key={v.ballot_type} style={a.voteRow}><Text style={[s.muted,{flex:1,minWidth:0}]}>{v.ballot_type==="assessment"?"Moderator assessment":"Most convincing participant"}</Text><Text style={[fields.label,{color:c.ink,flexShrink:1,maxWidth:"45%",textAlign:"right"}]}>{v.choice}</Text></View>)}
        </View>)}
       </View>):<Text style={s.muted}>No council votes yet.</Text>)}
       {activityTab==="followed"&&(followed.length?followed.slice(0,visible).map(t=><View key={t.id} style={a.listItem}><Text style={fields.label}>{t.question}</Text><Text style={s.meta}>{t.category}</Text></View>):<Text style={s.muted}>No followed topics yet.</Text>)}
       {total>visible&&<Button label={`Show more (${total-visible} remaining)`} secondary onPress={()=>setVisible(v=>v+PAGE_SIZE)}/>}
      </>}
      {activityTab==="followed"?<Button label="Browse or suggest topics" secondary onPress={()=>router.push("/topics")}/>:<Button label="Explore councils" secondary onPress={()=>router.push("/")}/>}
     </>}
     {section==="preferences"&&<>
      <SectionTitle title="Notifications & security"/>
   <Button label="Open notifications" icon="notifications-outline" secondary onPress={()=>router.push("/notifications")}/>
   {settings&&<>
    <View style={{flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:8}}><Text style={[fields.label,{flex:1}]}>Comment replies</Text><Switch accessibilityLabel="Comment reply notifications" value={settings.reply_notifications} disabled={busy} onValueChange={v=>setSettings({...settings,reply_notifications:v})}/></View>
    <View style={{flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:8}}><Text style={[fields.label,{flex:1}]}>Topic updates</Text><Switch accessibilityLabel="Topic notifications" value={settings.topic_notifications} disabled={busy} onValueChange={v=>setSettings({...settings,topic_notifications:v})}/></View>
    <Text style={s.meta}>These preferences control new in-app notifications.</Text>
    <Button label="Save notification preferences" secondary disabled={busy} onPress={()=>void action(async()=>{await customerRequest("engagement/account-settings",{replyNotifications:settings.reply_notifications,topicNotifications:settings.topic_notifications});await loadSettings();setNotice("Preferences saved.");})}/>
    <Text style={s.muted}>Active sessions: {settings.active_sessions}</Text>
    {confirmSessions?<><Text style={s.muted}>Other signed-in browsers and devices will be signed out. This session stays active.</Text><Button label="Confirm sign out other sessions" disabled={busy} onPress={()=>void action(async()=>{await customerRequest("engagement/revoke-other-sessions",{confirm:true});await loadSettings();setConfirmSessions(false);setNotice("Other sessions signed out.");})}/><Button label="Cancel" secondary onPress={()=>setConfirmSessions(false)}/></>:<Button label="Sign out other sessions" secondary disabled={busy||settings.active_sessions<=1} onPress={()=>setConfirmSessions(true)}/>}
   </>}
      {settingsLoading?<ActivityIndicator color={c.accent}/>:settingsError&&<><Text accessibilityRole="alert" style={fields.error}>{settingsError}</Text><Button label="Retry" secondary onPress={()=>setReload(v=>v+1)}/></>}
     </>}
     {section==="privacy"&&<>
      <SectionTitle title="Privacy"/>
      <Link href="/privacy" style={{color:c.accent,fontSize:14}}>Read terms, privacy & community guidelines</Link>
      {settingsLoading?<ActivityIndicator color={c.accent}/>:settingsError&&<><Text accessibilityRole="alert" style={fields.error}>{settingsError}</Text><Button label="Retry" secondary onPress={()=>setReload(v=>v+1)}/></>}
   {settings&&<>
    {settings.deletion_requested?<><Text style={s.muted}>Your account deletion request is pending manual review. Your account remains active until it is processed.</Text><Button label="Cancel deletion request" secondary disabled={busy} onPress={()=>void action(async()=>{await customerRequest("engagement/account-deletion",{requested:false});await loadSettings();setNotice("Request cancelled.");})}/></>:<><Text style={s.muted}>To request account deletion, type DELETE. This submits a request for verification and review; it does not immediately delete your data.</Text><TextInput accessibilityLabel="Confirm account deletion request" value={deleteText} onChangeText={setDeleteText} autoCapitalize="characters" style={fields.input}/><Button label="Request account deletion" secondary disabled={busy||deleteText!=="DELETE"} onPress={()=>void action(async()=>{await customerRequest("engagement/account-deletion",{requested:true,confirmation:deleteText});await loadSettings();setDeleteText("");setNotice("Deletion request submitted.");})}/></>}
   </>}
     </>}
    </View>
   </View>
  </>:<>
   {!challenge&&<>
    <Text style={s.muted}>Keep your voting history, save councils and follow topics. Receive in-app notifications about replies and topic updates. Registration is optional; you can still vote, comment and suggest topics as a guest.</Text>
    {q.error==="google"&&<Text accessibilityRole="alert" style={fields.error}>Google sign-in could not be completed. Please try again or continue with email.</Text>}
    {q.login==="google"&&<Text accessibilityRole="alert" style={fields.error}>Google sign-in completed, but a session was not found. Enable cookies and try again.</Text>}
    {configLoading?<ActivityIndicator color={c.accent}/>:configError?<><Text accessibilityRole="alert" style={fields.error}>{configError}</Text><Button label="Retry" secondary onPress={()=>void loadConfig()}/></>:<>
     {config.email&&<>
      <Text style={fields.label}>Email address</Text>
      <TextInput autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email" editable={!busy} accessibilityLabel="Email address" style={fields.input} value={email} onChangeText={setEmail} placeholder="you@example.com" placeholderTextColor={c.muted}/>
      <Button label="Continue with email" icon="mail-outline" disabled={!email.trim()||busy} onPress={()=>void requestCode()}/>
     </>}
     {Platform.OS==="web"&&config.google&&<>
      {config.email&&<View style={{flexDirection:"row",alignItems:"center",gap:10}}><View style={{flex:1,height:1,backgroundColor:c.line}}/><Text style={s.meta}>or</Text><View style={{flex:1,height:1,backgroundColor:c.line}}/></View>}
      {!googleConsent?<Button label="Continue with Google" icon="logo-google" secondary disabled={busy} onPress={()=>{setGoogleConsent(true);setError("");}}/>:<View style={{gap:9}}>
       <Text style={s.muted}>By continuing, you accept Synexa’s <Link href="/privacy" target={Platform.OS==="web"?"_blank":undefined} style={{color:c.accent}}>terms and privacy notice</Link>.</Text>
       <Button label="Accept and continue with Google" icon="logo-google" disabled={busy} onPress={()=>void action(async()=>{const r=await customerRequest<{url:string}>("auth/google/start",{consent:true});window.location.assign(r.url);})}/>
       <Button label="Cancel Google sign-in" secondary disabled={busy} onPress={()=>setGoogleConsent(false)}/>
      </View>}
     </>}
     {!config.email&&!(Platform.OS==="web"&&config.google)&&<Text style={s.muted}>Sign-in is not configured for this environment.</Text>}
    </>}
   </>}
   {!!challenge&&<>
    <View style={{flexDirection:"row",alignItems:"center",gap:10,flexWrap:"wrap"}}>
     <Ionicons name="mail-outline" size={21} color={c.accent}/>
     <View style={{flex:1,minWidth:0}}><Text style={s.meta}>Verification code sent to</Text><Text selectable style={fields.label}>{email.trim()}</Text></View>
     <Pressable accessibilityRole="button" disabled={busy} onPress={resetChallenge} style={{paddingVertical:10,paddingHorizontal:6}}><Text style={{color:c.accent,fontWeight:"700"}}>Change email</Text></Pressable>
    </View>
    {profileRequired?<>
     <View style={{flexDirection:"row",alignItems:"center",gap:6}}><Ionicons name="checkmark-circle" color={c.accent} size={20}/><Text style={fields.notice}>Email verified</Text></View>
     <Text style={s.muted}>Choose the name shown with your public comments. This is only needed when joining.</Text>
     <Text style={fields.label}>Display name</Text>
     <TextInput accessibilityLabel="Display name" maxLength={80} autoComplete="name" editable={!busy} style={fields.input} value={name} onChangeText={setName} placeholder="Your display name" placeholderTextColor={c.muted}/>
     <Pressable accessibilityRole="checkbox" accessibilityState={{checked:consent,disabled:busy}} disabled={busy} onPress={()=>setConsent(v=>!v)} style={{flexDirection:"row",alignItems:"flex-start",gap:9,paddingVertical:8}}><Ionicons name={consent?"checkbox-outline":"square-outline"} color={c.accent} size={22}/><Text style={[s.muted,{flex:1}]}>I accept the terms and privacy notice.</Text></Pressable>
     <Link href="/privacy" target={Platform.OS==="web"?"_blank":undefined} style={{color:c.accent,fontSize:13}}>Read the terms and privacy notice</Link>
     <Text style={remaining?s.meta:fields.error}>{remaining?"Complete your profile within "+expiryLabel:"Verification expired. Request a new code."}</Text>
     <Button label="Create my account" disabled={busy||remaining===0||!name.trim()||!consent} onPress={()=>void verify()}/>
    </>:<>
     <Text style={fields.label}>Six-digit verification code</Text>
     <TextInput accessibilityLabel="Verification code" keyboardType="number-pad" maxLength={6} style={[fields.input,{fontSize:23,letterSpacing:6,textAlign:"center",fontWeight:"700"}]} value={code} editable={!busy} onChangeText={v=>setCode(v.replace(/\D/g,"").slice(0,6))} autoComplete="one-time-code" textContentType="oneTimeCode" placeholder="000000" placeholderTextColor={c.muted}/>
     <Text style={remaining?s.meta:fields.error}>{remaining?"Code expires in "+expiryLabel:"Code expired. Request a new code."}</Text>
     <Button label="Verify and continue" disabled={busy||remaining===0||code.length!==6} onPress={()=>void verify()}/>
    </>}
    <Button label={seconds?"Resend in "+seconds+"s":"Resend code"} secondary disabled={busy||seconds>0} onPress={()=>void requestCode()}/>
   </>}
   {!!notice&&<Text accessibilityRole="alert" style={fields.notice}>{notice}</Text>}
   {!!error&&<Text accessibilityRole="alert" style={fields.error}>{error}</Text>}
   <Button label="Continue as guest" secondary disabled={busy} onPress={()=>{resetChallenge();router.replace("/");}}/>
  </>}
 </View></Page>;
}


const a=StyleSheet.create({
 heading:{flexDirection:"row",alignItems:"center",gap:12,flexWrap:"wrap"},
 navigation:{padding:9,gap:6},
 navItem:{minHeight:44,flexDirection:"row",alignItems:"center",gap:8,paddingHorizontal:11,paddingVertical:10,borderRadius:8,borderWidth:1,borderColor:"transparent"},
 navLabel:{color:c.muted,fontWeight:"700",fontSize:14,flexShrink:1},
 selected:{backgroundColor:c.panel2,borderColor:c.accent},
 tabs:{flexDirection:"row",gap:6},
 tab:{flex:1,minWidth:0,minHeight:44,borderWidth:1,borderColor:c.line,borderRadius:8,alignItems:"center",justifyContent:"center",paddingHorizontal:6,paddingVertical:9},
 listItem:{borderBottomWidth:1,borderColor:c.line,paddingBottom:12,gap:5},
 councilLink:{flexDirection:"row",alignItems:"center",gap:8,minHeight:44,paddingVertical:7},
 voteRow:{flexDirection:"row",alignItems:"flex-start",justifyContent:"space-between",gap:12}
});
