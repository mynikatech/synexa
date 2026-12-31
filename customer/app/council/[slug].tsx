import React,{useRef,useState} from "react";
import {ActivityIndicator,Image,Platform,Pressable,ScrollView,Share,StyleSheet,Text,View,useWindowDimensions} from "react-native";
import {useLocalSearchParams,useRouter} from "expo-router";
import {VideoView,useVideoPlayer} from "expo-video";
import {Ionicons} from "@expo/vector-icons";
import {useCatalog,publicOrigin} from "../../src/catalog";
import {Button,Page,SectionTitle,cover,s} from "../../src/ui";
import {colors as c} from "../../src/theme";
import {CouncilBookmark,CouncilEngagement} from "../../src/engagement-ui";
import {AudiencePolls} from "../../src/AudiencePolls";
import type {PublicCouncil} from "../../src/catalog-contract";

type Tab="comments"|"vote"|"details";
const tabs:{id:Tab;label:string;icon:React.ComponentProps<typeof Ionicons>["name"]}[]=[
 {id:"comments",label:"Comments",icon:"chatbubble-ellipses-outline"},
 {id:"vote",label:"Vote",icon:"bar-chart-outline"},
 {id:"details",label:"Details",icon:"reader-outline"}
];

function Player({uri,council}:{uri:string;council:PublicCouncil}){
 const player=useVideoPlayer(uri,p=>{p.loop=false;});
 const [poster,setPoster]=useState(true);
 return <View style={d.player}>
  <VideoView player={player} style={{width:"100%",height:"100%"}} nativeControls contentFit="contain" fullscreenOptions={{enable:true}}/>
  {poster&&<Pressable accessibilityRole="button" accessibilityLabel={"Play full debate: "+council.title} style={StyleSheet.absoluteFill} onPress={()=>{setPoster(false);player.play();}}>
   <Image source={cover(council)} style={d.posterImage} resizeMode="cover" accessible={false}/>
   <View style={d.playOverlay}><View style={d.playCircle}><Ionicons name="play" color="#fff" size={32}/></View></View>
  </Pressable>}
 </View>;
}
function Media({council,onDetails}:{council:PublicCouncil;onDetails:()=>void}){
 const uri=council.media.debate;
 return uri?<View style={d.mediaPanel}>
  <Player key={uri} uri={uri} council={council}/>
  <View style={d.mediaLabel}><Ionicons name="play-circle-outline" size={16} color={c.accent}/><Text style={[s.meta,{flex:1}]}>Full debate · AI-generated voices and illustrative avatars</Text></View>
 </View>:<Pressable accessibilityRole="button" accessibilityLabel="Read this text-only council" onPress={onDetails} style={d.textMedia}>
  <Image source={cover(council)} style={d.textImage} resizeMode="cover" accessible={false}/>
  <View style={{flex:1,gap:4}}><Text style={d.smallHeading}>Text-only council</Text><Text style={s.muted} numberOfLines={2}>{council.summary}</Text><Text style={d.textLink}>Read the council</Text></View>
  <Ionicons name="chevron-forward" size={18} color={c.accent}/>
 </Pressable>;
}
function Details({council}:{council:PublicCouncil}){
 const [expanded,setExpanded]=useState<Record<string,boolean>>({overview:true});
 const section=(id:string,title:string,icon:React.ComponentProps<typeof Ionicons>["name"],content:React.ReactNode)=><View key={id} style={d.detailSection}>
  <Pressable accessibilityRole="button" accessibilityState={{expanded:!!expanded[id]}} onPress={()=>setExpanded(old=>({...old,[id]:!old[id]}))} style={d.detailToggle}>
   <Ionicons name={icon} size={19} color={id==="evidence"?c.warm:c.accent}/>
   <Text style={[d.smallHeading,{flex:1}]}>{title}</Text>
   <Ionicons name={expanded[id]?"chevron-up":"chevron-down"} size={17} color={c.muted}/>
  </Pressable>
  {expanded[id]&&<View style={d.detailBody}>{content}</View>}
 </View>;
 return <View style={{gap:8}}>
  {section("overview","About this debate","document-text-outline",<><Text style={d.body}>{council.summary}</Text><Text style={d.smallHeading}>Original council question</Text><Text style={d.body}>{council.question}</Text></>)}
  {section("participants","Participant perspectives ("+council.positions.length+")","people-outline",council.positions.length===0?<Text style={s.muted}>No published participant summaries yet.</Text>:council.positions.map(p=><View key={p.alias} style={d.position}>
   <View style={d.avatar}><Text style={{color:c.accent,fontWeight:"900",fontSize:12}}>{p.alias.slice(0,2).toUpperCase()}</Text></View>
   <View style={{flex:1,minWidth:0,gap:4}}><Text style={d.smallHeading}>{p.alias}</Text><Text style={d.body}>{p.perspective}</Text></View>
  </View>))}
  {section("assessment","Moderator assessment","checkmark-done-outline",<Text style={d.body}>{council.assessment}</Text>)}
  {section("evidence","Evidence and uncertainty","information-circle-outline",<Text style={d.body}>{council.caveats}</Text>)}
 </View>;
}

