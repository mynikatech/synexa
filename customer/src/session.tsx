import React,{createContext,useCallback,useContext,useEffect,useState} from "react";
import {API} from "./catalog";
export type Customer={user_id:string;email:string;display_name:string;preferred_language:string};
export async function customerRequest<T>(path:string,body?:unknown):Promise<T>{
 if(!API)throw new Error("Customer service is not configured.");
 const response=await fetch(API+"/api/v1/"+path,{credentials:"include",headers:{Accept:"application/json",...(body!==undefined?{"Content-Type":"application/json"}:{})},...(body!==undefined?{method:"POST",body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(15000)});
 const data=await response.json();
 if(!response.ok)throw new Error(data.error??"Request failed.");return data;
}
// Poll, discussion and topic views can mount simultaneously. Share one
// guest-cookie initialization per tab so parallel first reads do not replace
// each other's new browser identities. A failed init is retried on next read.
let guestInit:Promise<void>|null=null;
export function ensureGuestBrowser(){
 if(!guestInit){
  const pending=customerRequest("engagement/guest-session").then(()=>{});
  guestInit=pending;
  void pending.catch(()=>{if(guestInit===pending)guestInit=null;});
 }
 return guestInit;
}
type State={user:Customer|null;loading:boolean;refresh:()=>Promise<Customer|null>;signOut:()=>Promise<void>};
const Context=createContext<State>({user:null,loading:true,refresh:async()=>null,signOut:async()=>{}});
export function SessionProvider({children}:{children:React.ReactNode}){
 const [user,setUser]=useState<Customer|null>(null),[loading,setLoading]=useState(true);
 const refresh=useCallback(async()=>{try{
  const next=API?(await customerRequest<{user:Customer|null}>("auth/me")).user:null;
  if(next)guestInit=null;setUser(next);return next;
 }finally{setLoading(false);}},[]);
 useEffect(()=>{void refresh().catch(()=>{});},[refresh]);
 const signOut=async()=>{await customerRequest("auth/logout",{});guestInit=null;setUser(null);};
 return <Context.Provider value={{user,loading,refresh,signOut}}>{children}</Context.Provider>;
}
export function useSession(){return useContext(Context);}
