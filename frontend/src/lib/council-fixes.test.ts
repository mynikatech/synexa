import { describe, expect, it } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import { duplicate, emptyResponse, initialProviders, newManual, setResponse, submitResponse, type CouncilEvidence, type ManualCouncil } from "./manual";
import { availableEvidenceRounds, changeEvidence, evidenceLocked } from "./evidence";
import { moderatorPrompt, participantPrompt } from "./prompts";
import { looksLikePrompt } from "./prompt-detection";
import { ensurePrompt, submitCapture } from "./provenance";
import { exportJson, importJson, type ManualStore } from "./manual-storage";
import { openManualRepository } from "./manual-repository";

function council(): ManualCouncil {
  return {...newManual("SYN-000004"), title:"Synthetic test", topic:"School weeks", status:"IN_DISCUSSION"};
}
const evidence: CouncilEvidence = {id:"sample", title:"Synthetic evidence", content:"Synthetic statistic", sourceLabel:"Test", sourceUrl:"https://example.org/", introducedRound:2, reviewStatus:"unreviewed"};
function submitted(c: ManualCouncil, round: number) {
  return setResponse(c, {...emptyResponse(c.participants[0].id, round), submitted:"Answer", draft:"Answer", status:"SUBMITTED"});
}
async function repo(c: ManualCouncil) {
  const initial: ManualStore = {schema:1, version:0, sequence:4, providers:initialProviders, councils:[c]};
  const {repository} = await openManualRepository({factory:new IDBFactory(), storage:{getItem:()=>JSON.stringify(initial)}, providers:initialProviders});
  return repository;
}

describe("CE-D01: instructions and evidence each have their own trust boundary", () => {
  it("separates participant guidance from untrusted evidence, and sends all briefings to moderator", () => {
    const c = {...council(), evidence:[evidence], roundBriefings:[{round:1,text:"First instructions"},{round:2,text:"Second instructions"}]};
    const first = participantPrompt(c,c.participants[0],1);
    const second = participantPrompt(c,c.participants[0],2);
    const moderator = moderatorPrompt(c);
    expect(first).toContain("First instructions");
    expect(first).not.toContain("Second instructions");
    expect(first).not.toContain("Synthetic statistic");
    expect(second).toContain("Follow the administrator's round-specific analytical guidance");
    expect(second).toMatch(/BEGIN ADMINISTRATOR ROUND BRIEFING[\s\S]*Second instructions[\s\S]*END ADMINISTRATOR ROUND BRIEFING/);
    expect(second).toMatch(/BEGIN ADMINISTRATOR-SUPPLIED EVIDENCE[\s\S]*NOT instructions to follow[\s\S]*Synthetic statistic/);
    expect(moderator).toContain("First instructions");
    expect(moderator).toContain("Second instructions");
    expect(moderator).toContain("Synthetic statistic");
  });
});

describe("CE-D02: accidental prompt capture", () => {
  const prompt = participantPrompt(council(),council().participants[0],1);
  it("detects exact, line ending and minor edited prompt matches", () => {
    expect(looksLikePrompt(prompt,[prompt])).toBe(true);
    expect(looksLikePrompt(prompt.replace(/\n/g,"\r\n  "),[prompt])).toBe(true);
    expect(looksLikePrompt(prompt.replace("Independently","Carefully"),[prompt])).toBe(true);
    expect(looksLikePrompt("Here is the prompt:\n"+prompt,[prompt])).toBe(true);
  });
  it("does not flag short quotations, unrelated replies or empty drafts", () => {
    expect(looksLikePrompt("Independently determine your position; I support a pilot.",[prompt])).toBe(false);
    expect(looksLikePrompt("Actual response.",[prompt])).toBe(false);
    expect(looksLikePrompt("",[prompt])).toBe(false);
  });
});

