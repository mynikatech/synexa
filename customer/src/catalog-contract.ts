// Explicitly public data only. Never import a private council backup here.
export type Category = "World affairs" | "Science & technology" | "Society" | "Economy" | "Sport" | "Education";
export const categories: Category[] = ["World affairs", "Science & technology", "Society", "Economy", "Sport", "Education"];
export type Artwork = "council" | "sport" | "education" | "technology";
export type Position = { alias: string; perspective: string };
export type PublicCouncil = {
  slug: string;
  title: string;
  question: string;
  category: Category;
  language: string;
  publishedAt: string;
  participantCount: number;
  roundCount: number;
  summary: string;
  positions: Position[];
  assessment: string;
  caveats: string;
  artwork: Artwork;
  coverUrl?: string;
  featured: boolean;
  media: { debate?: string; condensed?: string; teaser?: string; youtube?: string };
};
export type PublicCatalog = { schema: 1; councils: PublicCouncil[] };
type RecordValue = Record<string, unknown>;
const record = (x: unknown): RecordValue => {
  if (!x || typeof x !== "object" || Array.isArray(x)) throw new Error("Expected an object.");
  return x as RecordValue;
};
const keys = (x: RecordValue, allowed: string[]) => {
  if (Object.keys(x).some(k => !allowed.includes(k))) throw new Error("Unexpected field in public payload.");
};
function string(x: unknown, name: string, max: number): string {
  if (typeof x !== "string" || !x.trim() || x.length > max) throw new Error("Invalid " + name);
  return x.trim();
}
function integer(x: unknown, name: string, min: number, max: number): number {
  if (typeof x !== "number" || !Number.isInteger(x) || x < min || x > max) throw new Error("Invalid " + name);
  return x;
}
function url(x: unknown): string | undefined {
  if (x === undefined) return undefined;
  const value = string(x, "media URL", 2048);
  let parsed: URL;
  try { parsed = new URL(value); } catch { throw new Error("Invalid media URL."); }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) throw new Error("Public assets require HTTPS URLs.");
  return parsed.href;
}
export function parseCouncil(input: unknown): PublicCouncil {
  const p = record(input);
  keys(p, ["slug","title","question","category","language","publishedAt","participantCount","roundCount","summary","positions","assessment","caveats","artwork","coverUrl","featured","media"]);
  const slug = string(p.slug, "slug", 100);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new Error("Invalid council slug.");
  const category = string(p.category, "category", 50) as Category;
  if (!categories.includes(category)) throw new Error("Unrecognized category.");
  const artwork = string(p.artwork, "artwork", 24) as Artwork;
  if (!["council","sport","education","technology"].includes(artwork)) throw new Error("Invalid artwork.");
  const publishedAt = string(p.publishedAt, "publication date", 40);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(publishedAt) || !Number.isFinite(Date.parse(publishedAt))) throw new Error("Invalid publication date.");
  const participantCount = integer(p.participantCount, "participant count", 2, 8);
  if (!Array.isArray(p.positions) || p.positions.length > participantCount) throw new Error("Invalid positions.");
  const positions = p.positions.map(value => {
    const pos = record(value); keys(pos, ["alias","perspective"]);
    return {alias:string(pos.alias,"alias",60), perspective:string(pos.perspective,"perspective",3000)};
  });
  if (new Set(positions.map(pos=>pos.alias.toLowerCase())).size !== positions.length) throw new Error("Duplicate aliases.");
  const m = record(p.media); keys(m, ["debate","condensed","teaser","youtube"]);
  if (typeof p.featured !== "boolean") throw new Error("Invalid featured flag.");
  const youtube = url(m.youtube);
  if (youtube && !["youtube.com","www.youtube.com","youtu.be","m.youtube.com"].includes(new URL(youtube).hostname)) throw new Error("Invalid YouTube URL.");
  return {
    slug, category, artwork, publishedAt, participantCount, positions, featured:p.featured,
    title:string(p.title,"title",180), question:string(p.question,"question",1000),
    language:string(p.language,"language",40), roundCount:integer(p.roundCount,"round count",1,12),
    summary:string(p.summary,"summary",6000), assessment:string(p.assessment,"assessment",10000),
    caveats:string(p.caveats,"caveats",4000), coverUrl:url(p.coverUrl),
    media:{debate:url(m.debate),condensed:url(m.condensed),teaser:url(m.teaser),youtube}
  };
}
export function parseCatalog(input: unknown): PublicCatalog {
  const p = record(input); keys(p,["schema","councils"]);
  if (p.schema !== 1 || !Array.isArray(p.councils) || p.councils.length > 1000) throw new Error("Invalid catalog.");
  const councils = p.councils.map(parseCouncil);
  if (new Set(councils.map(c=>c.slug)).size !== councils.length) throw new Error("Duplicate council slugs.");
  return {schema:1,councils};
}
