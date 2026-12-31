import React,{useCallback,useEffect,useRef,useState} from "react";
import {ActivityIndicator,Pressable,StyleSheet,Text,View,useWindowDimensions} from "react-native";
import {useRouter} from "expo-router";
import {ensureGuestBrowser,useSession} from "./session";
import {Ionicons} from "@expo/vector-icons";
import {API} from "./catalog";
import {Button,SectionTitle,s} from "./ui";
import {colors as c} from "./theme";
import type {AudiencePolls as PollData,AudienceBallot,BallotType} from "./poll-contract";

const question:Record<BallotType,string>={assessment:"Do you agree with the moderator's assessment?",participant:"Which AI participant made the most convincing argument?"};
function Ballot({ballot,onVote,busy}:{ballot:AudienceBallot;onVote:(option:string)=>void;busy:boolean}){
 const [choice,setChoice]=useState<string|null>(ballot.selected);
 useEffect(()=>setChoice(ballot.selected),[ballot.selected,ballot.type]);
 const voted=ballot.selected!==null;
 return <View style={p.ballot}>
  <Text style={p.question}>{question[ballot.type]}</Text>
  {ballot.options.map(option=>{
   const chosen=choice===option.key;
   const percent=voted&&ballot.total?Math.round((option.count??0)*100/ballot.total):0;
   return <Pressable key={option.key} accessibilityRole="radio" accessibilityState={{checked:chosen,disabled:busy}} disabled={busy} onPress={()=>setChoice(option.key)} style={[p.option,chosen&&p.chosen]}>
    {voted&&<View pointerEvents="none" style={[p.fill,{width:(percent+"%") as `${number}%`}]}/>}
    <View style={p.optionRow}><Ionicons name={chosen?"radio-button-on":"radio-button-off"} size={21} color={chosen?c.accent:c.muted}/><Text style={p.optionText}>{option.label}{voted&&ballot.selected===option.key?" · Your vote":""}</Text>{voted&&<Text style={p.percent}>{percent}%</Text>}</View>
   </Pressable>;
  })}
  {voted&&<Text style={s.meta}>{ballot.total??0} {(ballot.total??0)===1?"vote":"votes"} · Synexa audience poll</Text>}
  <Button label={voted?"Update my vote":"Cast my vote"} icon={voted?"refresh-outline":"checkmark-circle-outline"} disabled={busy||!choice||choice===ballot.selected} onPress={()=>{if(choice)onVote(choice);}}/>
 </View>;
}

