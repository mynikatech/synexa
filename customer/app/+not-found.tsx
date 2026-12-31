import {useRouter} from "expo-router";
import {Text} from "react-native";
import {Button,Page,SectionTitle,s} from "../src/ui";
export default function NotFound(){const router=useRouter();return <Page><SectionTitle title="Page not found"/><Text style={s.muted}>This page is unavailable.</Text><Button label="Back to Synexa" onPress={()=>router.replace("/")}/></Page>;}
