"use client";
import { useState } from "react";
import { type Response } from "@/lib/manual";
import { provenanceOf } from "@/lib/provenance";
import { hasUnknownLegacy, historyCounts, localTimestamp, promptLabels } from "@/lib/provenance-display";

export function ProvenanceHistory({ response }: { response: Response }) {
  const history = provenanceOf(response);
  const [left, setLeft] = useState(""); const [right, setRight] = useState("");
  const prompts = history.prompts; const labels = promptLabels(prompts); const counts = historyCounts(history);
  const a = prompts.find(p => p.id === left); const b = prompts.find(p => p.id === right);
  const captureLabel = (id: string) => { const index = history.captures.findIndex(c => c.id === id); return index < 0 ? "Unknown capture" : `Capture ${index + 1}`; };
  return <details className="provenance-history"><summary>Prompt and response history ({counts.generated} generated · {counts.edited} edited · {counts.copies} copies{counts.legacyRecorded ? ` · ${counts.legacyRecorded} legacy recorded` : ""} · {history.captures.length} captures · {history.editorials.length} editorial versions)</summary>
    {hasUnknownLegacy(history) && <p className="warning">Some legacy history has unknown provenance.</p>}
    <p className="manual-help">Copy events record a successful local clipboard operation; external usage is not verified.</p>
    <h3>Prompt versions and copy events</h3>{prompts.length === 0 && <p>No prompt versions recorded yet.</p>}{prompts.map(p => <details key={p.id}><summary>{labels.get(p.id)} · {localTimestamp(p.createdAt)}</summary><p>Template: {p.templateVersion || "unknown"} · Actor: {p.actor} · Context: {p.contextReferences === null ? "unknown" : p.contextReferences.length ? `${p.contextReferences.length} reference(s)` : "none"}</p><pre className="preserve">{p.text}</pre></details>)}
    {prompts.length > 1 && <details><summary>Compare prompt versions</summary><label>First version <select value={left} onChange={e => setLeft(e.target.value)}><option value="">Select</option>{prompts.map(p => <option key={p.id} value={p.id}>{labels.get(p.id)} · {localTimestamp(p.createdAt)}</option>)}</select></label><label>Second version <select value={right} onChange={e => setRight(e.target.value)}><option value="">Select</option>{prompts.map(p => <option key={p.id} value={p.id}>{labels.get(p.id)} · {localTimestamp(p.createdAt)}</option>)}</select></label>{a && b && <><p>{a.text === b.text ? "The prompt texts are identical." : "The prompt texts differ."}</p><div className="manual-columns"><textarea readOnly aria-label="First prompt version" value={a.text} /><textarea readOnly aria-label="Second prompt version" value={b.text} /></div></>}</details>}
    <h3>Captured responses</h3>{history.captures.map((v, index) => <details key={v.id}><summary>Capture {index + 1} · {v.kind.replaceAll("-", " ")} · {localTimestamp(v.createdAt)}{v.id === history.authoritativeCaptureId ? " · authoritative" : ""}</summary><p>Actor: {v.actor} · Reason: {v.reason || "unknown or not supplied"} · Prompt association: {v.promptSnapshotId ? labels.get(v.promptSnapshotId) || "Unknown prompt" : "unknown"} ({v.promptUsage}; external use not verified)</p><pre className="preserve">{v.text}</pre></details>)}
    <h3>Editorial variants</h3>{history.editorials.length === 0 && <p>No editorial variants.</p>}{history.editorials.map((v, index) => <details key={v.id}><summary>Editorial {index + 1} · {localTimestamp(v.createdAt)}</summary><p>Reason: {v.reason} · Based on {captureLabel(v.sourceCaptureId)}</p><pre className="preserve">{v.text}</pre></details>)}
  </details>;
}
