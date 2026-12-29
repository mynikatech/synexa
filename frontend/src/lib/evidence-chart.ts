export type EvidenceChart={title:string;unit:string;source:string;values:{label:string;value:number}[]};
const nonempty=(v:unknown,n:number):v is string=>typeof v==="string"&&v.trim().length>0&&v.length<=n&&!/[\r\n]/.test(v);
export function chartProblem(v:unknown):string|undefined{
 if(!v||typeof v!=="object"||Array.isArray(v))return "Chart must be an object.";
 const c=v as Partial<EvidenceChart>;
 if(!nonempty(c.title,100)||!nonempty(c.unit,24)||!nonempty(c.source,140))return "Enter a chart title, unit and discussion/source attribution.";
 if(!Array.isArray(c.values)||c.values.length<1||c.values.length>5)return "Enter one to five comparable values.";
 if(c.values.some(v=>!v||!nonempty(v.label,45)||typeof v.value!=="number"||!Number.isFinite(v.value)||v.value<0||v.value>1e12||(c.unit==="%"&&v.value>100)))return "Each row needs a label and a nonnegative number; percentages cannot exceed 100.";
 if(new Set(c.values.map(v=>v.label.trim().toLowerCase())).size!==c.values.length)return "Chart labels must be distinct.";
 return undefined;
}
export function validateChart(v:unknown):EvidenceChart{
 const issue=chartProblem(v);if(issue)throw new Error(issue);
 const c=v as EvidenceChart;return {title:c.title,unit:c.unit,source:c.source,values:c.values.map(({label,value})=>({label,value}))};
}