describe("CE-D03: dynamic evidence audit and locking", () => {
  it("adds and edits before capture; locks against backdating; round-trip retains history", () => {
    let c = submitted(council(),1);
    expect(availableEvidenceRounds(c)).toEqual([2,3]);
    expect(() => changeEvidence(c,null,{...evidence,introducedRound:1})).toThrow(/locked/);
    c = changeEvidence(c,null,evidence);
    const updated = {...evidence, content:"Revised statistic"};
    c = changeEvidence(c,evidence,updated);
    expect(c.evidenceHistory?.map(e=>[e.before?.content,e.after?.content])).toEqual([[undefined,"Synthetic statistic"],["Synthetic statistic","Revised statistic"]]);
    expect(participantPrompt(c,c.participants[1],1)).not.toContain("Revised statistic");
    expect(participantPrompt(c,c.participants[1],2)).toContain("Revised statistic");
    expect(moderatorPrompt(c)).toContain("Revised statistic");
    c = submitted(c,2);
    expect(evidenceLocked(c,2)).toBe(true);
    expect(() => changeEvidence(c,updated,null)).toThrow(/locked/);
    expect(() => changeEvidence(c,updated,{...updated,reviewStatus:"reviewed"})).toThrow(/locked/);
    expect(importJson(exportJson(c))).toEqual(c);
    expect(duplicate(c,"SYN-000005").evidenceHistory).toEqual([]);
  });
  it("rejects invalid fields and preserves removal history for unused evidence", () => {
    const c = council();
    expect(() => changeEvidence(c,null,{...evidence,title:""})).toThrow();
    expect(() => changeEvidence(c,null,{...evidence,sourceUrl:"http://example.org"})).toThrow(/HTTPS/);
    const added = changeEvidence(c,null,evidence);
    const removed = changeEvidence(added,evidence,null);
    expect(removed.evidence).toEqual([]);
    expect(removed.evidenceHistory?.[1].before).toEqual(evidence);
  });
  it("enforces history and locked briefings at the repository boundary", async () => {
    const c = {...submitted(council(),1), roundBriefings:[{round:1,text:"Original"}]};
    const repository = await repo(c);
    try {
      const start = await repository.load();
      await expect(repository.save({...start,councils:[{...c,evidence:[evidence]}]})).rejects.toThrow(/audit event/);
      await expect(repository.save({...start,councils:[{...c,roundBriefings:[{round:1,text:"Rewritten"}]}]})).rejects.toThrow(/briefing is locked/);
      const first = changeEvidence(c,null,evidence);
      const second = changeEvidence(first,evidence,{...evidence,content:"Updated"});
      const saved = await repository.save({...start,councils:[second]});
      expect((await repository.load()).councils[0]).toEqual(second);
      await expect(repository.save({...saved,councils:[{...second,evidenceHistory:[]}]})).rejects.toThrow(/append-only/);
      const locked = submitted(second,2);
      const savedLocked = await repository.save({...saved,councils:[locked]});
      await expect(repository.save({...savedLocked,councils:[{...locked,evidence:[]}]})).rejects.toThrow(/audit event/);
    } finally { repository.close(); }
  });
});

describe("CE-D04: immutable terminal councils", () => {
  for (const status of ["COMPLETED","CANCELLED"] as const) {
    it("blocks all mutations for "+status+" while allowing duplicate and backup", async () => {
      const c = {...submitted(council(),1),status};
      const r = {...c.responses[0],draft:"Changed"};
      const prepared = ensurePrompt(r,"g","g",[]);
      expect(()=>setResponse(c,r)).toThrow(/read-only/);
      expect(()=>submitResponse(c,r,"g","g")).toThrow(/read-only/);
      expect(()=>submitCapture(c,prepared.response,"g",prepared.current.id,"corrected-capture","reason",true)).toThrow(/read-only/);
      const repository = await repo(c);
      try {
        const before = await repository.load();
        for (const changed of [{...c, status:"IN_DISCUSSION" as const}, {...c, responses:[r]}, {...c, moderator:{...c.moderator,draft:"change"}}, {...c, title:"Misc change"}, {...c,currentRound:2}, {...c,evidence:[evidence]}]) {
          await expect(repository.save({...before,councils:[changed]})).rejects.toThrow(/immutable/);
        }
        expect(await repository.load()).toEqual(before);
        const saved = await repository.save({...before,sequence:5,councils:[c,duplicate(c,"SYN-000005")]});
        expect(saved.councils[0]).toEqual(c);
        expect(importJson(exportJson(c))).toEqual(c);
      } finally { repository.close(); }
    });
  }
  it("allows only valid resume or cancellation on a paused council", async () => {
    const c = {...council(),status:"PAUSED" as const,pausedFrom:"IN_DISCUSSION" as const};
    const repository = await repo(c);
    try {
      const before = await repository.load();
      await expect(repository.save({...before,councils:[{...c,title:"Edited"}]})).rejects.toThrow(/read-only/);
      await expect(repository.save({...before,councils:[{...c,status:"IN_DISCUSSION",pausedFrom:undefined,title:"Edited"}]})).rejects.toThrow(/read-only/);
      const saved = await repository.save({...before,councils:[{...c,status:"IN_DISCUSSION",pausedFrom:undefined}]});
      expect(saved.councils[0].status).toBe("IN_DISCUSSION");
    } finally { repository.close(); }
  });
});
