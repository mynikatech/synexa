import React from "react";
import {Image,ImageSourcePropType,Platform,Pressable,ScrollView,StyleSheet,Text,View,useWindowDimensions} from "react-native";
import {Link,usePathname} from "expo-router";
import {SafeAreaView} from "react-native-safe-area-context";
import {Ionicons} from "@expo/vector-icons";
import {colors as c} from "./theme";
import {useSession} from "./session";
import {useCatalog} from "./catalog";
import type {PublicCouncil} from "./catalog-contract";
const assets:Record<PublicCouncil["artwork"],ImageSourcePropType>={council:require("../assets/council.jpg"),sport:require("../assets/sport.jpg"),education:require("../assets/education.jpg"),technology:require("../assets/technology.jpg")};
export const studioImage=assets.council;
export function cover(council:PublicCouncil):ImageSourcePropType{return council.coverUrl?{uri:council.coverUrl}:assets[council.artwork];}
export function Brand(){return <Link href="/" asChild><Pressable accessibilityRole="link" style={s.brand}><View style={s.brandMark}><Ionicons name="git-network-outline" color={c.accent} size={24}/></View><View><Text style={s.brandTitle}>SYNEXA</Text><Text style={s.brandSmall}>BY MYNIKA TECH</Text></View></Pressable></Link>;}
export function Page({children,compact=false}:{children:React.ReactNode;compact?:boolean}){
  const {width}=useWindowDimensions();const wide=width>=820;const {demo}=useCatalog();const path=usePathname();const {user}=useSession();
  return <SafeAreaView style={s.safe} edges={["top","left","right","bottom"]}>
    <View style={s.header}><View style={[s.headerInner,compact&&{paddingVertical:10},width<380&&{paddingHorizontal:12,gap:6}]}><Brand/><View style={[s.nav,width<480&&{gap:4}]}>
      <Link href="/" asChild><Pressable accessibilityRole="link" style={s.navButton}><Ionicons name="compass-outline" size={20} color={path==="/"?c.accent:c.muted}/>{wide&&<Text style={[s.navText,path==="/"&&{color:c.accent}]}>Explore</Text>}</Pressable></Link>
      <Link href="/about" asChild><Pressable accessibilityRole="link" style={s.navButton}><Ionicons name="information-circle-outline" size={21} color={path==="/about"?c.accent:c.muted}/>{wide&&<Text style={s.navText}>How it works</Text>}</Pressable></Link>
      <Link href="/topics" asChild><Pressable accessibilityRole="link" accessibilityLabel="Upcoming councils" style={s.navButton}><Ionicons name="bulb-outline" size={21} color={path==="/topics"?c.accent:c.muted}/>{wide&&<Text style={s.navText}>Topics</Text>}</Pressable></Link>
      {user&&<Link href="/notifications" asChild><Pressable accessibilityRole="link" accessibilityLabel="Notifications" style={s.navButton}><Ionicons name="notifications-outline" size={21} color={path==="/notifications"?c.accent:c.muted}/>{wide&&<Text style={s.navText}>Notifications</Text>}</Pressable></Link>}
      <Link href="/account" asChild><Pressable accessibilityRole="link" accessibilityLabel={user?"My account":"Join Synexa"} style={s.navButton}><Ionicons name="person-circle-outline" size={23} color={c.accent}/>{wide&&<Text style={[s.navText,{color:c.accent}]}>{user?"My account":"Join Synexa"}</Text>}</Pressable></Link>
    </View></View></View>
    <ScrollView contentContainerStyle={{flexGrow:1}} keyboardShouldPersistTaps="handled">
      <View style={[s.main,{paddingHorizontal:wide?32:14,gap:compact?12:wide?24:17,paddingTop:compact?12:wide?24:16}]}>
        {demo&&<View style={s.demo}><Ionicons name="flask-outline" size={17} color={c.warm}/><Text style={s.demoText}>Local preview · illustrative content, not a live publication</Text></View>}
        {children}
        <View style={s.footer}><Text style={s.muted}>SYNEXA · A Mynika Tech product</Text><Link href="/privacy" style={{color:c.accent,fontSize:12}}>Terms, privacy & community guidelines</Link><Text style={s.footerCopy}>AI perspectives are not verified facts. Think critically.</Text></View>
      </View>
    </ScrollView>
  </SafeAreaView>;
}
export function Button({label,onPress,secondary=false,icon,disabled=false}:{label:string;onPress:()=>void;secondary?:boolean;icon?:React.ComponentProps<typeof Ionicons>["name"];disabled?:boolean}){
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={({pressed})=>[s.button,secondary&&s.secondary,disabled&&{opacity:.45},pressed&&{opacity:.78}]}>{icon&&<Ionicons name={icon} size={19} color={secondary?c.accent:c.accentDark}/>}<Text style={[s.buttonText,secondary&&{color:c.accent}]}>{label}</Text></Pressable>;
}
export function SectionTitle({title,caption}:{title:string;caption?:string}){return <View style={{gap:5}}><Text style={s.sectionTitle}>{title}</Text>{caption&&<Text style={s.muted}>{caption}</Text>}</View>;}
export function CouncilCard({council}:{council:PublicCouncil}){
  return <Link href={{pathname:"/council/[slug]",params:{slug:council.slug}}} asChild><Pressable accessibilityRole="link" style={({pressed})=>[s.card,pressed&&{opacity:.8}]}>
    <View style={{position:"relative"}}><Image source={cover(council)} style={s.cardImage} resizeMode="cover" accessible={false}/>{council.media.debate&&<View style={s.cardPlay}><Ionicons name="play" color="#fff" size={18}/></View>}</View>
    <View style={s.cardBody}><Text style={s.kicker}>{council.category.toUpperCase()}</Text><Text style={s.cardTitle}>{council.title}</Text><Text numberOfLines={3} style={s.muted}>{council.summary}</Text>
    <View style={s.cardFoot}><Text style={s.meta}>{council.participantCount} AI participants · {council.roundCount} rounds</Text><Ionicons name="arrow-forward" color={c.accent} size={20}/></View></View>
  </Pressable></Link>;
}
export const s=StyleSheet.create({
 safe:{flex:1,backgroundColor:c.bg},header:{borderBottomWidth:1,borderColor:c.line,backgroundColor:c.bg},headerInner:{width:"100%",maxWidth:1260,alignSelf:"center",flexDirection:"row",justifyContent:"space-between",alignItems:"center",paddingHorizontal:20,paddingVertical:16,gap:12},
 brand:{flexDirection:"row",gap:10,alignItems:"center"},brandMark:{borderWidth:1,borderColor:c.line,padding:8,borderRadius:11,backgroundColor:c.panel},brandTitle:{color:c.ink,fontWeight:"900",fontSize:21,letterSpacing:2},brandSmall:{fontSize:9,color:c.muted,letterSpacing:1.2,fontWeight:"600"},nav:{flexDirection:"row",alignItems:"center",gap:12},navButton:{flexDirection:"row",alignItems:"center",gap:6,paddingVertical:6},navText:{color:c.muted,fontWeight:"600",fontSize:13},
 main:{maxWidth:1260,width:"100%",alignSelf:"center",paddingTop:24,paddingBottom:24,gap:24},demo:{flexDirection:"row",alignItems:"center",gap:8,padding:11,borderWidth:1,borderColor:"#7A633F",backgroundColor:"#251F19",borderRadius:8},demoText:{color:c.warm,fontSize:12,flex:1},footer:{borderTopWidth:1,borderColor:c.line,paddingTop:20,marginTop:18,gap:4},footerCopy:{color:c.muted,fontSize:12},
 kicker:{color:c.accent,fontWeight:"700",letterSpacing:1.1,fontSize:11},sectionTitle:{color:c.ink,fontWeight:"800",fontSize:26,letterSpacing:-.6},muted:{color:c.muted,fontSize:14,lineHeight:21},meta:{color:c.muted,fontSize:12,lineHeight:18},button:{flexDirection:"row",gap:8,alignItems:"center",justifyContent:"center",paddingHorizontal:19,paddingVertical:14,borderRadius:8,backgroundColor:c.accent,borderWidth:1,borderColor:c.accent,minHeight:46},buttonText:{fontSize:14,fontWeight:"800",color:c.accentDark},secondary:{backgroundColor:"transparent",borderColor:c.line},
 card:{backgroundColor:c.panel,borderWidth:1,borderColor:c.line,borderRadius:12,overflow:"hidden",flex:1},cardImage:{width:"100%",aspectRatio:16/9,backgroundColor:c.panel2},cardPlay:{position:"absolute",right:10,bottom:10,padding:9,borderRadius:22,backgroundColor:"#06131BE0"},cardBody:{padding:16,gap:10,flex:1},cardTitle:{color:c.ink,fontSize:20,lineHeight:25,fontWeight:"800"},cardFoot:{flexDirection:"row",justifyContent:"space-between",alignItems:"center",gap:8,marginTop:"auto",paddingTop:10,borderTopWidth:1,borderColor:c.line},
});