function CouncilWorkspace({council,demo,onShare,shareStatus}:{council:PublicCouncil;demo:boolean;onShare:()=>void;shareStatus:string}){
 const {width,height}=useWindowDimensions();
 const split=width>=1000;
 const bounded=split&&Platform.OS==="web";
 const [tab,setTab]=useState<Tab>("comments");
 const [visited,setVisited]=useState<Record<Tab,boolean>>({comments:true,vote:false,details:false});
 const rail=useRef<ScrollView>(null);
 const select=(id:Tab)=>{if(id===tab)return;setVisited(old=>({...old,[id]:true}));setTab(id);rail.current?.scrollTo({y:0,animated:false});};
 const panel=(id:Tab,children:React.ReactNode)=>visited[id]?<View key={id} accessibilityElementsHidden={tab!==id} importantForAccessibility={tab===id?"auto":"no-hide-descendants"} style={tab!==id?{display:"none"}:{gap:10}}>{children}</View>:null;
 const content=<>
  {panel("comments",demo?<View style={d.placeholder}><Ionicons name="chatbubble-ellipses-outline" size={25} color={c.accent}/><Text style={d.smallHeading}>Council discussion</Text><Text style={s.muted}>Comments and replies are available on live councils.</Text></View>:<CouncilEngagement slug={council.slug} demo={demo}/>)}
  {panel("vote",<AudiencePolls slug={council.slug} demo={demo} compact/>)}
  {panel("details",<Details council={council}/>)}
 </>;
 return <>
  <View style={{gap:6}}>
   <Text style={s.kicker}>{council.category.toUpperCase()} · {council.language.toUpperCase()}</Text>
   <Text style={[d.title,{fontSize:split?32:width>=600?29:23,lineHeight:split?39:width>=600?36:29}]}>{council.title}</Text>
   <View style={d.metadata}>
    <Text style={s.meta}>{council.participantCount} AI participants · {council.roundCount} rounds</Text>
    <View style={d.actions}>
     <CouncilBookmark slug={council.slug} demo={demo}/>
     <Pressable accessibilityRole="button" accessibilityLabel="Share council" disabled={demo} onPress={onShare} style={[d.share,demo&&{opacity:.45}]}><Ionicons name="share-social-outline" size={18} color={c.accent}/><Text style={d.actionText}>Share</Text></Pressable>
    </View>
   </View>
   {!!shareStatus&&<Text selectable accessibilityRole="alert" style={s.meta}>{shareStatus}</Text>}
  </View>
  <View style={[d.workspace,split&&d.workspaceWide]}>
   <View style={split?{flex:1.55,minWidth:0,gap:12}:{width:"100%",gap:6}}>
    <Media council={council} onDetails={()=>select("details")}/>
    {split&&council.media.debate&&<View style={d.preview}><Text style={d.smallHeading}>About this debate</Text><Text style={s.muted} numberOfLines={3}>{council.summary}</Text><Pressable accessibilityRole="button" onPress={()=>select("details")} style={d.previewAction}><Text style={d.textLink}>Read council details</Text><Ionicons name="chevron-forward" size={15} color={c.accent}/></Pressable></View>}
   </View>
   <View style={[d.rail,split?{flex:1,minWidth:0}:{width:"100%"}]}>
    <View accessibilityRole="tablist" style={d.tabBar}>
     {tabs.map(t=><Pressable key={t.id} accessibilityRole="tab" accessibilityState={{selected:tab===t.id}} onPress={()=>select(t.id)} style={[d.tab,tab===t.id&&d.tabSelected]}><Ionicons name={t.icon} size={18} color={tab===t.id?c.accentDark:c.muted}/><Text style={[d.tabLabel,tab===t.id&&{color:c.accentDark}]}>{t.label}</Text></Pressable>)}
    </View>
    {bounded?<ScrollView ref={rail} style={{height:Math.max(360,Math.min(700,height-220))}} contentContainerStyle={d.railContent} keyboardShouldPersistTaps="handled" nestedScrollEnabled>{content}</ScrollView>:<View style={d.railContent}>{content}</View>}
   </View>
  </View>
 </>;
}

