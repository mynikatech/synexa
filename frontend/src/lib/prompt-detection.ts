/** Compare normalized full text, rather than flagging a short quotation in an answer. */
export function looksLikePrompt(draft: string, candidates: string[]): boolean {
  const normalize = (value: string) => value.trim().replace(/\s+/gu, " ").toLowerCase();
  const value = normalize(draft);
  if (!value) return false;
  return candidates.some(candidate => {
    const prompt = normalize(candidate);
    if (!prompt) return false;
    if (value === prompt) return true;
    // A nearly complete prompt with a small amount of added/removed text.
    if (Math.min(prompt.length, value.length) < 120 ||
        Math.min(prompt.length, value.length) / Math.max(prompt.length, value.length) < 0.88) return false;
    if (value.includes(prompt) || prompt.includes(value)) return true;
    const tokens = (text: string) => {
      const words = text.split(" ");
      const counts = new Map<string, number>();
      for (let i = 0; i + 2 < words.length; i++) {
        const key = words.slice(i, i + 3).join(" ");
        counts.set(key, (counts.get(key) || 0) + 1);
      }
      return counts;
    };
    const a = tokens(value), b = tokens(prompt);
    let overlap = 0, totalA = 0, totalB = 0;
    for (const [key, count] of a) { totalA += count; overlap += Math.min(count, b.get(key) || 0); }
    for (const count of b.values()) totalB += count;
    return 2 * overlap / Math.max(1, totalA + totalB) >= 0.92;
  });
}
