import { seatOrder } from "./roundtable";
import { describe, expect, it } from "vitest";
import { avatars,voices,castWarnings } from "./production";
import { emptyResponse, newManual, participant, type ManualCouncil } from "./manual";
import { createVideoScript, estimatedVideoSeconds, importVideoScenes, validateVideoScript, videoEligible, videoPrivacyWarnings, videoScriptPrompt } from "./video";

function complete(): ManualCouncil {
  const c = newManual("SYN-000004");
  c.status="COMPLETED"; c.title="School week debate"; c.topic="Should schools adopt a four-day week?"; c.rounds=2;c.participants=c.participants.slice(0,2);
  c.responses=Array.from({length:2},(_,i)=>c.participants.map(p=>({...emptyResponse(p.id,i+1,"secret provider","secret model"),status:"SUBMITTED" as const,submitted:"Authoritative answer in round "+(i+1)+".",draft:"Authoritative answer in round "+(i+1)+".",actualPrompt:"PRIVATE PROMPT", sourceUrl:"https://private.example", editorialNotes:"secret note"}))).flat();
  c.moderator={...c.moderator,status:"SUBMITTED",submitted:"Assessment.",draft:"Assessment.",verificationNotes:"private verification"};
  return c;
}
describe("video script projection",()=>{
  it("only allows a complete, fully reviewed council",()=>{
    const c=complete();
    expect(videoEligible(c)).toBe(true);
    expect(videoEligible({...c,status:"IN_DISCUSSION"})).toBe(false);
    expect(()=>createVideoScript({...c,status:"CANCELLED"})).toThrow(/Complete/);
    expect(videoEligible({...c,moderator:{...c.moderator,status:"NEEDS_REVIEW"}})).toBe(false);
  });
  it("creates moderator opening, round scenes, authoritative participant excerpts, assessment and ending without mutating council",()=>{
    const c=complete();const before=JSON.stringify(c);const s=createVideoScript(c);
    expect(s.scenes).toHaveLength(9);
    expect(s.scenes[0].speakerId).toBe("moderator");
    expect(s.scenes.filter(x=>x.speakerId.startsWith("participant"))).toHaveLength(4);
    expect(s.scenes.at(-2)?.narration).toBe("Assessment.");
    expect(s.scenes.at(-1)?.headline).toBe("What is your verdict?");
    expect(s.speakers.map(x=>x.label)).toEqual(["Moderator","Alpha","Blaze"]);
    expect(validateVideoScript(s)).toEqual(s);
    expect(estimatedVideoSeconds(s)).toBeGreaterThan(0);
    expect(JSON.stringify(c)).toBe(before);
  });
  it("does not leak private provenance, IDs, providers, URLs or notes into the manifest or script prompt",()=>{
    const c=complete();const combined=JSON.stringify(createVideoScript(c))+videoScriptPrompt(c);
    for(const value of ["PRIVATE PROMPT","secret provider","secret model","secret note","private verification","https://private.example",c.id,c.participants[0].id])expect(combined).not.toContain(value);
    expect(combined).toContain("Authoritative answer");
  });
  it("validates imported scenes and strips extra properties",()=>{
    const c=complete();const s=createVideoScript(c);
    const input={scenes:[{speakerId:"moderator",round:null,headline:"Opening",narration:"Question.",privateNote:"leak"},{speakerId:"participant-1",round:1,headline:"Position",narration:"Answer"}]};
    const next=importVideoScenes(JSON.stringify(input),s,c.rounds);
    expect(next.scenes[0].id).toBe("scene-001");
    expect(JSON.stringify(next)).not.toContain("privateNote");
    expect(()=>importVideoScenes("{",s,c.rounds)).toThrow(/valid JSON/);
    expect(()=>importVideoScenes(JSON.stringify({scenes:[{...input.scenes[0],speakerId:"unknown"}]}),s,c.rounds)).toThrow();
    expect(()=>importVideoScenes(JSON.stringify({scenes:[{...input.scenes[1],round:3}]}),s,c.rounds)).toThrow(/round/);
    expect(()=>validateVideoScript({...s, scenes:[{...s.scenes[0],id:"../escape"}]})).toThrow();
    expect(()=>validateVideoScript({...s, scenes:[{...s.scenes[0],narration:""}]})).toThrow();
  });
  it("creates native dialogue and an independently drafted portrait reel",()=>{
    const c=complete();
    c.title="Should schools adopt a four-day week?";
    c.responses[0].submitted="I support a carefully monitored pilot. I am uncertain about the outcomes.";
    c.responses[1].submitted="I oppose immediate adoption due to childcare costs.";
    c.responses[2].submitted="I support a limited and controlled pilot.";
    c.responses[3].submitted="I prefer five days until benefits are demonstrated.";
    c.responses.forEach(r=>{r.draft=r.submitted;});
    const before=JSON.stringify(c);
    const full=createVideoScript(c);
    const reel=createVideoScript(c,"reel");
    expect(full.presentation).toBe("debate");
    expect(full.scenes.find(s=>s.speakerId==="participant-1")?.narration).toBe(c.responses[0].submitted);
    expect(reel.layout).toBe("portrait");
    expect(reel.presentation).toBe("reel");
    expect(reel.scenes.length).toBeLessThan(full.scenes.length);
    expect(reel.scenes.at(-1)?.narration).toContain("Visit Synexa");
    expect(reel.reelStyle).toBe("cinematic-promo");
    expect(reel.scenes).toHaveLength(5);
    expect(reel.scenes.every(s=>s.speakerId==="moderator"&&s.round===null)).toBe(true);
    expect(reel.scenes[2].narration).toMatch(/two independent AI participants/i);
    expect(JSON.stringify(c)).toBe(before);
    expect(()=>validateVideoScript({...reel,layout:"landscape"})).toThrow(/portrait/);
  });
  it("enforces 54 named voice profiles and no repeated cast",()=>{
    expect(avatars).toHaveLength(12);
    expect(new Set(voices.map(v=>v.model)).size).toBe(54);
    const s=createVideoScript(complete());
    expect(castWarnings(s.speakers)).toEqual([]);
    expect(()=>validateVideoScript({...s,speakers:s.speakers.map(x=>({...x,voiceId:"host"}))})).toThrow(/different actual model voice/);
    expect(()=>validateVideoScript({...s,speakers:s.speakers.map(x=>({...x,avatarId:"atlas"}))})).toThrow(/different avatar/);
    expect(()=>validateVideoScript({...s,speakers:s.speakers.map(x=>({...x,speed:5}))})).toThrow(/pace/);
  });
  it("generates Hindi narration templates and distinct native Hindi cast without translating source passages",()=>{
    const c=complete();c.language="Hindi";c.title="क्या चार दिन का स्कूल सप्ताह लाभदायक होगा?";
    c.responses.forEach(r=>{r.submitted="मैं एक सीमित प्रयोग का समर्थन करता हूँ।";r.draft=r.submitted;});
    c.moderator.submitted="अभी और साक्ष्य चाहिए।";c.moderator.draft=c.moderator.submitted;
    const full=createVideoScript(c);const reel=createVideoScript(c,"reel");
    expect(full.speakers.every(s=>voices.find(v=>v.id===s.voiceId)?.nativeLanguage==="Hindi")).toBe(true);
    expect(full.scenes.find(s=>s.speakerId==="participant-1")?.narration).toBe(c.responses[0].submitted);
    expect(reel.scenes.every(s=>s.speakerId==="moderator")).toBe(true);
    expect(reel.scenes.at(-1)?.narration).toContain("सिनेक्सा");
    expect(full.scenes.at(-1)?.narration).toContain("सिनेक्सा");
    expect(validateVideoScript(full)).toEqual(full);
    expect(voices.filter(v=>v.nativeLanguage==="Hindi").map(v=>v.gender).sort()).toEqual(["Female","Female","Male","Male"]);
  });
  it("keeps seat order and legacy cast identities stable while accepting human or android appearances",()=>{
    const s=createVideoScript(complete());
    expect(s.avatarLook).toBe("human");
    expect(seatOrder(s.speakers).map(x=>x.id)).toEqual(["participant-1","moderator","participant-2"]);
    const legacy={...s,avatarLook:undefined};
    expect(validateVideoScript(legacy).speakers).toEqual(s.speakers);
    expect(validateVideoScript(legacy).avatarLook).toBe("human");
    expect(validateVideoScript({...s,studioId:"arena",avatarLook:"android"}).avatarLook).toBe("android");
    expect(()=>validateVideoScript({...s,avatarLook:"invalid"})).toThrow(/appearance/);
  });
  it("warns about provider identities and URLs in the public-facing narration",()=>{
    const c=complete();const s=createVideoScript(c);
    expect(videoPrivacyWarnings(c,s)).toEqual([]);
    s.scenes[0].narration="ChatGPT said see https://example.com.";
    expect(videoPrivacyWarnings(c,s)).toHaveLength(2);
  });
});

