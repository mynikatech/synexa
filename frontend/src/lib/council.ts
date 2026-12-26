export const providers = ["OpenAI", "Claude", "Gemini", "Future provider"] as const;
export type Provider = typeof providers[number];
export const modes = ["Structured Debate", "Research", "Problem Solving", "Brainstorming"] as const;
export type Mode = typeof modes[number];
export type Entry = { phase: string; speaker: string; text: string };
export type Council = { id: string; question: string; participants: Provider[]; mode: Mode; rounds: number; createdAt: string; status: "running" | "completed" | "cancelled"; entries: Entry[] };
export type Setup = Pick<Council, "question" | "participants" | "mode" | "rounds">;

export function validateSetup(setup: Setup): string | null {
  if (setup.question.trim().length < 10) return "Please enter a question of at least 10 characters.";
  if (setup.question.trim().length > 500) return "Please keep your question under 500 characters.";
  if (setup.participants.length < 2 || new Set(setup.participants).size !== setup.participants.length || setup.participants.some(p => !providers.includes(p))) return "Select at least two different participants.";
  if (!modes.includes(setup.mode)) return "Select a discussion mode.";
  if (!Number.isInteger(setup.rounds) || setup.rounds < 1 || setup.rounds > 3) return "Choose between 1 and 3 rounds.";
  return null;
}

// A provider can later replace this interface without changing the discussion UI.
export interface DiscussionProvider { respond(council: Council, index: number): Entry; }
export const simulatedProvider: DiscussionProvider = {
  respond(council, index) {
    const count = council.participants.length;
    if (index < count) return { phase: "Opening statements", speaker: council.participants[index], text: ["I would begin by clarifying the goal and the evidence needed to evaluate it.", "A useful first step is to consider the people affected and the trade-offs involved.", "I suggest breaking the question into smaller assumptions that can be tested.", "An alternative perspective is to explore the practical constraints before choosing a direction."][index % 4] };
    if (index < count * (council.rounds + 1)) {
      const offset = index - count;
      return { phase: `Challenges · Round ${Math.floor(offset / count) + 1}`, speaker: council.participants[offset % count], text: ["That approach is promising, but what evidence would change our conclusion? We should test the assumptions before committing.", "I would challenge the implied trade-off: a small experiment might reveal an option that balances both priorities.", "The proposal needs a clearer measure of success and a plan for unintended consequences.", "We should also consider what happens if the initial assumptions do not hold."][offset % 4] };
    }
    return { phase: "Moderator’s synthesis", speaker: "Moderator", text: "The perspectives point toward a measured approach: clarify the objective, examine the evidence, and test a small next step. Agreement: assumptions and outcomes should be made explicit. Disagreement: the council places different weight on immediate action versus further research." };
  },
};
export function totalSteps(council: Pick<Council, "participants" | "rounds">) { return council.participants.length * (council.rounds + 1) + 1; }
