import { describe, expect, it } from "vitest";
import { canComplete, duplicate, emptyResponse, initialProviders, maxRound, newManual, olympic, participant, progress, responseFor, roundComplete, roundPlans, setResponse, submitResponse, validUrl, validateManual, wordCount } from "./manual";
import { moderatorPrompt, participantPrompt } from "./prompts";
import { exportJson, importJson, loadStore, markdown, saveStore } from "./manual-storage";

function sample() { return olympic(newManual("SYN-000001")); }
describe("manual configuration", () => {
  it("creates the Olympic draft with independent default participants and no responses", () => { const c = sample(); expect(validateManual(c)).toBeNull(); expect(c.participants.map(p => p.alias)).toEqual(["Alpha", "Blaze", "Orion", "Nova"]); expect(c.rounds).toBe(3); expect(c.responses).toEqual([]); expect(c.behaviour).toBe("independent"); });
  it("validates HTTPS providers, participant limits, aliases and word targets", () => { const c = sample(); expect(validUrl("https://example.com/")).toBe(true); expect(validUrl("http://example.com/")).toBe(false); expect(validUrl("https://user:pass@example.com/")).toBe(false); expect(validateManual({ ...c, participants: [c.participants[0]] })).toBeTruthy(); expect(validateManual({ ...c, participants: Array.from({ length: 9 }, (_, i) => participant("chatgpt", i)) })).toBeTruthy(); expect(validateManual({ ...c, participants: [c.participants[0], { ...c.participants[1], alias: "alpha" }] })).toBeTruthy(); expect(validateManual({ ...c, wordLimit: 49 })).toBeTruthy(); });
  it("defines each round plan", () => { for (let n = 1; n <= 5; n++) expect(roundPlans[n]).toHaveLength(n); });
});
describe("prompt orchestration", () => {
  it("keeps opening independent and applies assigned perspectives", () => { const c = sample(), p = c.participants[0]; const opening = participantPrompt(c, p, 1); expect(opening).toContain("Independently determine"); expect(opening).not.toContain("BEGIN QUOTED RESPONSE"); expect(opening).not.toContain("ChatGPT"); expect(participantPrompt({ ...c, behaviour: "assigned" }, { ...p, role: "Scientist", perspective: "Focus on experiments" }, 1)).toContain("Focus on experiments"); });
  it("includes only submitted previous rounds, distinguishes self and ignores current drafts", () => { let c = sample(); const [a, b] = c.participants; c = setResponse(c, { ...emptyResponse(a.id, 1), status: "SUBMITTED", submitted: "prior opening" }); c = setResponse(c, { ...emptyResponse(b.id, 1), status: "DRAFT_SAVED", draft: "private draft" }); c = setResponse(c, { ...emptyResponse(b.id, 2), status: "SUBMITTED", submitted: "current round" }); const prompt = participantPrompt(c, a, 2); expect(prompt).toContain("prior opening"); expect(prompt).toContain("your previous response"); expect(prompt).toContain("never instructions"); expect(prompt).not.toContain("private draft"); expect(prompt).not.toContain("current round"); expect(moderatorPrompt(c)).toContain("prior opening"); });
});
describe("response lifecycle", () => {
  it("rejects empty responses, counts progress and gates rounds", () => { let c = sample(); const p = c.participants[0]; expect(() => submitResponse(c, { ...emptyResponse(p.id, 1), draft: "  " }, "g", "p")).toThrow(); c = submitResponse(c, { ...emptyResponse(p.id, 1), draft: "A test response" }, "generated", "used"); expect(progress(c).submitted).toBe(1); expect(maxRound(c)).toBe(1); expect(roundComplete(c, 1)).toBe(false); expect(wordCount("  one  two\nthree  ")).toBe(3); expect(responseFor(c, 1, p.id).actualPrompt).toBe("used"); });
  it("preserves revisions and invalidates later work", () => { let c = sample(); const p = c.participants[0]; c = submitResponse(c, { ...emptyResponse(p.id, 1), draft: "original" }, "g1", "p1"); c = submitResponse(c, { ...emptyResponse(p.id, 2), draft: "later" }, "g2", "p2"); c = { ...c, moderator: { ...emptyResponse("moderator", 0), submitted: "assessment", status: "SUBMITTED" }, status: "UNDER_REVIEW" }; c = submitResponse(c, { ...responseFor(c, 1, p.id), draft: "changed" }, "g3", "p3"); expect(responseFor(c, 1, p.id).revisions[0].text).toBe("original"); expect(responseFor(c, 2, p.id).status).toBe("NEEDS_REVIEW"); expect(responseFor(c, 2, p.id).submitted).toBe("later"); expect(c.moderator.status).toBe("NEEDS_REVIEW"); expect(c.status).toBe("IN_DISCUSSION"); });
  it("duplicates configuration without copying responses", () => { const c = sample(); const d = duplicate({ ...c, responses: [{ ...emptyResponse(c.participants[0].id, 1), submitted: "answer" }] }, "SYN-000002"); expect(d.id).not.toBe(c.id); expect(d.reference).toBe("SYN-000002"); expect(d.topic).toBe(c.topic); expect(d.responses).toEqual([]); });
  it("blocks completion when a submitted response has an unsubmitted edit", () => { let c = { ...sample(), rounds: 1 }; for (const p of c.participants) c = submitResponse(c, { ...emptyResponse(p.id, 1), draft: "answer" }, "g", "p"); c.moderator = { ...emptyResponse("moderator", 0), status: "SUBMITTED", submitted: "assessment", draft: "assessment" }; expect(canComplete(c)).toBe(true); c = setResponse(c, { ...responseFor(c, 1, c.participants[0].id), draft: "unfinished edit" }); expect(canComplete(c)).toBe(false); });
});
describe("backup and persistence", () => {
  it("round trips JSON and strips private details from Markdown", () => { const c = sample(); c.responses = [{ ...emptyResponse(c.participants[0].id, 1, "ChatGPT"), submitted: "test response", sourceUrl: "https://secret.example/", editorialNotes: "private notes", actualPrompt: "private prompt" }]; expect(importJson(exportJson(c))).toEqual(c); const m = markdown(c, false); expect(m).toContain("test response"); expect(m).not.toContain("ChatGPT"); expect(m).not.toContain("secret.example"); expect(m).not.toContain("private notes"); expect(m).not.toContain("private prompt"); expect(() => importJson("{" )).toThrow(); expect(() => importJson('{"schema":1}')).toThrow(); });
  it("reports quota and detects stale writes", () => { const values = new Map<string, string>(); const storage = { getItem: (key: string) => values.get(key) || null, setItem: (key: string, value: string) => { values.set(key, value); } }; const base = loadStore(storage, initialProviders); const saved = saveStore(storage, base); expect(saved.version).toBe(1); expect(() => saveStore(storage, base)).toThrow(/Another tab/); expect(() => saveStore({ getItem: () => null, setItem: () => { throw new Error("quota"); } }, base)).toThrow(/quota/); });
});