describe("cinematic roundtable",()=>{
  function fullCouncil(count:number){
    const c=complete();
    c.participants=Array.from({length:count},(_,i)=>participant("chatgpt",i));
    c.responses=Array.from({length:c.rounds},(_,i)=>c.participants.map(p=>({...emptyResponse(p.id,i+1,"test","test"),status:"SUBMITTED" as const,submitted:"I support a carefully monitored pilot.",draft:"I support a carefully monitored pilot."}))).flat();
    return c;
  }
  it("defaults to the matching photographed studio for 3–9 total speakers, including promo reels",()=>{
    for(const count of [2,3,4,5,6,7,8]){
      const c=fullCouncil(count),full=createVideoScript(c),reel=createVideoScript(c,"reel");
      expect(full.speakers.length).toBe(count+1);
      expect(full.studioId).toBe("cinematic");
      expect(reel.studioId).toBe("cinematic");
      expect(new Set(full.speakers.map(s=>s.avatarId)).size).toBe(count+1);
      expect(full.speakers[0].avatarId).toBe("adrian");
      expect(castWarnings(full.speakers)).toEqual([]);
      expect(validateVideoScript(full)).toEqual(full);
      expect(validateVideoScript(reel)).toEqual(reel);
      expect(createVideoScript(c,"recap").studioId).not.toBe("cinematic");
    }
  });
  it("builds a five-beat cinematic promo without reusing participant speeches or disclosing the verdict",()=>{
    const c=fullCouncil(4),before=JSON.stringify(c);
    c.title="Can Money Buy Olympic Glory?";
    const reel=createVideoScript(c,"reel");
    expect(reel.reelStyle).toBe("cinematic-promo");
    expect(reel.scenes[0].narration).toBe("Can money really buy Olympic glory?");
    expect(reel.scenes[2].narration).toMatch(/four independent AI participants/i);
    expect(reel.scenes[3].narration).not.toContain("I support");
    expect(reel.scenes.at(-1)?.narration).toContain("Visit Synexa");
    expect(reel.scenes.every(s=>s.speakerId==="moderator"&&s.round===null&&!s.chart)).toBe(true);
    expect(estimatedVideoSeconds(reel)).toBe(30);
    expect(validateVideoScript(reel)).toEqual(reel);
    expect(()=>validateVideoScript({...reel,scenes:reel.scenes.slice(0,3)})).toThrow(/moderator-only/);
    expect(()=>validateVideoScript({...reel,scenes:[{...reel.scenes[0],speakerId:"participant-1",round:1},...reel.scenes.slice(1)]})).toThrow(/moderator-only/);
    expect(createVideoScript({...c,title:JSON.parse(before).title},"reel").councilReference).toBe(c.reference);
  });
  it("uses the substantive topic instead of a vague title, with a conditional geopolitical hook",()=>{
    const c=fullCouncil(4);
    c.title="One World. Double Standards?";
    c.topic="Was the United States justified in its military action against Cuba? If so, under what principles can Russian military action against Ukraine or potential Chinese military action against Taiwan be condemned?";
    const before=JSON.stringify(c),reel=createVideoScript(c,"reel");
    expect(reel.scenes[0].headline).toBe(c.title);
    expect(reel.scenes[0].narration).toMatch(/If America's reported action against Cuba was justified.*Ukraine and Taiwan/);
    expect(reel.scenes[3].narration).toContain("double standards");
    expect(reel.scenes.map(s=>s.narration).join(" ").split(/\s+/).length).toBeLessThanOrEqual(38);
    expect(JSON.stringify(c)).toBe(before);
    c.title="A New Future?";c.topic="Should schools adopt a four-day school week?";
    expect(createVideoScript(c,"reel").scenes[0].narration).toBe(c.topic);
  });
  it("switching visual studio preserves scenes and voice assignments and swaps named seats",async()=>{
    const {selectCinematic,swapCinematicAvatar}=await import("./cinematic");
    const original={...createVideoScript(fullCouncil(4)),studioId:"arena",avatarLook:"android" as const};
    const s=selectCinematic(original);
    expect(s.scenes).toBe(original.scenes);
    expect(s.speakers.map(x=>x.voiceId)).toEqual(original.speakers.map(x=>x.voiceId));
    const swapped=swapCinematicAvatar(s,"participant-1","lyra");
    expect(swapped.speakers[1].avatarId).toBe("lyra");
    expect(swapped.speakers[4].avatarId).toBe("atlas");
    expect(validateVideoScript(swapped)).toEqual(swapped);
    expect(()=>validateVideoScript({...s,speakers:s.speakers.map((x,i)=>i===1?{...x,avatarId:"nexus"}:x)})).toThrow(/photographed cast/);
    expect(()=>selectCinematic({...s,speakers:s.speakers.slice(0,2)})).toThrow(/3–9/);
    expect(()=>validateVideoScript({...s,avatarLook:"android"})).toThrow(/photographed cast/);
  });
});

describe("spoken editorial cleanup and evidence charts",()=>{
  it("removes echoed header, section markers and a dangling number without inventing claims",()=>{
    const c=complete();
    const source="SYNEXA Council — SYN-000002 Title: Can Money Buy Olympic Glory? Participant: Alpha Round 1 of 3 — Independent Opening Arguments 1. Initial position Hypothesis assessment: Partially supported. Economic prosperity is a significant enabler of sustained and diversified Olympic success, but its effectiveness depends heavily on how economic resources are translated into sporting capabilities. National wealth alone is neither necessary nor sufficient for sporting excellence. 2.";
    c.responses[0].submitted=source;
    c.responses[0].draft=source;
    const s=createVideoScript(c);
    const line=s.scenes.find(x=>x.speakerId==="participant-1")!.narration;
    expect(line).not.toMatch(/SYNEXA Council|Initial position|Hypothesis assessment:|2\.$/);
    expect(line).toContain("National wealth alone is neither necessary nor sufficient for sporting excellence.");
    expect(c.responses[0].submitted).toBe(source);
    expect(s.scenes.at(-1)?.narration).toContain("Cast your vote");
    expect(createVideoScript(c,"reel").scenes.at(-1)?.narration).toContain("Visit Synexa");
  });
  it("repairs revised-round and moderator report placeholders while preserving edited scenes and source records",async()=>{
    const {repairFlaggedNarration}=await import("./video");
    const {narrationProblem,reviewNarration}=await import("./spoken-dialogue");
    const c=complete();
    const r=c.responses.find(r=>r.round===2&&r.participantId===c.participants[0].id)!;
    r.submitted="SYNEXA Council — SYN-000004\nTitle: School week debate\nParticipant: Alpha\nRound 2 of 2 — Revised Cross-examination and Rebuttal\n1. Assessment of additional historical evidence\nHypothesis assessment: Partially supported — with increased confidence.\n\nThe council's preliminary results suggest an association. However, causation remains unproven.";
    c.moderator.submitted="SYNEXA Council — SYN-000004\nSchool week debate\nPartially supported\nIndependent Moderator's Final Report\n1. Executive summary\nMore research is needed.\n2. Findings\nSYNEXA Council — SYN-000004\nFinal public-facing conclusion\nThe council recommends a limited pilot. The impact remains uncertain.\n\nFinal assessment: Partially supported.";
    r.draft=r.submitted;c.moderator.draft=c.moderator.submitted;
    const before=JSON.stringify(c);
    const script=createVideoScript(c);
    const alpha=script.scenes.find(s=>s.speakerId==="participant-1"&&s.round===2)!;
    const moderator=script.scenes.find(s=>s.headline==="Council assessment")!;
    expect(alpha.narration).toContain("with increased confidence");
    expect(alpha.narration).not.toContain("Round 2");
    expect(moderator.narration).toBe("The council recommends a limited pilot. The impact remains uncertain.");
    alpha.narration=reviewNarration;moderator.narration=reviewNarration;
    script.scenes[0].narration="My edited opening.";
    const repaired=repairFlaggedNarration(c,script);
    expect(repaired.repaired).toBe(2);
    expect(repaired.script.scenes[0]).toBe(script.scenes[0]);
    expect(repaired.script.speakers).toBe(script.speakers);
    expect(repaired.script.scenes.every(s=>!narrationProblem(s.narration))).toBe(true);
    expect(JSON.stringify(c)).toBe(before);
    r.submitted+="\nIndependently determine your position.";r.draft=r.submitted;
    expect(repairFlaggedNarration(c,script).repaired).toBe(1);
  });
  it("turns merged copied report headings into a natural first-person assessment",async()=>{
    const {spokenExcerpt,polishSpokenText,narrationProblem,directParticipantSpeech}=await import("./spoken-dialogue");
    const raw="Assessment: Partially supportedInitial PositionEconomic prosperity is a meaningful enabler—not a sole determinant or guarantee—of sustained, multi-sport Olympic success. Main ArgumentsWe need more evidence.";
    const spoken=spokenExcerpt(raw,65);
    expect(spoken).toBe("My assessment is that the hypothesis is partially supported. Economic prosperity is a meaningful enabler—not a sole determinant or guarantee—of sustained, multi-sport Olympic success. We need more evidence.");
    expect(narrationProblem(raw)).toBeTruthy();
    expect(narrationProblem(spoken)).toBeUndefined();
    expect(polishSpokenText("Here's my starting point. "+raw)).toBe(spoken);
    expect(polishSpokenText(spoken)).toBe(spoken);
    expect(polishSpokenText("Partially supported by the data, this theory remains uncertain.")).toBe("Partially supported by the data, this theory remains uncertain.");
    expect(polishSpokenText("Assessment: Not supported. Evidence is insufficient.")).toBe("My assessment is that the hypothesis is not supported. Evidence is insufficient.");
    expect(directParticipantSpeech("Alpha argues that the evidence is inconclusive.","Alpha")).toBe("I argue that the evidence is inconclusive.");
    expect(directParticipantSpeech("Blaze argues that the evidence is inconclusive.","Alpha")).toBe("Blaze argues that the evidence is inconclusive.");
  });
  it("polishes only narration in existing video drafts without replacing charts or cast",async()=>{
    const {polishVideoNarration}=await import("./video");
    const c=complete(),script=createVideoScript(c);
    const scene=script.scenes.find(s=>s.speakerId==="participant-1")!;
    scene.narration="Here's my starting point. Assessment: Partially supportedInitial PositionThis needs more evidence.";
    const original=JSON.stringify(script),before=JSON.stringify(c);
    const result=polishVideoNarration(script);
    expect(result.changed).toBe(1);
    expect(result.script.scenes.find(s=>s.id===scene.id)?.narration).toBe("My assessment is that the hypothesis is partially supported. This needs more evidence.");
    expect(result.script.speakers).toBe(script.speakers);
    expect(JSON.stringify(script)).toBe(original);
    expect(JSON.stringify(c)).toBe(before);
  });
  it("flags prompt-only responses instead of narrating instructions",async()=>{
    const {narrationProblem,spokenExcerpt}=await import("./spoken-dialogue");
    expect(narrationProblem(spokenExcerpt("Independently determine your position; do not adopt a predetermined conclusion.",65))).toBeTruthy();
    expect(spokenExcerpt("The reported overlap was 60.2 percent. This figure still needs verification. 2.",6)).toBe("The reported overlap was 60.2 percent.");
  });
  it("requires attributed numeric chart values and rejects invalid percentages",async()=>{
    const {validateChart}=await import("./evidence-chart");
    const chart={title:"Historical overlap",unit:"%",source:"Council's preliminary analysis",values:[{label:"Reported mean",value:60.2}]};
    expect(validateChart(chart)).toEqual(chart);
    expect(()=>validateChart({...chart,values:[{label:"Reported mean",value:101}]})).toThrow(/100/);
    expect(()=>validateChart({...chart,source:""})).toThrow(/attribution/);
  });
});

describe("three-format video production",()=>{
 it("creates separate full, condensed and cinematic promo projections without changing the council",()=>{
  const c=complete();c.rounds=5;c.participants=Array.from({length:8},(_,i)=>participant("chatgpt",i));
  c.responses=Array.from({length:5},(_,i)=>c.participants.map(p=>({...emptyResponse(p.id,i+1),status:"SUBMITTED" as const,submitted:"I think this needs more research. I agree that we need good data.",draft:"I think this needs more research. I agree that we need good data."}))).flat();
  c.moderator.submitted="Research report.\nBEGIN SPOKEN MODERATOR CONCLUSION\nI think further evidence is needed.\nEND SPOKEN MODERATOR CONCLUSION";
  c.moderator.draft=c.moderator.submitted;
  const original=JSON.stringify(c);
  const full=createVideoScript(c),short=createVideoScript(c,"condensed"),reel=createVideoScript(c,"reel");
  expect(full.scenes.filter(s=>s.speakerId!=="moderator")).toHaveLength(40);
  expect(short.scenes.filter(s=>s.speakerId!=="moderator")).toHaveLength(24);
  expect(short.speakers).toEqual(full.speakers);
  expect(short.layout).toBe("landscape");
  expect(short.scenes.at(-2)?.narration).toBe("I think further evidence is needed.");
  expect(short.scenes.at(-1)?.narration).toContain("full debate");
  expect(reel.scenes[2].narration).toMatch(/eight independent AI participants/i);
  expect(reel.promo?.pack).toBe("education");
  expect(validateVideoScript(short)).toEqual(short);
  expect(validateVideoScript(reel)).toEqual(reel);
  expect(()=>validateVideoScript({...short,layout:"portrait"})).toThrow(/landscape/);
  expect(()=>validateVideoScript({...reel,promo:{pack:"../secret"}})).toThrow(/Unknown promotional/);
  expect(()=>validateVideoScript({...reel,promo:{pack:"education",images:["https://example.com/a.jpg"]}})).toThrow(/JPEG/);
  const chart={title:"Example",unit:"%",source:"Council discussion",values:[{label:"Reported figure",value:60.2}]};
  const charted={...reel,scenes:reel.scenes.map((sc,i)=>i===3?{...sc,chart}:sc)};
  expect(validateVideoScript(charted)).toEqual(charted);
  expect(()=>validateVideoScript({...reel,scenes:reel.scenes.map((sc,i)=>i===1?{...sc,chart}:sc)})).toThrow(/moderator-only/);
  const legacy={...reel,reelStyle:"host-trailer",promo:undefined,scenes:reel.scenes.slice(0,4)};
  expect(validateVideoScript(legacy).reelStyle).toBe("host-trailer");
  expect(JSON.stringify(c)).toBe(original);
 });
 it("picks topic-specific visuals and keeps the source report separate from spoken closing",()=>{
  const c=complete(); c.title="Can money buy Olympic glory?";c.topic="Economic prosperity and sporting success";
  expect(createVideoScript(c,"reel").promo?.pack).toBe("sports");
  expect(createVideoScript(c,"reel").scenes[3].narration).toContain("wealth");
  c.moderator.submitted="Executive summary.\nBEGIN SPOKEN MODERATOR CONCLUSION\nUnfinished";c.moderator.draft=c.moderator.submitted;
  expect(createVideoScript(c).scenes.at(-2)?.narration).toContain("[Review required:");
 });
});

 describe("conversational delivery and response gaps",()=>{
  it("repairs pasted sentence boundaries and removes standalone citation chips",async()=>{
    const {cleanSpeech}=await import("./spoken-dialogue");
    expect(cleanSpeech("I disagree.That is uncertain.\nReuters\nReuters reported a claim." )).toBe("I disagree. That is uncertain. Reuters reported a claim.");
  });
  it("preserves explicit delivery overrides and rejects unknown styles",()=>{
    const s=createVideoScript(complete());
    s.scenes[0].delivery="energetic";
    expect(validateVideoScript(s)).toEqual(s);
    expect(()=>validateVideoScript({...s,scenes:[{...s.scenes[0],delivery:"unknown"},...s.scenes.slice(1)]})).toThrow(/delivery/);
    expect(s.scenes[0].narration).toContain("Should schools adopt a four-day week?");
  });
  it("represents a provider refusal without pretending it is a spoken argument",()=>{
    const c=complete();c.responses[0].submitted="Sorry, that's beyond my current scope. Let's talk about something else.";
    c.responses[0].draft=c.responses[0].submitted;
    const before=JSON.stringify(c);const s=createVideoScript(c);
    expect(s.scenes.find(x=>x.headline==="No substantive response")?.narration).toBe("Alpha did not provide a substantive response in this round.");
    expect(JSON.stringify(c)).toBe(before);
  });
});
