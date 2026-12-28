import { describe, expect, it } from "vitest";
import { emptyResponse, newManual, type ManualCouncil } from "./manual";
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
  it("warns about provider identities and URLs in the public-facing narration",()=>{
    const c=complete();const s=createVideoScript(c);
    expect(videoPrivacyWarnings(c,s)).toEqual([]);
    s.scenes[0].narration="ChatGPT said see https://example.com.";
    expect(videoPrivacyWarnings(c,s)).toHaveLength(2);
  });
});
