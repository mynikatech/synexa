import React,{useEffect,useState} from "react";
import {Text,TextInput,Pressable,View} from "react-native";
import {useRouter} from "expo-router";
import {Button,Page,SectionTitle,s} from "../src/ui";
import {colors as c} from "../src/theme";
import {fields} from "../src/engagement-ui";
import {customerRequest,ensureGuestBrowser,useSession} from "../src/session";
const options=[["world-affairs","World affairs"],["science-technology","Science & technology"],["society","Society"],["economy","Economy"],["sport","Sport"],["education","Education"]];
type Topic={id:string;question:string;category:string;votes:number;voted:boolean;followed:boolean};
export default function Topics(){
 const {user}=useSession(),router=useRouter();
 const [topics,setTopics]=useState<Topic[]>([]),[question,setQuestion]=useState(""),[context,setContext]=useState(""),[category,setCategory]=useState(options[0][0]),[busy,setBusy]=useState(false),[ready,setReady]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 async function load(){await ensureGuestBrowser().catch(()=>{});setTopics((await customerRequest<{topics:Topic[]}>("engagement/topics")).topics);setReady(true);}
 useEffect(()=>{setReady(false);void load().catch(()=>setError("Could not load upcoming topics."));},[user]);
 async function action(fn:()=>Promise<void>){if(busy)return;setBusy(true);setError("");setNotice("");try{await fn();}catch(e){setError(e instanceof Error?e.message:"Request failed.");}finally{setBusy(false);}}
 return <Page><View style={fields.panel}><SectionTitle title="Upcoming councils"/><Text style={s.muted}>Help decide what the AI Council debates next. No account required to vote or suggest a topic.</Text>
 {topics.length?topics.map(t=><View key={t.id} style={[fields.panel,{backgroundColor:c.panel2}]}><Text style={fields.label}>{t.question}</Text><Text style={s.meta}>{t.category} · {t.votes} votes</Text><Button label={t.voted?"Remove my vote":"Vote for this topic"} secondary={t.voted} disabled={busy||!ready} onPress={()=>void action(async()=>{await customerRequest("engagement/topic-vote",{id:t.id,voted:!t.voted});await load();})}/><Button label={user?(t.followed?"Unfollow topic":"Follow topic"):"Join to follow topic"} secondary disabled={busy} onPress={()=>user?void action(async()=>{await customerRequest("engagement/topic-follow",{id:t.id,followed:!t.followed});await load();}):router.push("/account")}/></View>):<Text style={s.muted}>No approved upcoming topics yet. Suggest one below.</Text>}
 </View><View style={fields.panel}><SectionTitle title="Suggest a council topic"/><Text style={fields.label}>Question</Text><TextInput accessibilityLabel="Council question" value={question} onChangeText={setQuestion} multiline maxLength={300} style={fields.input}/><Text style={fields.label}>Category</Text><View style={{flexDirection:"row",flexWrap:"wrap",gap:8}}>{options.map(([key,label])=><Pressable accessibilityRole="radio" accessibilityState={{checked:category===key}} key={key} onPress={()=>setCategory(key)} style={{borderColor:c.line,borderWidth:1,borderRadius:30,padding:9,backgroundColor:category===key?c.accent:c.panel2}}><Text style={{color:category===key?c.accentDark:c.ink}}>{label}</Text></Pressable>)}</View><Text style={fields.label}>Why should we discuss this? (Optional)</Text><TextInput accessibilityLabel="Topic background" style={[fields.input,{minHeight:80}]} value={context} onChangeText={setContext} multiline maxLength={2000}/><Button label="Submit suggestion" disabled={busy||!ready||question.trim().length<10} onPress={()=>void action(async()=>{await customerRequest("engagement/topics",{category,question,context});setQuestion("");setContext("");setNotice("Thanks! Your topic is awaiting review.");})}/>
 {!!notice&&<Text style={fields.notice}>{notice}</Text>}{!!error&&<Text accessibilityRole="alert" style={fields.error}>{error}</Text>}
 </View></Page>;
}
