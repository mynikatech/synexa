import {Text,View,StyleSheet} from "react-native";
import {Page,SectionTitle,s} from "../src/ui";
import {colors as c} from "../src/theme";
export default function About(){return <Page>
  <SectionTitle title="One question. Many minds." caption="How Synexa works"/>
  {[["Independent perspectives","Multiple AI participants independently consider a question. Their arguments are collected in rounds, with opportunities to respond to one another."],["A moderated discussion","The moderator compares the participants’ reasoning, agreements, disagreements and uncertainties. The assessment is not independent factual verification."],["Editorial publication","Mynika Tech reviews the public summaries and approved AI-narrated videos before publishing. Video avatars are fictional reconstructions, not recordings of real participants."],["Your own verdict","Explore the arguments and the evidence. Treat generated responses as perspectives, not definitive or professional advice."]].map(([title,body])=><View key={title} style={a.panel}><Text style={s.sectionTitle}>{title}</Text><Text style={s.muted}>{body}</Text></View>)}
</Page>;}
const a=StyleSheet.create({panel:{padding:20,gap:10,borderWidth:1,borderColor:c.line,borderRadius:12,backgroundColor:c.panel}});
