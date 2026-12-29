import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { renderSceneNumber, validRenderId, type RenderJob, type RenderMode } from "./video-render";
import type { VideoScript } from "./video";
import { neuralAssetsAvailable,voicePreviewActive } from "./voice-preview-server";

const videoDir = path.resolve(process.cwd(), "../video");
const outputDir = path.join(videoDir, "output", "gui-jobs");
const renderer = path.join(videoDir, "render_video.py");
type Runtime = { active?: RenderJob };
// Retain the single-render lock across Next development module reloads.
const root = globalThis as typeof globalThis & { synexaRenderRuntime?: Runtime };
const runtime = root.synexaRenderRuntime ??= {};

function jobDir(id: string) {
  if (!validRenderId(id)) throw new Error("Invalid render ID.");
  return path.join(outputDir, id);
}
function persist(job: RenderJob) {
  writeFileSync(path.join(jobDir(job.id), "status.json"), JSON.stringify(job), "utf8");
}
function resultPath(id: string, format: "mp4" | "srt") {
  return path.join(jobDir(id), "video." + format);
}
function completeFiles(id: string) {
  return (["mp4", "srt"] as const).every(format => {
    try { return statSync(resultPath(id, format)).size > 0; } catch { return false; }
  });
}

export function getRenderJob(id: string): RenderJob | null {
  if (!validRenderId(id)) return null;
  if (runtime.active?.id === id) return runtime.active;
  const status = path.join(jobDir(id), "status.json");
  if (!existsSync(status)) return null;
  const job = JSON.parse(readFileSync(status, "utf8")) as RenderJob;
  if (job.state === "running") {
    job.state = "interrupted";
    job.message = "The local server restarted before this render finished. Generate again.";
    persist(job);
  }
  if (job.state === "succeeded" && !completeFiles(id)) {
    job.state = "failed";
    job.message = "The output files are missing. Generate again.";
    persist(job);
  }
  return job;
}

export function renderActive(){return runtime.active?.state==="running";}

export function startRender(script: VideoScript, mode: RenderMode, fullHD: boolean, recordings?:Array<{id:string;ext:"wav"|"mp3";base64:string}>): RenderJob {
  if (voicePreviewActive()) throw new Error("Wait for the voice preview to finish.");
  if (mode==="kokoro"&&!neuralAssetsAvailable()) throw new Error("Kokoro model files not installed. Run video/setup-kokoro.ps1.");
  if (runtime.active?.state === "running") throw new Error("Another video is rendering. Wait for it to finish.");
  if (!existsSync(renderer)) throw new Error("Local Python renderer not found. Start Synexa from the frontend directory.");
  const job: RenderJob = {
    id: randomUUID(), councilReference: script.councilReference, title: script.title, presentation:script.presentation, mode, fullHD,
    state: "running", scene: 0, total: script.scenes.length, startedAt: new Date().toISOString(),
    message: mode === "preview" ? "Preparing silent preview…" : "Generating narration and measuring audio…",
  };
  const dir = jobDir(job.id);
  mkdirSync(dir, { recursive: true });
  const manifest = path.join(dir, "script.json");
  writeFileSync(manifest, JSON.stringify(script), "utf8");
  if(mode==="recorded"){
    if(!recordings||recordings.length!==script.scenes.length)throw new Error("Missing scene recordings.");
    const audioDir=path.join(dir,"recorded-audio");
    mkdirSync(audioDir,{recursive:true});
    for(const rec of recordings){
      const bytes=Buffer.from(rec.base64,"base64");
      // Basic container signature in addition to ffprobe validation in Python.
      const wave=bytes.subarray(0,4).toString()==="RIFF"&&bytes.subarray(8,12).toString()==="WAVE";
      const mp3=bytes.subarray(0,3).toString()==="ID3"||(bytes.length>=2&&bytes[0]===255&&(bytes[1]&224)===224);
      if(rec.ext==="wav"?!wave:!mp3)throw new Error("Invalid "+rec.ext+" recording: "+rec.id);
      writeFileSync(path.join(audioDir,rec.id+"."+rec.ext),bytes);
    }
  }
  persist(job);
  runtime.active = job;
  let stderr = "";
  let stdout = "";
  function update() {
    // A disk or permission issue must not crash the Next process.
    try { persist(job); } catch (error) { console.error("Could not write render status:", error); }
  }
  function finish(state: "succeeded" | "failed", message: string) {
    if (job.state !== "running") return;
    job.state = state;
    job.message = message;
    if (state === "succeeded") job.scene = job.total;
    update();
    if (runtime.active?.id === job.id) delete runtime.active;
  }
  const flag = mode === "kokoro" ? "--tts-kokoro" : mode === "windows" ? "--tts-windows" : mode === "flite" ? "--tts-flite" : "--preview";
  const args = ["-u", renderer, manifest, "--output", resultPath(job.id, "mp4"), ...(mode==="recorded"?["--audio-dir",path.join(dir,"recorded-audio")]:[flag]), ...(fullHD ? ["--full-hd"] : [])];
  try {
    const child = spawn(process.env.SYNEXA_PYTHON || (process.platform === "win32" ? "python" : "python3"), args, {
      cwd: videoDir, shell: false, windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, PYTHONIOENCODING: "utf-8" },
    });
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      stdout += chunk;
      const lines = stdout.split(/\r?\n/);
      stdout = (lines.pop() ?? "").slice(-8192);
      for (const line of lines) {
        const voice=/^Synthesizing voice (\d+)\/(\d+):/.exec(line);
        if(voice){job.message="Generating neural narration "+voice[1]+" of "+voice[2]+"…";update();}
        const scene = renderSceneNumber(line, job.total);
        if (scene !== undefined) {
          job.scene = scene;
          job.message = "Rendering scene " + scene + " of " + job.total + "…";
          if (scene === job.total) job.message += " Finalising MP4 after this scene.";
          update();
        }
      }
    });
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => { stderr = (stderr + chunk).slice(-4000); });
    child.on("error", error => finish("failed", "Could not start Python: " + error.message));
    child.on("close", code => {
      if (code === 0 && completeFiles(job.id)) finish("succeeded", "Video and subtitles are ready.");
      else finish("failed", stderr.trim() || "Renderer stopped without a complete output (exit: " + code + ").");
    });
  } catch (error) {
    finish("failed", error instanceof Error ? error.message : "Could not start local render.");
  }
  return job;
}

export function renderDownload(id: string, format: "mp4" | "srt") {
  const job = getRenderJob(id);
  if (!job || job.state !== "succeeded") return null;
  const file = resultPath(id, format);
  const name = job.councilReference.replace(/[^a-zA-Z0-9_-]/g, "_") + (job.presentation==="reel"?"-reel":job.presentation==="condensed"?"-youtube":"-video")+(job.mode === "preview" ? "-preview" : "") + "." + format;
  return new Response(Readable.toWeb(createReadStream(file)) as ReadableStream<Uint8Array>, {
    headers: {
      "Content-Type": format === "mp4" ? "video/mp4" : "application/x-subrip; charset=utf-8",
      "Content-Disposition": 'attachment; filename="' + name + '"',
      "Content-Length": String(statSync(file).size),
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
