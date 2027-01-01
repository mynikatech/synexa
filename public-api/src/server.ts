import "./env.ts";
import {connect} from "./db.ts";
import {listPublic} from "./repository.ts";
import {createApp} from "./http.ts";
import {mediaRoot} from "./local-media.ts";
import {readFileSync} from "node:fs";
import {validateProduction} from "./production-config.ts";
validateProduction(process.env);
const seo=process.env.SYNEXA_WEB_INDEX_FILE&&process.env.SYNEXA_WEB_ORIGIN?{origin:process.env.SYNEXA_WEB_ORIGIN,template:readFileSync(process.env.SYNEXA_WEB_INDEX_FILE,"utf8")}:undefined;
const {db,close}=connect();
const port=Number(process.env.PORT||4100);
const host=process.env.HOST||"127.0.0.1";
if(!Number.isInteger(port)||port<1||port>65535)throw new Error("Invalid PORT.");
const origins=(process.env.CORS_ORIGINS||"http://localhost:8081,http://127.0.0.1:8081").split(",").map(s=>s.trim()).filter(Boolean);
await listPublic(db);
const server=createApp(db,origins,(process.env.DB_ENVIRONMENT||"local")==="local"?mediaRoot():undefined,{secret:process.env.SYNEXA_GUEST_TOKEN_SECRET,trustLoopbackProxy:process.env.SYNEXA_TRUST_LOOPBACK_PROXY==="true"},{
 secret:process.env.SYNEXA_AUTH_SECRET,guestSecret:process.env.SYNEXA_GUEST_TOKEN_SECRET,
 resendKey:process.env.SYNEXA_RESEND_API_KEY,emailFrom:process.env.SYNEXA_EMAIL_FROM,
 googleClientId:process.env.SYNEXA_GOOGLE_CLIENT_ID,googleClientSecret:process.env.SYNEXA_GOOGLE_CLIENT_SECRET,
 googleRedirectUri:process.env.SYNEXA_GOOGLE_REDIRECT_URI,webOrigin:process.env.SYNEXA_WEB_ORIGIN,apiOrigin:process.env.SYNEXA_API_ORIGIN,
 local:(process.env.DB_ENVIRONMENT||"local")==="local",trustLoopbackProxy:process.env.SYNEXA_TRUST_LOOPBACK_PROXY==="true"
},seo);
server.listen(port,host,()=>console.log("Synexa public API listening on "+host+":"+port));
for(const signal of ["SIGINT","SIGTERM"] as const)process.on(signal,()=>{server.close(()=>{void close().finally(()=>process.exit(0));});});
