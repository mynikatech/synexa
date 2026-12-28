import { validateVideoScript } from "./video";

export type RenderMode = "windows" | "flite" | "preview";
export type RenderState = "running" | "succeeded" | "failed" | "interrupted";
export type RenderJob = {
  id: string;
  councilReference: string;
  title: string;
  mode: RenderMode;
  fullHD: boolean;
  state: RenderState;
  scene: number;
  total: number;
  startedAt: string;
  message: string;
};

export function renderAccessAllowed(headers: Headers, enabled: boolean, mutation = false) {
  if (!enabled) return false;
  const host = headers.get("host");
  // No proxy trust, arbitrary hosts, or cross-site POSTs.
  if (host !== "localhost:3000" && host !== "127.0.0.1:3000") return false;
  const origin = headers.get("origin");
  return (origin === null ? !mutation : origin === "http://" + host)
    && (!mutation || headers.get("content-type")?.split(";")[0].trim().toLowerCase() === "application/json");
}

export function validateRenderRequest(value: unknown, platform: string) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid render request.");
  const v = value as Record<string, unknown>;
  if (v.approved !== true) throw new Error("Approve the script before generating a video.");
  if (v.mode !== "windows" && v.mode !== "flite" && v.mode !== "preview") throw new Error("Choose a supported narration mode.");
  if (v.mode === "windows" && platform !== "win32") throw new Error("Windows voices require Windows.");
  if (typeof v.fullHD !== "boolean") throw new Error("Choose a supported resolution.");
  return { script: validateVideoScript(v.script), mode: v.mode as RenderMode, fullHD: v.fullHD };
}

export function renderSceneNumber(line: string, total: number): number | undefined {
  const match = /^Rendering scene (\d+)\/(\d+):/.exec(line);
  if (!match || Number(match[2]) !== total) return;
  const n = Number(match[1]);
  return n >= 1 && n <= total ? n : undefined;
}

export function validRenderId(id: string) {
  return /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id);
}
