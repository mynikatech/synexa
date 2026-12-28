import { type ManualCouncil, type PromptSnapshot, type Provenance, type Response, setResponse, roundComplete, assertCouncilWritable } from "./manual";

export const promptTemplateVersion = "synexa-manual-3";
const id = () => crypto.randomUUID();
const now = () => new Date().toISOString();

/** Textarea selection uses normalized line endings; retain clipboard text verbatim in state. */
export function insertPastedText(original: string, start: number, end: number, pasted: string): string {
  function rawOffset(position: number) { let raw = 0, visible = 0; while (raw < original.length && visible < position) { if (original[raw] === "\r" && original[raw + 1] === "\n") raw++; raw++; visible++; } return raw; }
  return original.slice(0, rawOffset(start)) + pasted + original.slice(rawOffset(end));
}
export function mergeTextareaEdit(original: string, visible: string): string {
  const before = original.replace(/\r\n?/g, "\n"); let start = 0, suffix = 0;
  while (start < before.length && start < visible.length && before[start] === visible[start]) start++;
  while (suffix < before.length - start && suffix < visible.length - start && before[before.length - 1 - suffix] === visible[visible.length - 1 - suffix]) suffix++;
  return insertPastedText(original, start, before.length - suffix, visible.slice(start, visible.length - suffix));
}

