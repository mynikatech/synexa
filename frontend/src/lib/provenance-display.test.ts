import { describe, expect, it } from "vitest";
import { emptyResponse } from "./manual";
import { addPromptVersion, provenanceOf } from "./provenance";
import { hasUnknownLegacy, historyCounts, localTimestamp, promptLabels } from "./provenance-display";

describe("provenance display", () => {
  it("labels versions and copy events without exposing identifiers", () => {
    let r = emptyResponse("participant", 1);
    r = addPromptVersion(r, "generated", "a", []).response;
    r = addPromptVersion(r, "edited", "b", []).response;
    r = addPromptVersion(r, "copied", "b", []).response;
    r = addPromptVersion(r, "copied", "b", []).response;
    const history = provenanceOf(r), labels = promptLabels(history.prompts);
    expect([...labels.values()]).toEqual(["Generated 1", "Edited 1", "Copy 1", "Copy 2"]);
    expect(historyCounts(history)).toEqual({ generated: 1, edited: 1, copies: 2, legacyRecorded: 0 });
    expect(hasUnknownLegacy(history)).toBe(false);
    expect([...labels.values()].join(" ")).not.toContain(history.prompts[0].id);
  });
  it("flags legacy provenance only when present", () => {
    const legacy = { ...emptyResponse("participant", 1), submitted: "answer", actualPrompt: "prompt" };
    expect(hasUnknownLegacy(provenanceOf(legacy))).toBe(true);
    expect(hasUnknownLegacy(provenanceOf(emptyResponse("participant", 1)))).toBe(false);
    expect(historyCounts(provenanceOf(legacy)).legacyRecorded).toBe(1);
  });
  it("formats dates for the local timezone and handles missing or invalid dates", () => {
    const value = "2026-12-27T12:34:00.000Z";
    const expected = new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" }).format(new Date(value));
    expect(localTimestamp(value)).toBe(expected);
    expect(localTimestamp(null)).toBe("Time unknown");
    expect(localTimestamp("not-a-date")).toBe("Time unavailable");
  });
});