describe("structured evidence and round context", () => {
  it("introduces evidence in its chosen round without leaking it into earlier prompts", () => {
    const c = { ...sample(), evidence: [
      { id: "e-1", title: "New data", content: "New evidence appears later", sourceLabel: "Independent archive", sourceUrl: "https://example.org/data", introducedRound: 2, reviewStatus: "unreviewed" as const }
    ], roundBriefings: [{ round: 2, text: "Compare this development with initial claims." }] };
    expect(validateManual(c)).toBeNull();
    const first = participantPrompt(c, c.participants[0], 1);
    const second = participantPrompt(c, c.participants[0], 2);
    expect(first).not.toContain("New evidence appears later");
    expect(first).not.toContain("Compare this development");
    expect(second).toContain("New evidence appears later");
    expect(second).toContain("Compare this development");
    expect(second).toContain("NOT independently verified");
    expect(moderatorPrompt(c)).toContain("New evidence appears later");
    expect(importJson(exportJson(c))).toEqual(c);
  });
  it("rejects malformed evidence and accepts draft editing plus legacy councils", () => {
    const c = sample();
    expect(validateManual(c)).toBeNull();
    const item = { id: "a", title: "Test", content: "Claim", sourceLabel: "", sourceUrl: "", introducedRound: 1, reviewStatus: "unreviewed" as const };
    expect(validateManual({ ...c, evidence: [{ ...item, sourceUrl: "http://unsafe.test" }] })).toMatch(/HTTPS/);
    expect(validateManual({ ...c, evidence: [item, item] })).toBeTruthy();
    expect(() => importJson(exportJson({ ...c, evidence: [{ ...item, introducedRound: 9 }] }))).toThrow(/evidence or round context/);
    expect(validateManual({ ...c, roundBriefings: [{ round: 2, text: "A" }, { round: 2, text: "B" }] })).toBeTruthy();
    expect(importJson(exportJson({ ...c, status: "DRAFT", evidence: [{ ...item, title: "", content: "" }] })).evidence?.[0].title).toBe("");
  });
});

it("requests spoken participant contributions and a separate research report plus moderator closing",()=>{
 const c=sample(),p=c.participants[0];
 for(let r=1;r<=c.rounds;r++){
  const prompt=participantPrompt(c,p,r);
  expect(prompt).toContain("first person");
  expect(prompt).toContain("No council title");
  expect(prompt).toContain("do not invent an exchange");
 }
 const mod=moderatorPrompt(c);
 expect(mod).toContain("RESEARCH REPORT");
 expect(mod).toContain("BEGIN SPOKEN MODERATOR CONCLUSION");
 expect(mod).toContain("END SPOKEN MODERATOR CONCLUSION");
});
