// Opt-in integration test: needs local Python, Pillow, FFmpeg with libflite.
import { readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { GET, POST } from "../app/api/video/render/route";

const url = "http://localhost:3000/api/video/render";
const headers = { host:"localhost:3000", origin:"http://localhost:3000", "content-type":"application/json" };
const script = JSON.parse(readFileSync("../video/sample-script.json", "utf8"));
const get = (suffix = "") => GET(new Request(url + suffix, { headers }));
const post = (approved = true, origin = headers.origin) => POST(new Request(url, {
  method:"POST", headers:{...headers,origin},
  body:JSON.stringify({ script, approved, mode:"flite", fullHD:false }),
}));

it.skipIf(process.env.SYNEXA_RENDER_SMOKE !== "1")("renders a narrated MP4 and subtitles through the local route", async () => {
  vi.stubEnv("SYNEXA_LOCAL_RENDER", "0");
  expect((await get()).status).toBe(403);
  vi.stubEnv("SYNEXA_LOCAL_RENDER", "1");
  try {
    expect((await get()).status).toBe(200);
    expect((await post(false)).status).toBe(400);
    expect((await post(true,"http://evil.test")).status).toBe(403);
    const result = await post();
    expect(result.status).toBe(202);
    const {job:initial} = await result.json();
    expect((await post()).status).toBe(400);
    let job = initial;
    for (let i = 0; i < 180 && job.state === "running"; i++) {
      await new Promise(resolve=>setTimeout(resolve,1000));
      job = (await (await get("?id="+initial.id)).json()).job;
    }
    expect(job.state,job.message).toBe("succeeded");
    const mp4 = await get("?id="+initial.id+"&file=mp4");
    const srt = await get("?id="+initial.id+"&file=srt");
    expect(mp4.status).toBe(200);
    expect(mp4.headers.get("content-type")).toBe("video/mp4");
    expect(srt.status).toBe(200);
    expect(await srt.text()).toContain("Could a four-day");
    const bytes = Buffer.from(await mp4.arrayBuffer());
    expect(bytes.length).toBeGreaterThan(10000);
    expect(bytes.subarray(4,8).toString()).toBe("ftyp");
    if (process.env.SYNEXA_RENDER_SMOKE_SAVE === "1") writeFileSync(join(tmpdir(),"synexa-gui-smoke.mp4"),bytes);
  } finally { vi.unstubAllEnvs(); }
}, 200000);