export function AudiencePolls({slug,demo,compact=false}:{slug:string;demo:boolean;compact?:boolean}){
 const {width}=useWindowDimensions();const {user}=useSession();const router=useRouter();
 const [active,setActive]=useState<BallotType>("assessment");
 const [polls,setPolls]=useState<PollData|null>(null);
 const [loading,setLoading]=useState(!demo);
 const [busy,setBusy]=useState<BallotType|null>(null);
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const pending=useRef(false);
 const writing=useRef(false);
 const alive=useRef(false);
 const generation=useRef(0);
 const controller=useRef<AbortController|null>(null);
 const endpoint=API+"/api/v1/councils/"+encodeURIComponent(slug)+"/polls";
 const refresh=useCallback(async(quiet=false)=>{
  if(demo||!API||!alive.current||pending.current)return;
  pending.current=true;
  const id=++generation.current;
  const signal=new AbortController();controller.current=signal;
  const timeout=setTimeout(()=>signal.abort(),10000);
  if(!quiet){setLoading(true);setError("");}
  try{
   await ensureGuestBrowser().catch(()=>{});
   const r=await fetch(endpoint,{credentials:"include",headers:{Accept:"application/json"},signal:signal.signal});
   const data=await r.json();if(!r.ok)throw new Error(data.error||"Could not load voting.");
   if(alive.current&&generation.current===id){setPolls(data);setError("");}
  }catch(e){if(alive.current&&generation.current===id&&!quiet)setError(e instanceof Error?e.message:"Could not load voting.");}
  finally{clearTimeout(timeout);if(generation.current===id){pending.current=false;if(alive.current)setLoading(false);}}
 },[demo,endpoint]);
 useEffect(()=>{
  alive.current=true;
  if(!demo&&!API){setLoading(false);setError("Audience voting is not configured.");}
  else void refresh();
  return()=>{alive.current=false;generation.current++;pending.current=false;writing.current=false;controller.current?.abort();};
 },[demo,refresh,user?.user_id]);
 const selectedType=polls?.ballots.some(b=>b.type===active)?active:polls?.ballots[0]?.type;
 const hasVote=polls?.ballots.some(b=>!!b.selected)??false;
 useEffect(()=>{
  if(!hasVote||demo)return;
  const timer=setInterval(()=>void refresh(true),20000);
  return()=>clearInterval(timer);
 },[hasVote,demo,refresh]);

 async function vote(ballotType:BallotType,optionKey:string){
  if(!polls||demo||!API||writing.current||!alive.current)return;
  if(pending.current)controller.current?.abort();
  pending.current=true;writing.current=true;
  const id=++generation.current,signal=new AbortController();controller.current=signal;
  const timeout=setTimeout(()=>signal.abort(),10000);
  setBusy(ballotType);setError("");setNotice("");
  try{
   const r=await fetch(endpoint,{method:"POST",credentials:"include",headers:{"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({revision:polls.revision,ballotType,optionKey}),signal:signal.signal});
   const data=await r.json();if(!r.ok)throw new Error(data.error||"Vote could not be saved.");
   if(alive.current&&generation.current===id){setPolls(data);setNotice("Your vote has been counted.");}
  }catch(e){if(alive.current&&generation.current===id)setError(e instanceof Error?e.message:"Vote could not be saved. Try again.");}
  finally{clearTimeout(timeout);if(generation.current===id){pending.current=false;writing.current=false;if(alive.current){setBusy(null);setLoading(false);}}}
 }
 if(demo)return <View style={p.panel}><SectionTitle title="Cast your verdict"/><Text style={s.muted}>Voting is available for live published councils.</Text></View>;
 return <View style={compact?{gap:12}:p.panel}>
  <View style={p.header}><View style={{flex:1,gap:4}}>{!compact&&<SectionTitle title="Cast your verdict"/>}<Text style={s.meta}>Audience polls · No account needed</Text></View>
   <Pressable accessibilityRole="button" accessibilityLabel="Refresh poll results" disabled={!!busy||loading} onPress={()=>void refresh()} style={{padding:9}}><Ionicons name="refresh" size={23} color={c.accent}/></Pressable></View>
  {!!error&&<View style={p.error}><Text accessibilityRole="alert" style={{color:c.warm}}>{error}</Text><Button label="Refresh polls" secondary onPress={()=>void refresh()} disabled={!!busy||loading}/></View>}
  {loading&&!polls?<ActivityIndicator color={c.accent}/>:polls?<View style={[p.ballots,!compact&&width>=900&&{flexDirection:"row",alignItems:"flex-start"}]}>{compact&&polls.ballots.length>1&&<View accessibilityRole="tablist" style={{flexDirection:"row",gap:4}}>{polls.ballots.map(b=><Pressable key={b.type} accessibilityRole="tab" accessibilityState={{selected:selectedType===b.type}} onPress={()=>setActive(b.type)} style={[p.subTab,selectedType===b.type&&{borderColor:c.accent}]}><Text style={{color:selectedType===b.type?c.accent:c.muted,fontSize:13,fontWeight:"700"}}>{b.type==="assessment"?"Assessment":"AI participant"}{b.selected?" ✓":""}</Text></Pressable>)}</View>}{polls.ballots.map(ballot=><View key={polls.revision+":"+ballot.type} style={compact?selectedType!==ballot.type?{display:"none"}:{}:width>=900?{flex:1,minWidth:0}:{}}><Ballot ballot={ballot} busy={!!busy||loading} onVote={option=>void vote(ballot.type,option)}/></View>)}</View>:null}
  {!!notice&&<Text accessibilityRole="alert" style={{color:c.accent,fontWeight:"700"}}>{notice}</Text>}
  {hasVote&&!user&&<View style={p.ballot}><Text style={s.muted}>Join to keep your voting history, save councils and follow future topics. Registration is optional.</Text><Button label="Join Synexa" onPress={()=>router.push("/account")}/></View>}
  <Text style={s.meta}>Results appear after you vote in each poll. You can update your choice. Audience polls are informal and are not representative surveys. Voting uses a browser cookie.</Text>
 </View>;
}
const p=StyleSheet.create({
 panel:{borderWidth:1,borderColor:c.line,borderRadius:13,padding:16,gap:16,backgroundColor:c.panel},
 subTab:{flex:1,borderWidth:1,borderColor:c.line,borderRadius:7,minHeight:39,alignItems:"center",justifyContent:"center",paddingHorizontal:5},
 header:{flexDirection:"row",alignItems:"center",gap:8},
 ballots:{gap:14},ballot:{borderWidth:1,borderColor:c.line,borderRadius:10,padding:13,gap:9,backgroundColor:c.panel2},
 question:{fontSize:17,fontWeight:"800",color:c.ink,lineHeight:23,marginBottom:3},
 option:{position:"relative",overflow:"hidden",minHeight:47,borderWidth:1,borderColor:c.line,borderRadius:8,backgroundColor:c.panel},
 chosen:{borderColor:c.accent},fill:{position:"absolute",top:0,bottom:0,left:0,backgroundColor:"#20675C55"},
 optionRow:{flexDirection:"row",alignItems:"center",padding:11,gap:8},optionText:{color:c.ink,fontWeight:"600",flex:1},percent:{fontWeight:"800",color:c.accent},error:{gap:8,padding:10,borderRadius:8,borderWidth:1,borderColor:c.warm}
});
