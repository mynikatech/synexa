import React,{useEffect,useRef,useState} from "react";
import {ActivityIndicator,Platform,Pressable,Text,TextInput,View} from "react-native";
import {Ionicons} from "@expo/vector-icons";
import {Link,Redirect,useLocalSearchParams,useRouter} from "expo-router";
import {Button,Page,SectionTitle,s} from "../src/ui";
import {colors as c} from "../src/theme";
import {fields} from "../src/engagement-ui";
import {customerRequest,useSession} from "../src/session";

export default function Account(){
 const {user,loading,refresh,signOut}=useSession(),router=useRouter();
 const q=useLocalSearchParams<{error?:string;login?:string}>();
 const [config,setConfig]=useState({email:false,google:false}),[email,setEmail]=useState(""),[name,setName]=useState(""),[language,setLanguage]=useState("English"),[code,setCode]=useState(""),[challenge,setChallenge]=useState(""),[consent,setConsent]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState(""),[resendAt,setResendAt]=useState(0),[expiresAt,setExpiresAt]=useState(0),[now,setNow]=useState(Date.now());
 const [configLoading,setConfigLoading]=useState(true),[configError,setConfigError]=useState(""),[profileRequired,setProfileRequired]=useState(false);
 const [googleConsent,setGoogleConsent]=useState(false);
 const actionLock=useRef(false);
 const [saved,setSaved]=useState<{slug:string;title:string}[]>([]);
 const [moderator,setModerator]=useState(false);
 const [votes,setVotes]=useState<{slug:string;title:string;revision:number;ballot_type:string;choice:string;current_revision:boolean}[]>([]);
 const [followed,setFollowed]=useState<{id:string;question:string;category:string}[]>([]);
 const [activityError,setActivityError]=useState("");
 async function loadConfig(){
  setConfigLoading(true);setConfigError("");
  try{setConfig(await customerRequest<typeof config>("auth/config"));}
  catch{setConfigError("Could not load sign-in options. Try again.");}
  finally{setConfigLoading(false);}
 }
 useEffect(()=>{void loadConfig();},[]);
 useEffect(()=>{
  setSaved([]);setVotes([]);setFollowed([]);setModerator(false);setActivityError("");
  if(!user||q.login==="google")return;
  let active=true;setName(user.display_name);setLanguage(user.preferred_language);
  void Promise.all([
   customerRequest<{bookmarks:typeof saved}>("engagement/bookmarks"),
   customerRequest<{votes:typeof votes}>("engagement/voting-history"),
   customerRequest<{topics:typeof followed}>("engagement/followed-topics")
  ]).then(([b,v,f])=>{if(active){setSaved(b.bookmarks);setVotes(v.votes);setFollowed(f.topics);}}).catch(()=>{if(active)setActivityError("Could not load your activity. Refresh this page to retry.");});
  void customerRequest("engagement/moderation").then(()=>{if(active)setModerator(true);}).catch(()=>{});
  return()=>{active=false;};
 },[user,q.login]);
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
 return <Page><View style={[fields.panel,{width:"100%",maxWidth:570,alignSelf:"center"}]}>
  <SectionTitle title={user?"My account":profileRequired?"Complete your profile":challenge?"Verify your email":"Join Synexa"}/>
  {loading?<ActivityIndicator color={c.accent}/>:user?<><Text style={s.muted}>{user.email}</Text>
   <Text style={fields.label}>Display name</Text><TextInput accessibilityLabel="Display name" value={name} onChangeText={setName} maxLength={80} style={fields.input}/>
   <Text style={fields.label}>Preferred language</Text><TextInput accessibilityLabel="Preferred language" value={language} onChangeText={setLanguage} maxLength={40} style={fields.input}/>
   <Button label="Save profile" disabled={busy||!name.trim()||!language.trim()} onPress={()=>void action(async()=>{await customerRequest("auth/profile",{displayName:name,language});await refresh();setNotice("Profile saved.");})}/>
   <SectionTitle title="Saved councils"/>{saved.length?saved.map(item=><Button key={item.slug} label={item.title} secondary onPress={()=>router.push({pathname:"/council/[slug]",params:{slug:item.slug}})}/>):<Text style={s.muted}>No saved councils yet.</Text>}
   <SectionTitle title="My council votes"/>
   {votes.length?votes.map(v=><View key={v.slug+":"+v.revision+":"+v.ballot_type} style={{gap:5}}>
    <Button label={v.title} secondary onPress={()=>router.push({pathname:"/council/[slug]",params:{slug:v.slug}})}/>
    <Text style={s.muted}>{v.ballot_type==="assessment"?"Moderator assessment":"Most convincing participant"}: {v.choice}{!v.current_revision?" (previous revision "+v.revision+")":""}</Text>
   </View>):<Text style={s.muted}>No council votes yet.</Text>}
   <SectionTitle title="Followed topics"/>
   {followed.length?followed.map(t=><View key={t.id} style={{gap:4}}><Text style={fields.label}>{t.question}</Text><Text style={s.meta}>{t.category}</Text></View>):<Text style={s.muted}>No followed topics yet.</Text>}
   {!!activityError&&<Text accessibilityRole="alert" style={fields.error}>{activityError}</Text>}
   <Button label="Browse upcoming topics" secondary onPress={()=>router.push("/topics")}/>
   <Button label="Suggest a council topic" secondary onPress={()=>router.push("/topics")}/>
   {moderator&&<Button label="Moderation queue" secondary onPress={()=>router.push("/moderation")}/>}
   <Button label="Sign out" secondary disabled={busy} onPress={()=>void action(async()=>{await signOut();resetChallenge();setGoogleConsent(false);router.replace("/");})}/>
  </>:<>
   {!challenge&&<>
    <Text style={s.muted}>Keep your voting history, save councils and follow topics. Regular council updates are planned. Registration is optional; you can still vote, comment and suggest topics as a guest.</Text>
    {q.error==="google"&&<Text accessibilityRole="alert" style={fields.error}>Google sign-in could not be completed. If you registered with email first, continue with email.</Text>}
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
  {user&&!!notice&&<Text accessibilityRole="alert" style={fields.notice}>{notice}</Text>}{user&&!!error&&<Text accessibilityRole="alert" style={fields.error}>{error}</Text>}
 </View></Page>;
}
