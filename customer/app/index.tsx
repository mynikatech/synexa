import React,{useMemo,useState} from "react";
import {ActivityIndicator,Image,Pressable,StyleSheet,Text,TextInput,View,useWindowDimensions} from "react-native";
import {useRouter} from "expo-router";
import {Ionicons} from "@expo/vector-icons";
import {useCatalog} from "../src/catalog";
import {categories,type Category} from "../src/catalog-contract";
import {matchesCouncil,latestCouncils} from "../src/discovery";
import {Button,CouncilCard,Page,SectionTitle,s,studioImage,cover} from "../src/ui";
import {colors as c} from "../src/theme";
export default function Home(){
  const {councils,loading,error,refresh}=useCatalog();const {width}=useWindowDimensions();const router=useRouter();
  const [search,setSearch]=useState("");const [category,setCategory]=useState<Category|"All">("All");
  const ordered=useMemo(()=>latestCouncils(councils),[councils]);
  const featured=ordered.find(x=>x.featured)||ordered[0];
  const filtered=useMemo(()=>ordered.filter(x=>(category==="All"||x.category===category)&&matchesCouncil(x,search)),[ordered,category,search]);
  const wide=width>=820;const cols=width>=1050?3:width>=650?2:1;
  const openFeatured=()=>{if(featured)router.push({pathname:"/council/[slug]",params:{slug:featured.slug}});};
  return <Page>
    <View style={h.intro}><Text style={[h.headline,{fontSize:wide?32:25}]}>One question. Many AI minds.</Text><Text style={s.muted}>Watch independent AI debates. Compare the reasoning. Form your own verdict.</Text></View>
    {featured&&!loading&&!error?<View style={[h.feature,wide&&h.featureWide]}>
      <Pressable accessibilityRole="link" accessibilityLabel={"Explore "+featured.title} onPress={openFeatured} style={[h.featureArt,wide&&{flex:1.35}]}>
        <Image source={cover(featured)} style={h.featureImage} resizeMode="cover" accessible={false}/>
        {featured.media.debate&&<View style={h.playCircle}><Ionicons name="play" size={28} color="#fff"/></View>}
      </Pressable>
      <View style={[h.featureCopy,wide&&{flex:1}]}>
        <Text style={s.kicker}>{featured.featured?"FEATURED COUNCIL":"LATEST COUNCIL"} · {featured.category.toUpperCase()}</Text>
        <Text style={[h.featureTitle,{fontSize:wide?33:25}]}>{featured.title}</Text>
        <Text numberOfLines={3} style={[s.muted,{fontSize:15,lineHeight:23}]}>{featured.summary}</Text>
        <View style={h.featureMeta}><Text style={s.meta}>{featured.participantCount} AI participants · {featured.roundCount} rounds</Text><Button label={featured.media.debate?"Watch debate":"Explore council"} icon={featured.media.debate?"play-circle-outline":"arrow-forward"} onPress={openFeatured}/></View>
      </View>
    </View>:!loading&&!error&&!councils.length?<View style={[h.feature,wide&&h.featureWide]}><Image source={studioImage} style={[h.featureImage,wide&&{flex:1}]} resizeMode="cover" accessible={false}/><View style={[h.featureCopy,wide&&{flex:1}]}><Text style={h.featureTitle}>Explore the AI Council</Text><Text style={s.muted}>New debates will appear after editorial review.</Text><Button label="How Synexa works" secondary icon="arrow-forward" onPress={()=>router.push("/about")}/></View></View>:null}
    <View style={{gap:12}}>
      <SectionTitle title="Explore councils"/>
      <View style={h.search}><Ionicons name="search-outline" size={21} color={c.muted}/><TextInput accessibilityLabel="Search councils" value={search} onChangeText={setSearch} placeholder="Search topics, keywords or languages" placeholderTextColor="#869BA4" style={h.searchInput}/>{search.length>0&&<Pressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={()=>setSearch("")}><Ionicons name="close-circle" size={21} color={c.muted}/></Pressable>}</View>
      <View style={h.filters}>{(["All",...categories] as const).map(item=><Pressable key={item} accessibilityRole="button" accessibilityState={{selected:category===item}} onPress={()=>setCategory(item)} style={[h.filter,category===item&&h.selected]}><Text style={{color:category===item?c.accentDark:c.muted,fontWeight:"700",fontSize:12}}>{item}</Text></Pressable>)}</View>
    </View>
    {loading?<ActivityIndicator color={c.accent} size="large"/>:error?<View style={h.empty}><Text style={s.muted}>{error}</Text><Button label="Try again" onPress={refresh} secondary/></View>:filtered.length===0?<View style={h.empty}><Text style={s.sectionTitle}>{councils.length?"No matching councils":"No councils published yet"}</Text><Text style={s.muted}>{councils.length?"Try another search or category.":"New debates will appear here after editorial review."}</Text>{councils.length>0&&<Button label="Clear filters" onPress={()=>{setSearch("");setCategory("All");}} secondary/>}</View>:<View style={{gap:12}}><Text style={[s.meta,{fontWeight:"700"}]}>{search.trim()||category!=="All"?filtered.length+" matching "+(filtered.length===1?"council":"councils"):"Latest published councils"}</Text><View style={{flexDirection:"row",flexWrap:"wrap",gap:14}}>{filtered.map(item=><View key={item.slug} style={{width:cols===1?"100%":cols===2?"48.8%":"32.3%"}}><CouncilCard council={item}/></View>)}</View></View>}
  </Page>;
}
const h=StyleSheet.create({
 intro:{gap:5},headline:{fontWeight:"900",letterSpacing:-.9,color:c.ink},feature:{backgroundColor:c.panel,borderColor:c.line,borderWidth:1,borderRadius:14,overflow:"hidden"},featureWide:{flexDirection:"row",alignItems:"center"},featureCopy:{padding:20,gap:11,justifyContent:"center",minWidth:0},featureTitle:{fontWeight:"900",letterSpacing:-.6,color:c.ink,fontSize:28},featureArt:{overflow:"hidden",backgroundColor:c.panel2,position:"relative"},featureImage:{width:"100%",aspectRatio:16/9,backgroundColor:c.panel2},playCircle:{position:"absolute",left:"50%",top:"50%",transform:[{translateX:-27},{translateY:-27}],width:54,height:54,borderRadius:27,backgroundColor:"#06131BE0",borderWidth:1,borderColor:"#FFFFFFB0",alignItems:"center",justifyContent:"center"},featureMeta:{gap:8,alignItems:"flex-start"},search:{flexDirection:"row",alignItems:"center",borderWidth:1,borderColor:c.line,borderRadius:9,backgroundColor:c.panel,paddingHorizontal:13,gap:10},searchInput:{flex:1,color:c.ink,paddingVertical:13,fontSize:15,minWidth:0},filters:{flexDirection:"row",flexWrap:"wrap",gap:8},filter:{borderWidth:1,borderColor:c.line,borderRadius:30,paddingHorizontal:14,paddingVertical:9},selected:{backgroundColor:c.accent,borderColor:c.accent},empty:{gap:12,alignItems:"flex-start",padding:24,borderWidth:1,borderColor:c.line,borderRadius:12,backgroundColor:c.panel}
});
