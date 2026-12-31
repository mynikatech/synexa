"use client";
export type AdminTab<T extends string>={id:T;label:string;disabled?:boolean};
export function AdminTabs<T extends string>({label,value,tabs,onChange,disabled=false,group}:{label:string;value:T;tabs:AdminTab<T>[];onChange:(value:T)=>void;disabled?:boolean;group:string}){
 return <nav aria-label={label} className="admin-tabs">
   {tabs.map(tab=><button key={tab.id} type="button" className={value===tab.id?"admin-tab current":"admin-tab"} aria-current={value===tab.id?"page":undefined} disabled={disabled||tab.disabled} data-tab-target={group+":"+tab.id} onClick={()=>onChange(tab.id)}>{tab.label}</button>)}
 </nav>;
}
