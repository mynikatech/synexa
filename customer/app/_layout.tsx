import {Stack} from "expo-router";
import {StatusBar} from "expo-status-bar";
import {CatalogProvider} from "../src/catalog";
import {SessionProvider} from "../src/session";
export default function RootLayout(){return <CatalogProvider><SessionProvider><StatusBar style="light"/><Stack screenOptions={{headerShown:false,contentStyle:{backgroundColor:"#091219"}}}/></SessionProvider></CatalogProvider>;}
