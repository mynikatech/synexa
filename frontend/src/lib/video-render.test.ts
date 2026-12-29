import { describe, expect, it } from "vitest";
import { validateVideoScript } from "./video";
import { renderAccessAllowed, renderSceneNumber, validRenderId, validateRenderRequest } from "./video-render";

const script = {
  format: "synexa-video-script", schema: 1, councilReference: "SYN-000004",
  title: "Test video", topic: "Should schools adopt a four-day week?", language: "English",
  layout: "landscape",
  speakers: [{ id: "moderator", label: "Moderator", voice: 0 }, { id: "participant-1", label:"Alpha", voice: 1 }],
  scenes: [{ id: "scene-001", speakerId: "moderator", round: null, headline: "Opening", narration: "Welcome to Synexa." }],
};
const request = { approved: true, script, mode: "windows", fullHD: true };
const headers = (host = "localhost:3000", origin = "http://localhost:3000", contentType = "application/json") =>
  new Headers({ host, origin, "content-type": contentType });

describe("local video renderer", () => {
  it("requires explicit localhost opt-in and guards against cross-origin mutation", () => {
    expect(renderAccessAllowed(headers(), true, true)).toBe(true);
    expect(renderAccessAllowed(headers(), false, true)).toBe(false);
    expect(renderAccessAllowed(headers("evil.test"), true, true)).toBe(false);
    expect(renderAccessAllowed(headers("localhost:3000", "https://evil.test"), true, true)).toBe(false);
    expect(renderAccessAllowed(headers("localhost:3000", "http://localhost:3000", "text/plain"), true, true)).toBe(false);
    expect(renderAccessAllowed(new Headers({host: "localhost:3000"}), true, true)).toBe(false);
    expect(renderAccessAllowed(new Headers({host: "localhost:3000"}), true)).toBe(true);
    expect(renderAccessAllowed(headers("127.0.0.1:3000", "http://127.0.0.1:3000"), true, true)).toBe(true);
  });
  it("requires review, supported mode, boolean resolution and valid script", () => {
    expect(validateRenderRequest(request, "win32")).toEqual({ script:validateVideoScript(script), mode:"windows", fullHD:true });
    expect(()=>validateRenderRequest({...request, approved:false}, "win32")).toThrow(/Approve/);
    expect(()=>validateRenderRequest(request, "linux")).toThrow(/Windows/);
    expect(()=>validateRenderRequest({...request, mode:"--audio-dir"}, "win32")).toThrow(/mode/);
    expect(()=>validateRenderRequest({...request, fullHD:"false"}, "win32")).toThrow(/resolution/);
    expect(()=>validateRenderRequest({...request,script:{...script, scenes:[]}}, "win32")).toThrow(/script/);
  });
  it("projects only allowed script fields and rejects unsafe ids", () => {
    const validated = validateRenderRequest({...request, script:{...script, secret:"PRIVATE", output:"../../test"}}, "win32");
    expect(validated.script).toEqual(validateVideoScript(script));
    expect(validated.script.presentation).toBe("recap");
    expect(validated.script.speakers[0].voiceId).toBe("host");
    expect(validRenderId("3cc9cb8b-cd51-40b0-a94f-0c618029dd67")).toBe(true);
    expect(validRenderId("../status.json")).toBe(false);
    expect(()=>validateRenderRequest({...request, script:{...script, scenes:[{...script.scenes[0],id:"../test"}]}}, "win32")).toThrow();
  });
  it("accepts English and Hindi neural speech, blocks other languages",()=>{
    expect(validateRenderRequest({...request,mode:"kokoro"},"linux").mode).toBe("kokoro");
    expect(validateRenderRequest({...request,mode:"kokoro",script:{...script,language:"Hindi"}},"linux").mode).toBe("kokoro");
    expect(()=>validateRenderRequest({...request,mode:"kokoro",script:{...script,language:"French"}},"linux")).toThrow(/English and Hindi/);
  });
  it("allows one bounded, matching recording per reel scene and rejects paths/duplicates",()=>{
    const reel={...script,presentation:"reel",layout:"portrait"};
    const rec={id:"scene-001",ext:"wav",base64:"UklGRgAAAAA="};
    const draft={...request,script:reel,mode:"recorded",recordings:[rec]};
    expect(validateRenderRequest(draft,"linux").recordings).toEqual([rec]);
    expect(()=>validateRenderRequest({...draft,script},"linux")).toThrow(/reels only/);
    expect(()=>validateRenderRequest({...draft,recordings:[{...rec,id:"../bad"}]},"linux")).toThrow(/Invalid/);
    expect(()=>validateRenderRequest({...draft,recordings:[{...rec,ext:"exe"}]},"linux")).toThrow(/Invalid/);
    expect(()=>validateRenderRequest({...draft,recordings:[]},"linux")).toThrow(/one WAV or MP3/);
    expect(()=>validateRenderRequest({...draft,recordings:[{...rec,base64:"bad!!"}]},"linux")).toThrow(/Invalid/);
  });
  it("accepts only bounded progress for the current scene count", () => {
    expect(renderSceneNumber("Rendering scene 3/4: scene-003 (4.0s)", 4)).toBe(3);
    expect(renderSceneNumber("Rendering scene 5/4: scene-005", 4)).toBeUndefined();
    expect(renderSceneNumber("Rendering scene 1/10: scene-001", 4)).toBeUndefined();
    expect(renderSceneNumber("Saved file", 4)).toBeUndefined();
  });
});
