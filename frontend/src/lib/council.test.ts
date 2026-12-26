import { describe, it, expect } from "vitest";
import { simulatedProvider, totalSteps, validateSetup, type Council, type Setup } from "./council";

const setup: Setup = { question: "How should we approach this?", participants: ["OpenAI", "Claude"], mode: "Research", rounds: 2 };
describe("council setup", () => {
  it("accepts a valid setup and rejects invalid input", () => {
    expect(validateSetup(setup)).toBeNull();
    expect(validateSetup({ ...setup, question: "short" })).toBeTruthy();
    expect(validateSetup({ ...setup, participants: ["OpenAI"] })).toBeTruthy();
    expect(validateSetup({ ...setup, rounds: 4 })).toBeTruthy();
  });
});
describe("simulation", () => {
  it("produces openings, configured challenge rounds, and a synthesis", () => {
    const council: Council = { ...setup, id: "1", createdAt: "", status: "running", entries: [] };
    const entries = Array.from({ length: totalSteps(council) }, (_, i) => simulatedProvider.respond(council, i));
    expect(entries).toHaveLength(7);
    expect(entries[0].phase).toBe("Opening statements");
    expect(entries[4].phase).toBe("Challenges · Round 2");
    expect(entries[6].speaker).toBe("Moderator");
  });
});
