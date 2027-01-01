import {isAbsolute} from "node:path";
type Env=Record<string,string|undefined>;
function httpsOrigin(value:string|undefined,name:string){
 try{const u=new URL(value??"");if(u.protocol==="https:"&&u.origin===value&&!["localhost","127.0.0.1","[::1]"].includes(u.hostname)&&!u.hostname.endsWith(".local"))return u.origin;}catch{}
 throw new Error(name+" must be an exact public HTTPS origin.");
}
export function validateProduction(env:Env){
 if(env.DB_ENVIRONMENT!=="prod"){
  if(env.NODE_ENV==="production"&&(env.DB_ENVIRONMENT??"local")==="local")throw new Error("Production runtime cannot use the local DB environment.");
  return;
 }
 if(env.NODE_ENV!=="production")throw new Error("Production database requires NODE_ENV=production.");
 if((env.HOST??"127.0.0.1")!=="127.0.0.1"||env.SYNEXA_TRUST_LOOPBACK_PROXY!=="true")throw new Error("Production API must run behind the loopback reverse proxy.");
 const web=httpsOrigin(env.SYNEXA_WEB_ORIGIN,"SYNEXA_WEB_ORIGIN"),api=httpsOrigin(env.SYNEXA_API_ORIGIN,"SYNEXA_API_ORIGIN");
 if(web===api)throw new Error("Use separate web and API origins under the same site.");
 if((env.CORS_ORIGINS??"").trim()!==web)throw new Error("Production CORS_ORIGINS must contain only the customer web origin.");
 const auth=env.SYNEXA_AUTH_SECRET??"",guest=env.SYNEXA_GUEST_TOKEN_SECRET??"";
 if(!/^[a-f0-9]{64}$/i.test(auth)||!/^[a-f0-9]{64}$/i.test(guest)||auth.toLowerCase()===guest.toLowerCase())throw new Error("Configure independent random 32-byte hex authentication and guest secrets.");
 if(!env.SYNEXA_RESEND_API_KEY||!env.SYNEXA_EMAIL_FROM)throw new Error("Configure Resend with a verified sender for production OTP.");
 const google=[env.SYNEXA_GOOGLE_CLIENT_ID,env.SYNEXA_GOOGLE_CLIENT_SECRET,env.SYNEXA_GOOGLE_REDIRECT_URI];
 if(google.some(Boolean)&&(!google.every(Boolean)||google[2]!==api+"/api/v1/auth/google/callback"))throw new Error("Configure all Google OAuth values with the exact production callback.");
 if(!env.SYNEXA_DB_CA_FILE||!isAbsolute(env.SYNEXA_DB_CA_FILE))throw new Error("Configure an absolute path to the trusted PostgreSQL CA.");
 if(!env.SYNEXA_WEB_INDEX_FILE||!isAbsolute(env.SYNEXA_WEB_INDEX_FILE))throw new Error("Configure an absolute path to the exported customer index.html.");
 let url:URL;try{url=new URL(env.DATABASE_URL??"");}catch{throw new Error("Invalid DATABASE_URL.");}
 if([...url.searchParams.keys()].some(k=>/^(ssl|sslmode|sslcert|sslkey|sslrootcert|uselibpqcompat)$/i.test(k)))throw new Error("Use SYNEXA_DB_CA_FILE for TLS; remove SSL overrides from DATABASE_URL.");
}
