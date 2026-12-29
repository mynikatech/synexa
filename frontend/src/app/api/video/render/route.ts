import { NextResponse } from "next/server";
import { renderAccessAllowed, validateRenderRequest } from "../../../../lib/video-render";
import { getRenderJob, renderDownload, startRender, renderActive } from "../../../../lib/video-render-server";

import { neuralAssetsAvailable, generateVoicePreview, generateCastPreview } from "../../../../lib/voice-preview-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
function json(value: unknown, status = 200) {
  return NextResponse.json(value, { status, headers: { "Cache-Control": "no-store" } });
}
const enabled = () => process.env.SYNEXA_LOCAL_RENDER === "1";
export async function GET(request: Request) {
  if (!renderAccessAllowed(request.headers, enabled())) return json({ enabled: false }, 403);
  const params = new URL(request.url).searchParams;
  const id = params.get("id");
  const format = params.get("file");
  if (!id && !format) return json({ enabled: true, platform: process.platform, neuralAssets:neuralAssetsAvailable() });
  if (!id || (format !== null && format !== "mp4" && format !== "srt")) return json({ error: "Invalid render request." }, 400);
  try {
    if (format) return renderDownload(id, format as "mp4" | "srt") ?? json({ error: "Output not ready." }, 404);
    const job = getRenderJob(id);
    return job ? json({ job }) : json({ error: "Render not found." }, 404);
  } catch {
    return json({ error: "Could not read the local render. Check the output folder." }, 500);
  }
}

export async function POST(request: Request) {
  if (!renderAccessAllowed(request.headers, enabled(), true)) return json({ error: "Local rendering is disabled or the request origin is not allowed." }, 403);
  // Bound the body even when Content-Length is missing.
  const reader = request.body?.getReader();
  if (!reader) return json({ error: "A render request is required." }, 400);
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 9 * 1024 * 1024) {
        await reader.cancel();
        return json({ error: "Render request exceeds 9 MB." }, 413);
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    const parsed=JSON.parse(text);
    if(size>1024*1024&&parsed?.mode!=="recorded")return json({error:"Render request exceeds 1 MB."},413);
    if(parsed && typeof parsed==="object" && (parsed.action==="voice-preview"||parsed.action==="cast-preview")){
      if(renderActive())return json({error:"Wait for the current video render to finish."},409);
      const audio=parsed.action==="cast-preview"?await generateCastPreview(parsed.cast,parsed.language):await generateVoicePreview(parsed.voiceId,parsed.speed,parsed.language);
      return new Response(new Uint8Array(audio), {headers:{"Content-Type":"audio/wav","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
    }
    const { script, mode, fullHD, recordings } = validateRenderRequest(parsed, process.platform);
    return json({ job: startRender(script, mode, fullHD, recordings) }, 202);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Could not start render." }, 400);
  }
}