export default function CouncilDetail(){
 const {slug}=useLocalSearchParams<{slug:string}>();const {councils,loading,error,demo,refresh}=useCatalog();const router=useRouter();
 const council=councils.find(item=>item.slug===slug);
 const [shareStatus,setShareStatus]=useState("");
 async function share(item:PublicCouncil){
  const origin=publicOrigin||(Platform.OS==="web"&&typeof window!=="undefined"?window.location.origin:"");
  if(!origin||demo){setShareStatus(demo?"Sharing is disabled for demo content.":"Public website URL is not configured.");return;}
  const url=origin+"/council/"+encodeURIComponent(item.slug);
  try{
   if(Platform.OS==="web"){
    if(typeof navigator.share==="function"){await navigator.share({title:item.title,url});}
    else if(navigator.clipboard){await navigator.clipboard.writeText(url);setShareStatus("Council link copied.");}
    else setShareStatus(url);
   }else await Share.share({message:item.title+"\n"+url});
  }catch{setShareStatus(url);}
 }
 return <Page compact>
  <Pressable accessibilityRole="link" onPress={()=>router.push("/")} style={d.back}><Ionicons name="arrow-back" size={17} color={c.accent}/><Text style={d.textLink}>Explore councils</Text></Pressable>
  {loading&&!council?<ActivityIndicator color={c.accent}/>:error&&!council?<View style={d.preview}><Text style={s.muted}>{error}</Text><Button label="Try again" onPress={refresh}/></View>:!council?<View style={d.preview}><SectionTitle title="Council not found"/><Text style={s.muted}>This council may not be published.</Text><Button label="Browse councils" onPress={()=>router.push("/")}/></View>:<CouncilWorkspace key={council.slug} council={council} demo={demo} onShare={()=>void share(council)} shareStatus={shareStatus}/>}
 </Page>;
}
const d=StyleSheet.create({
 back:{flexDirection:"row",gap:6,alignItems:"center",alignSelf:"flex-start",paddingVertical:3},
 title:{color:c.ink,fontWeight:"900",letterSpacing:-.7},
 metadata:{flexDirection:"row",flexWrap:"wrap",alignItems:"center",justifyContent:"space-between",rowGap:5,columnGap:8},
 actions:{flexDirection:"row",flexWrap:"wrap",gap:6,alignItems:"center"},
 share:{minHeight:38,flexDirection:"row",gap:6,alignItems:"center",paddingVertical:7,paddingHorizontal:11,borderWidth:1,borderColor:c.line,borderRadius:8},
 actionText:{color:c.accent,fontSize:13,fontWeight:"700"},
 workspace:{gap:12},workspaceWide:{flexDirection:"row",alignItems:"flex-start",gap:18},
 player:{width:"100%",aspectRatio:16/9,backgroundColor:"#000",borderRadius:12,overflow:"hidden"},
 posterImage:{position:"absolute",width:"100%",height:"100%"},
 playOverlay:{...StyleSheet.absoluteFillObject,alignItems:"center",justifyContent:"center",backgroundColor:"#07151C24"},
 playCircle:{width:62,height:62,borderRadius:31,alignItems:"center",justifyContent:"center",backgroundColor:"#07151CD9",borderWidth:1,borderColor:"#FFFFFFB0"},
 mediaPanel:{gap:5},mediaLabel:{flexDirection:"row",alignItems:"center",gap:5},
 textMedia:{borderWidth:1,borderColor:c.line,borderRadius:12,backgroundColor:c.panel,flexDirection:"row",alignItems:"center",padding:10,gap:10},
 textImage:{width:94,height:72,borderRadius:7},
 preview:{borderColor:c.line,borderWidth:1,borderRadius:12,backgroundColor:c.panel,padding:14,gap:8},
 previewAction:{flexDirection:"row",alignItems:"center",gap:3,alignSelf:"flex-start",paddingVertical:6},
 textLink:{color:c.accent,fontWeight:"700",fontSize:13},
 rail:{backgroundColor:c.panel,borderColor:c.line,borderWidth:1,borderRadius:13,overflow:"hidden"},
 tabBar:{flexDirection:"row",padding:6,gap:4,borderBottomWidth:1,borderColor:c.line,backgroundColor:c.panel2},
 tab:{flex:1,minWidth:0,minHeight:42,paddingHorizontal:3,paddingVertical:7,flexDirection:"row",alignItems:"center",justifyContent:"center",gap:5,borderRadius:8},
 tabSelected:{backgroundColor:c.accent},
 tabLabel:{fontSize:13,color:c.ink,fontWeight:"800"},
 railContent:{padding:12,gap:10},placeholder:{alignItems:"flex-start",gap:7,paddingVertical:12},
 smallHeading:{color:c.ink,fontSize:15,fontWeight:"800"},
 body:{color:c.ink,fontSize:14,lineHeight:22},
 detailSection:{borderWidth:1,borderColor:c.line,borderRadius:9,overflow:"hidden",backgroundColor:c.bg},
 detailToggle:{flexDirection:"row",alignItems:"center",gap:8,minHeight:48,paddingHorizontal:11,paddingVertical:8},
 detailBody:{borderTopWidth:1,borderColor:c.line,padding:12,gap:9},
 position:{flexDirection:"row",gap:9,alignItems:"flex-start",paddingVertical:8,borderBottomWidth:1,borderColor:c.line},
 avatar:{width:33,height:33,borderRadius:17,alignItems:"center",justifyContent:"center",backgroundColor:c.panel2}
});
