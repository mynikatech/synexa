"use client";

import { useEffect, useState } from "react";
import type { VideoScript } from "@/lib/video";
import type { RenderJob, RenderMode } from "@/lib/video-render";

const api = "/api/video/render";
const active = (job: RenderJob | null) => job?.state === "running";

export function VideoRenderPanel({ script, councilId, reviewed }: {
  script: VideoScript; councilId: string; reviewed: boolean;
}) {
  const storageKey = "synexa-video-render-v1:" + councilId;
  const [availability, setAvailability] = useState<"checking" | "ready" | "disabled">("checking");
  const [windows, setWindows] = useState(false);
  const [mode, setMode] = useState<RenderMode>("preview");
  const [fullHD, setFullHD] = useState(true);
  const [jobId, setJobId] = useState("");
  const [job, setJob] = useState<RenderJob | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetch(api, { cache: "no-store" }).then(async response => {
      if (cancelled) return;
      if (!response.ok) { setAvailability("disabled"); return; }
      const info = await response.json();
      if (cancelled) return;
      const isWindows = info.platform === "win32";
      setWindows(isWindows);
      setMode(isWindows ? "windows" : "flite");
      setAvailability("ready");
      try { setJobId(localStorage.getItem(storageKey) ?? ""); } catch { /* rendering works without browser storage */ }
    }).catch(() => { if (!cancelled) setAvailability("disabled"); });
    return () => { cancelled = true; };
  }, [storageKey]);

  useEffect(() => {
    if (!jobId || availability !== "ready") return;
    let cancelled = false;
    let timeout: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const response = await fetch(api + "?id=" + encodeURIComponent(jobId), { cache: "no-store" });
        const data = await response.json();
        if (cancelled) return;
        if (!response.ok) {
          if (response.status === 404) {
            setJob(null); setJobId(""); setError(data.error || "Render not found.");
            try { localStorage.removeItem(storageKey); } catch { /* storage optional */ }
            return;
          }
          throw new Error(data.error || "Could not check render status.");
        }
        const next = data.job as RenderJob;
        if (next.councilReference !== script.councilReference) throw new Error("Render belongs to a different council.");
        setJob(next); setError("");
        if (active(next)) timeout = setTimeout(poll, 1500);
      } catch {
        if (cancelled) return;
        setError("Could not check rendering status. Retrying while the local server is unavailable.");
        timeout = setTimeout(poll, 3000);
      }
    };
    void poll();
    return () => { cancelled = true; clearTimeout(timeout); };
  }, [jobId, availability, storageKey, script.councilReference]);

  async function generate() {
    if (!reviewed || starting || active(job)) return;
    setStarting(true); setError("");
    try {
      const response = await fetch(api, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ script, approved: reviewed, mode, fullHD }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not start video generation.");
      const next = data.job as RenderJob;
      setJob(next); setJobId(next.id);
      try { localStorage.setItem(storageKey, next.id); } catch { /* storage optional */ }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not start video generation.");
    } finally { setStarting(false); }
  }
  const running = starting || !!active(job) || (!!jobId && !job);
  return <section className="manual-stack video-render-panel">
    <h3>Generate video</h3>
    {availability === "checking" && <p role="status">Checking local renderer…</p>}
    {availability === "disabled" && <p className="warning">Local video generation is not enabled. Save your video draft, stop the server and restart from the frontend directory with <code>npm run dev:video</code>. Keep using the same localhost address and port.</p>}
    {availability === "ready" && <>
      <div className="manual-columns">
        <label className="manual-field"><span>Narration</span><select disabled={running} value={mode} onChange={e=>setMode(e.target.value as RenderMode)}>
          {windows && <option value="windows">Windows voices · offline</option>}
          <option value="flite">Flite voices · English offline demo</option>
          <option value="preview">Silent storyboard preview</option>
        </select></label>
        <label className="manual-field"><span>Resolution</span><select disabled={running} value={fullHD?"1080":"720"} onChange={e=>setFullHD(e.target.value==="1080")}>
          <option value="720">720p · faster render</option><option value="1080">1080p · Full HD</option>
        </select></label>
      </div>
      <p className="manual-help">Rendering runs on this computer using Python and FFmpeg. Installed voices may repeat across speakers. No paid AI service is called.</p>
      <button className="button" disabled={!reviewed || running} onClick={generate}>{starting?"Starting…":running?"Rendering…":"Generate video"}</button>
      {!reviewed && <p className="manual-help">Approve the narration above to enable generation.</p>}
    </>}
    {job && <>
      <div className="video-render-status manual-stack" role="status" aria-live="polite">
        <strong>{job.state === "succeeded" ? "Video ready" : job.state === "failed" ? "Render failed" : job.state === "interrupted" ? "Render interrupted" : "Rendering video"} · {job.mode === "preview" ? "Silent preview" : job.mode === "windows" ? "Windows narration" : "Flite narration"}</strong>
        <span>{job.title} · {job.fullHD ? "1080p" : "720p"}</span>
        {active(job) && (job.scene > 0
          ? <progress aria-label="Completed scenes" max={job.total} value={Math.max(0, job.scene - 1)}/>
          : <progress aria-label="Preparing narration"/>)}
        <p>{job.message}</p>
        <span className="manual-help">Output reflects the approved script at the time generation started. Generate again after edits.</span>
      </div>
      {job.state === "succeeded" && <div className="manual-actions">
        <a className="button" href={api+"?id="+encodeURIComponent(job.id)+"&file=mp4"}>Download MP4</a>
        <a className="button secondary" href={api+"?id="+encodeURIComponent(job.id)+"&file=srt"}>Download subtitles (.srt)</a>
      </div>}
    </>}
    {error && <p className="warning" role="alert">{error}</p>}
  </section>;
}
