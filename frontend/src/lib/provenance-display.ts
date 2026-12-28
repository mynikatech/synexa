import type { PromptSnapshot, Provenance } from "./manual";

const names: Record<PromptSnapshot["kind"], string> = {
  generated: "Generated", edited: "Edited", copied: "Copy", "legacy-generated": "Legacy generated", "legacy-submission": "Legacy recorded prompt", "legacy-edit": "Legacy edit",
};

export function promptLabels(prompts: PromptSnapshot[]): Map<string, string> {
  const counts = new Map<string, number>();
  return new Map(prompts.map(prompt => { const name = names[prompt.kind]; const number = (counts.get(name) || 0) + 1; counts.set(name, number); return [prompt.id, `${name} ${number}`]; }));
}

export function historyCounts(history: Provenance) {
  return { generated: history.prompts.filter(p => p.kind === "generated" || p.kind === "legacy-generated").length, edited: history.prompts.filter(p => p.kind === "edited" || p.kind === "legacy-edit").length, copies: history.prompts.filter(p => p.kind === "copied").length, legacyRecorded: history.prompts.filter(p => p.kind === "legacy-submission").length };
}

export function hasUnknownLegacy(history: Provenance) { return history.prompts.some(p => p.kind.startsWith("legacy-") || p.actor === "unknown") || history.captures.some(c => c.kind === "legacy" || c.actor === "unknown" || c.promptUsage === "unknown"); }

export function localTimestamp(value: string | null): string {
  if (!value) return "Time unknown";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Time unavailable";
  return new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" }).format(date);
}
