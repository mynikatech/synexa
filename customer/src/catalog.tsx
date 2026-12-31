import React,{createContext,useContext,useEffect,useState,useCallback} from "react";
import {parseCatalog,type PublicCouncil} from "./catalog-contract";
import {demoCatalog} from "./demo";
export const API = process.env.EXPO_PUBLIC_API_URL?.replace(/\/+$/,"");
const DEMO = process.env.EXPO_PUBLIC_DEMO_MODE === "true" || (__DEV__ && !API);
export const publicOrigin = process.env.EXPO_PUBLIC_WEB_ORIGIN?.replace(/\/+$/,"") || "";
type State = {councils:PublicCouncil[]; loading:boolean; error:string|null; demo:boolean; refresh:()=>void};
const Context = createContext<State>({councils:[],loading:true,error:null,demo:false,refresh:()=>{}});
export function CatalogProvider({children}:{children:React.ReactNode}){
  const [councils,setCouncils]=useState<PublicCouncil[]>(DEMO?demoCatalog.councils:[]);
  const [loading,setLoading]=useState(!DEMO);
  const [error,setError]=useState<string|null>(null);
  const [revision,setRevision]=useState(0);
  const refresh=useCallback(()=>setRevision(x=>x+1),[]);
  useEffect(()=>{
    if(DEMO)return;
    if(!API){setLoading(false);setError("The public council service is not configured.");return;}
    if(!__DEV__&&!API.startsWith("https://")){setLoading(false);setError("The public council service requires HTTPS.");return;}
    const controller=new AbortController();
    let active=true;
    const timer=setTimeout(()=>controller.abort(),15000);
    setLoading(true); setError(null);
    fetch(API+"/api/v1/councils",{signal:controller.signal,headers:{Accept:"application/json"}})
      .then(r=>{if(!r.ok)throw new Error("Unavailable");return r.json();})
      .then(data=>{if(active&&!controller.signal.aborted)setCouncils(parseCatalog(data).councils);})
      .catch(()=>{if(active)setError("Could not load published councils. Please try again.");})
      .finally(()=>{clearTimeout(timer);if(active)setLoading(false);});
    return ()=>{active=false;clearTimeout(timer);controller.abort();};
  },[revision]);
  return <Context.Provider value={{councils,loading,error,demo:DEMO,refresh}}>{children}</Context.Provider>;
}
export function useCatalog(){return useContext(Context);}
