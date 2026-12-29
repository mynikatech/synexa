// Deterministic editorial cleanup, not a generative model. Never read prompts
// as narration or silently convert a prompt-only submission into an argument.
export const reviewNarration="[Review required: replace with the participant's actual response.]";
const boilerplate=/\b(?:independently determine your position|do not adopt a predetermined conclusion|target length:\s*\d|requested elements(?=\s*:)|begin administrator-supplied evidence and round context|end administrator-supplied evidence and round context|begin quoted response:|do not identify your underlying AI provider)\b/i;
const councilHeader=/\bSYNEXA\s+Council\s*[-—–:]?\s*SYN-\d+/i;
const structure="(?:assessment of additional historical evidence|initial position|main arguments?|supporting evidence|important counterexamples?|counterarguments?|limitations?|preliminary conclusion|final conclusion|confidence explanation|identification of uncertainties|future predictions?|executive summary|overall assessment|references(?: requiring verification)?)";
const heading=new RegExp("(?:^|\\s)\\d{1,2}[.)]\\s+"+structure+"(?:\\s*[:—–-]\\s*|\\s+|$)","gi");
const bareHeading=new RegExp("^"+structure+"\\s*:?\\s*$","i");
// A copied response may lose HTML block boundaries: e.g.
// "supportedInitial PositionEconomic..." or "returns.Main ArgumentsBreadth".
const gluedLabels="(?:Initial Position|Main Arguments|Supporting Evidence|Important Counterexamples|Counterarguments and Counterexamples|Counterarguments|Limitations and Uncertainties|Limitations|Preliminary Conclusion|Final Conclusion|Final Position|Executive Summary|Overall Assessment)";
const gluedPattern="(?<=[a-z0-9])"+gluedLabels+"(?=[A-Z\\s:]|$)|"+gluedLabels+"(?=[A-Z])";
const gluedHeading=new RegExp(gluedPattern,"g");
const gluedWarning=new RegExp(gluedPattern);
function separateJoinedLabels(text:string):string {
 return text.replace(gluedHeading," ").replace(/(?:^|\n)\s*(?:#{1,6}\s+)?(?:Initial Position|Main Arguments|Supporting Evidence|Important Counterexamples|Preliminary Conclusion|Final Conclusion)\s*:\s*(?=[A-Z])/g,"\n");
}
/** Local editorial cleanup, not a model rewrite. Only known labels change;
 * numbers, named entities, substantive claims and qualifications stay intact. */
export function polishSpokenText(text:string):string {
 if(!text.trim()||text.includes("[Review required:")||boilerplate.test(text)||councilHeader.test(text))return text;
 let s=separateJoinedLabels(text);
 // Repair lost copy/paste sentence boundaries; keep decimals and abbreviations.
 s=s.replace(/(?<=[a-z]{3}[.!?])(?=[A-Z][a-z]{2,}\b)/gu," ");
 // Remove standalone citation chips, never a source name inside a sentence.
 s=s.replace(/(?:^|\n)\s*(?:Wikipedia|Reuters|CBS News|Associated Press|PBS|United Nations|[a-z0-9-]+\.(?:com|org|net)(?:\+\d+)?)(?:\s*\+\s*\d+)?\s*(?=\n|$)/giu,"\n");
 // A status label at the beginning is not a sentence to narrate verbatim.
 // Retain supported/not supported/insufficient evidence without changing stance.
 s=s.replace(/^(?:(?:Here's my starting point|Here's my response|My final view is this)\.\s*)?(?:(?:Hypothesis assessment|Assessment):\s*|(?:Initial position|Final position)\s*:?\s*)?(Partially supported|Not supported|Insufficient evidence|Supported)(?:\s*((?:\([^()\n]{1,180}\))|(?:[—–-]\s*with increased confidence)))?(?=\s*[.!?]|\s+[A-Z]|\s*$)\s*\.?\s*/i,(match,verdict:string,qualifier:string|undefined,offset:number,whole:string)=>{
   const rest=whole.slice(offset+match.length);
   // Do not turn ordinary prose such as "partially supported by the data"
   // into a verdict or change the meaning of the surrounding sentence.
   if(!/[.!?]\s*$/.test(match)&&rest&&!/^[A-Z]/.test(rest))return match;
   // A bare "Supported ..." might be ordinary prose; require an explicit
   // report label, a status on its own, or the unambiguous multiword verdict.
   if(verdict.toLowerCase()==="supported"&&!/assessment|position/i.test(match)&&!/^supported\s*[.!?]?\s*$/i.test(match))return match;
   const detail=qualifier?(/^[—–-]/.test(qualifier)?", "+qualifier.replace(/^[—–-]\s*/,""):" "+qualifier):"";
   const statement=verdict.toLowerCase()==="insufficient evidence"?"I think there is insufficient evidence to support the hypothesis":"My assessment is that the hypothesis is "+verdict.toLowerCase();
   return statement+detail+". ";
 });
 return s.replace(/\s+/gu," ").trim();
}
/** Convert only explicit self-attribution, not reporting about another speaker. */
export function directParticipantSpeech(text:string,alias:string):string {
 const escaped=alias.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
 if(!escaped||narrationProblem(text))return text;
 return text.replace(new RegExp("^(?:(?:Here's my starting point|Here's my response|My final view is this)\\.\\s*)?"+escaped+"\\s+(argues|believes|thinks|emphasizes|concludes|acknowledges|agrees|disagrees|supports|opposes)\\b","i"),(_,verb:string)=>{
   const first:Record<string,string>={argues:"argue",believes:"believe",thinks:"think",emphasizes:"emphasize",concludes:"conclude",acknowledges:"acknowledge",agrees:"agree",disagrees:"disagree",supports:"support",opposes:"oppose"};
   return "I "+first[verb.toLowerCase()];
 });
}
export function narrationProblem(text:string):string|undefined {
 if(!text.trim()||text.includes("[Review required:"))return "Replace the missing or flagged narration with the actual spoken argument.";
 if(boilerplate.test(text)||councilHeader.test(text))return "Remove council or prompt metadata from the spoken dialogue.";
 if(gluedWarning.test(text))return "Remove joined report headings from the narration.";
 if(/(?:^|[.!?।॥]\s+|\n\s*)\d+[.)]\s*$/.test(text))return "Remove the incomplete numbered section at the end.";
 return undefined;
}
export function cleanSpeech(text:string):string {
 if(boilerplate.test(text))return "";
 let s=text.replace(/\r\n?/g,"\n").replace(/\*\*|__|`/g,"").trim();
 // Some providers echo the whole council header, either on separate lines
 // or already flattened. Only remove the anchored known metadata block.
 s=s.replace(/^(?:#{1,6}\s+)?SYNEXA\s+Council\s*[-—–:]?\s*SYN-\d+[\s\S]*?\bRound\s+\d+\s+of\s+\d+\s*[-—–:]\s*(?:Independent Opening Arguments|(?:Revised\s+)?Cross-examination and rebuttal|Final arguments and conclusions)\s*/i,"");
 // A moderator report is not a participant round. Prefer its own final
 // public-facing conclusion, or its executive summary if no conclusion exists.
 if(councilHeader.test(s)&&/^(?:#{1,6}\s+)?SYNEXA\s+Council\s*[-—–:]?\s*SYN-\d+[\s\S]{0,600}?Independent Moderator['’]s Final Report/i.test(s)){
  const conclusion=s.match(/(?:^|\n)\s*(?:#{1,6}\s+)?Final public-facing conclusion\s*:?\s*\n+([\s\S]+?)(?=\n\s*\n|$)/i);
  const summary=s.match(/(?:^|\n)\s*(?:#{1,6}\s+)?1[.)]\s+Executive summary\s*:?\s*\n+([\s\S]+?)(?=\n\s*(?:#{1,6}\s+)?2[.)]\s|$)/i);
  if(conclusion||summary)s=(conclusion??summary)![1].trim();
 }
 s=separateJoinedLabels(s);
 s=s.replace(/(?:^|\n)\s*(?:Wikipedia|Reuters|CBS News|Associated Press|PBS|United Nations|[a-z0-9-]+\.(?:com|org|net)(?:\+\d+)?)(?:\s*\+\s*\d+)?\s*(?=\n|$)/giu,"\n");
 s=s.split("\n").map(line=>line.trim().replace(/^#{1,6}\s+/,"").replace(/^[-*•]\s+/,""))
  .filter(line=>!bareHeading.test(line)&&!new RegExp("^\\d{1,2}[.)]\\s*"+structure+"\\s*:?$","i").test(line))
  .join(" ");
 s=polishSpokenText(s.replace(heading," ").replace(/(^|[.!?।॥]\s+|\n\s*)\d+[.)]\s*$/,"$1").trim());
 return narrationProblem(s)?"":s;
}
export function spokenExcerpt(text:string,maxWords:number):string {
 const clean=cleanSpeech(text);
 if(!clean)return reviewNarration;
 const words=(s:string)=>s.trim().split(/\s+/u).length;
 // Split only after punctuation followed by whitespace, not inside decimals.
 const sentences=clean.replace(/\b(?:Mr|Mrs|Ms|Dr|Prof|e\.g|i\.e|vs|U\.S|U\.K)\./gi,m=>m.replace(/\./g,"\uE000"))
  .split(/(?<=[.!?।॥])\s+/u).map(s=>s.replace(/\uE000/g,".").trim());
 if(words(clean)<=maxWords&&clean.length<=1850)return /[.!?।॥]$/.test(clean)?clean:clean+".";
 let result="";
 for(const sentence of sentences){
  if(!/[.!?।॥]$/.test(sentence))break;
  const next=(result+" "+sentence).trim();
  // Allow a modest overrun for a following qualification so the excerpt
  // does not turn a preliminary association into an unqualified assertion.
  const qualification=/^(?:however\b|nevertheless\b|but\b|i have not\b|this (?:does not|remains|is not)\b|the evidence supports\b.*\b(?:while|but)\b)/i.test(sentence);
  if(words(next)>maxWords&&result&&!(maxWords>=40&&qualification&&words(next)<=maxWords+35))break;
  // Preserve a first complete longer sentence, but refuse an excessively
  // long unstructured passage rather than cutting it halfway.
  if(words(next)>150||next.length>1850)break;
  result=next;
 }
 return result||reviewNarration;
}

/** New reports retain the full written assessment; only the explicitly marked
 * spoken closing is projected into video. Legacy reports use editorial cleanup. */
export function splitModeratorReport(text:string):{report:string;spoken:string|null;malformed:boolean}{
 const begin=/^\s*BEGIN SPOKEN MODERATOR CONCLUSION\s*$/im;
 const marker=/^\s*BEGIN SPOKEN MODERATOR CONCLUSION\s*\n([\s\S]*?)^\s*END SPOKEN MODERATOR CONCLUSION\s*$/im;
 const m=text.match(marker);
 if(m&&m[1].trim())return {report:text.slice(0,m.index).trim(),spoken:m[1].trim(),malformed:false};
 return {report:text,spoken:null,malformed:begin.test(text)};
}
export function moderatorSpokenText(text:string):string {
 const parsed=splitModeratorReport(text);
 return parsed.malformed?reviewNarration:parsed.spoken??parsed.report;
}