/** Pure, idempotent lazy upgrade: the legacy fields remain untouched and unknown facts remain unknown. */
export function provenanceOf(r: Response): Provenance {
  if (r.provenance) return r.provenance;
  const prompts: PromptSnapshot[] = [];
  const captures: Provenance["captures"] = [];
  const prefix = `legacy:${r.round}:${r.participantId}`;
  const legacyPrompt = (kind: PromptSnapshot["kind"], text: string, suffix: string, date: string | null = null) => { const snapshot: PromptSnapshot = { id: `${prefix}:${suffix}`, kind, text, createdAt: date, templateVersion: null, contextReferences: null, sourceSnapshotId: null, actor: "unknown" }; prompts.push(snapshot); return snapshot.id; };
  let previous: string | null = null;
  r.revisions.forEach((v, i) => { if (v.generatedPrompt) legacyPrompt("legacy-generated", v.generatedPrompt, `revision:${i}:generated`); const promptId = v.prompt ? legacyPrompt("legacy-submission", v.prompt, `revision:${i}:prompt`, v.submittedAt || null) : null; const captureId = `${prefix}:revision:${i}:capture`; captures.push({ id: captureId, kind: "legacy", text: v.text, createdAt: v.submittedAt || null, reason: null, actor: "unknown", previousVersionId: previous, promptSnapshotId: promptId, promptUsage: "unknown" }); previous = captureId; });
  if (r.generatedPrompt) legacyPrompt("legacy-generated", r.generatedPrompt, "generated");
  const currentPromptId = r.actualPrompt ? legacyPrompt("legacy-submission", r.actualPrompt, "submission", r.submittedAt || null) : null;
  if (r.promptEdit !== null) legacyPrompt("legacy-edit", r.promptEdit, "edit");
  if (r.submitted) { const captureId = `${prefix}:capture`; captures.push({ id: captureId, kind: "legacy", text: r.submitted, createdAt: r.submittedAt || null, reason: null, actor: "unknown", previousVersionId: previous, promptSnapshotId: currentPromptId, promptUsage: "unknown" }); previous = captureId; }
  return { schema: 1, prompts, captures, editorials: [], authoritativeCaptureId: previous };
}
export function contextReferences(c: ManualCouncil, round: number): string[] { const start = c.context === "recent" ? Math.max(1, round - 1) : 1; return c.responses.filter(r => r.round >= start && r.round < round && r.status === "SUBMITTED").map(r => `${r.round}:${r.participantId}:${provenanceOf(r).authoritativeCaptureId || "legacy-unknown"}`); }
export function addPromptVersion(r: Response, kind: "generated" | "edited" | "copied", text: string, refs: string[], sourceSnapshotId: string | null = null): { response: Response; snapshot: PromptSnapshot } { const p = provenanceOf(r); const snapshot: PromptSnapshot = { id: id(), kind, text, createdAt: now(), templateVersion: promptTemplateVersion, contextReferences: refs, sourceSnapshotId, actor: kind === "generated" ? "system" : "administrator" }; return { response: { ...r, provenance: { ...p, prompts: [...p.prompts, snapshot] } }, snapshot }; }
export function ensurePrompt(r: Response, generated: string, actual: string, refs: string[]) { let next = r; let p = provenanceOf(next); let generatedSnapshot = [...p.prompts].reverse().find(s => s.kind === "generated" && s.text === generated && JSON.stringify(s.contextReferences) === JSON.stringify(refs)); if (!generatedSnapshot) { const added = addPromptVersion(next, "generated", generated, refs); next = added.response; generatedSnapshot = added.snapshot; } p = provenanceOf(next); let current = actual === generated ? generatedSnapshot : [...p.prompts].reverse().find(s => s.kind === "edited" && s.text === actual && s.sourceSnapshotId === generatedSnapshot!.id); if (!current) { const added = addPromptVersion(next, "edited", actual, refs, generatedSnapshot.id); next = added.response; current = added.snapshot; } return { response: next, generated: generatedSnapshot, current }; }
export async function copyPromptVersion(r: Response, generated: string, actual: string, refs: string[], write: (text: string) => Promise<void>): Promise<Response> {
  await write(actual);
  const history = provenanceOf(r);
  const authoritative = history.captures.find(c => c.id === history.authoritativeCaptureId);
  const historical = r.submitted && actual === r.actualPrompt ? history.prompts.find(p => p.id === authoritative?.promptSnapshotId && p.text === actual) : undefined;
  if (historical) {
    const copy: PromptSnapshot = { id: id(), kind: "copied", text: actual, createdAt: now(), templateVersion: historical.templateVersion, contextReferences: historical.contextReferences, sourceSnapshotId: historical.id, actor: "administrator" };
    return { ...r, provenance: { ...history, prompts: [...history.prompts, copy] } };
  }
  const prepared = ensurePrompt(r, generated, actual, refs);
  return addPromptVersion(prepared.response, "copied", actual, refs, prepared.current.id).response;
}
export function resolvePromptSelection(r: Response, generated: string, actual: string, refs: string[], selected: string) {
  const lastCopy = [...provenanceOf(r).prompts].reverse().find(s => s.kind === "copied");
  if (lastCopy && lastCopy.text !== actual && !selected) throw new Error("The edited prompt differs from the last copied prompt. Select the version used.");
  const prepared = ensurePrompt(r, generated, actual, refs);
  const chosen = selected === "current" ? prepared.current.id : selected || (lastCopy?.text === actual ? lastCopy.id : prepared.current.id);
  if (chosen !== prepared.current.id && !provenanceOf(prepared.response).prompts.some(s => s.id === chosen && s.kind === "copied")) throw new Error("Select an available prompt version.");
  return { ...prepared, chosen };
}
export function submitCapture(c: ManualCouncil, r: Response, generated: string, promptId: string, kind: "corrected-capture" | "new-response", reason: string, moderator: boolean): ManualCouncil {
  assertCouncilWritable(c);
  if (!r.draft.trim()) throw new Error("A response cannot be empty.");
  const p = provenanceOf(r); if (!p.prompts.some(s => s.id === promptId)) throw new Error("Select a prompt snapshot.");
  if (r.submitted && !reason.trim()) throw new Error("Provide a reason for the new capture.");
  const timestamp = now(); const prior = p.authoritativeCaptureId;
  const capture = { id: id(), kind: prior ? kind : "initial" as const, text: r.draft, createdAt: timestamp, reason: prior ? reason.trim() : null, actor: "administrator" as const, previousVersionId: prior, promptSnapshotId: promptId, promptUsage: "administrator-confirmed" as const };
  const revisions = r.submitted ? [...r.revisions, { text: r.submitted, prompt: r.actualPrompt, generatedPrompt: r.generatedPrompt, submittedAt: r.submittedAt, revision: r.revisions.length + 1 }] : r.revisions;
  const chosen = p.prompts.find(s => s.id === promptId)!;
  const nextResponse: Response = { ...r, draft: r.draft, submitted: r.draft, status: "SUBMITTED", generatedPrompt: generated, actualPrompt: chosen.text, submittedAt: timestamp, updatedAt: timestamp, revisions, provenance: { ...p, captures: [...p.captures, capture], authoritativeCaptureId: capture.id } };
  let next = moderator ? { ...c, moderator: nextResponse, status: "UNDER_REVIEW" as const, completedAt: "" } : setResponse(c, nextResponse);
  if (!moderator && r.submitted) next = { ...next, responses: next.responses.map(x => x.round > r.round && x.submitted ? { ...x, status: "NEEDS_REVIEW" } : x), moderator: next.moderator.submitted ? { ...next.moderator, status: "NEEDS_REVIEW" } : next.moderator, status: "IN_DISCUSSION", completedAt: "" };
  if (!moderator && Array.from({ length: next.rounds }, (_, i) => roundComplete(next, i + 1)).every(Boolean)) next.status = next.moderator.status === "SUBMITTED" ? "UNDER_REVIEW" : "MODERATION_PENDING";
  return next;
}
export function addEditorial(r: Response, text: string, reason: string): Response { const p = provenanceOf(r); if (!p.authoritativeCaptureId || !text.trim() || !reason.trim()) throw new Error("An authoritative capture, editorial text and reason are required."); const item = { id: id(), text, reason: reason.trim(), createdAt: now(), actor: "administrator" as const, sourceCaptureId: p.authoritativeCaptureId, previousEditorialId: p.editorials.at(-1)?.id || null }; return { ...r, draft: r.submitted, provenance: { ...p, editorials: [...p.editorials, item] } }; }
export function validateProvenance(r: Response): void {
  const p = r.provenance; if (!p) return;
  if (p.schema !== 1 || !Array.isArray(p.prompts) || !Array.isArray(p.captures) || !Array.isArray(p.editorials)) throw new Error("Invalid provenance schema.");
  const all = [...p.prompts, ...p.captures, ...p.editorials];
  if (all.some(v => !v || typeof v.id !== "string" || !v.id || typeof v.text !== "string") || new Set(all.map(v => v.id)).size !== all.length) throw new Error("Invalid or duplicate provenance IDs.");
  for (const [i, s] of p.prompts.entries()) if (!["generated", "edited", "copied", "legacy-generated", "legacy-submission", "legacy-edit"].includes(s.kind) || !(s.createdAt === null || typeof s.createdAt === "string") || !(s.templateVersion === null || typeof s.templateVersion === "string") || !(s.contextReferences === null || (Array.isArray(s.contextReferences) && s.contextReferences.every(x => typeof x === "string"))) || !(s.sourceSnapshotId === null || p.prompts.slice(0, i).some(x => x.id === s.sourceSnapshotId)) || !["system", "administrator", "unknown"].includes(s.actor)) throw new Error("Invalid prompt snapshot.");
  for (const [i, v] of p.captures.entries()) if (!["initial", "corrected-capture", "new-response", "legacy"].includes(v.kind) || !(v.createdAt === null || typeof v.createdAt === "string") || !(v.reason === null || typeof v.reason === "string") || !["administrator", "unknown"].includes(v.actor) || !["administrator-confirmed", "unknown"].includes(v.promptUsage) || !(v.promptSnapshotId === null || p.prompts.some(s => s.id === v.promptSnapshotId)) || (v.promptUsage === "administrator-confirmed" && v.promptSnapshotId === null) || !(v.previousVersionId === null || p.captures.slice(0, i).some(x => x.id === v.previousVersionId))) throw new Error("Invalid response capture.");
  for (const [i, e] of p.editorials.entries()) if (typeof e.createdAt !== "string" || typeof e.reason !== "string" || e.actor !== "administrator" || !p.captures.some(v => v.id === e.sourceCaptureId) || !(e.previousEditorialId === null || p.editorials.slice(0, i).some(v => v.id === e.previousEditorialId))) throw new Error("Invalid editorial version.");
  if (p.authoritativeCaptureId !== null && !p.captures.some(v => v.id === p.authoritativeCaptureId && v.text === r.submitted)) throw new Error("Authoritative capture does not match the discussion response.");
  if (r.submitted && !p.authoritativeCaptureId) throw new Error("Submitted response is missing an authoritative capture.");
}
export function assertAppendOnly(previous: Response, next: Response) {
  if (next.revisions.length < previous.revisions.length || previous.revisions.some((value, i) => JSON.stringify(value) !== JSON.stringify(next.revisions[i]))) throw new Error("Historical response revisions are immutable.");
  const legacyChanged = previous.submitted !== next.submitted || previous.generatedPrompt !== next.generatedPrompt || previous.actualPrompt !== next.actualPrompt || previous.promptEdit !== next.promptEdit;
  const a = previous.provenance || (legacyChanged ? provenanceOf(previous) : undefined);
  if (!a || (!previous.provenance && !a.prompts.length && !a.captures.length)) return;
  const b = next.provenance; if (!b) throw new Error("Existing provenance cannot be removed.");
  for (const key of ["prompts", "captures", "editorials"] as const) if (b[key].length < a[key].length || a[key].some((value, i) => JSON.stringify(value) !== JSON.stringify(b[key][i]))) throw new Error("Historical provenance versions are immutable.");
}
