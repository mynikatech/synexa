import { describe, expect, it } from "vitest";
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
    expect(validateRenderRequest(request, "win32")).toEqual({ script, mode:"windows", fullHD:true });
    expect(()=>validateRenderRequest({...request, approved:false}, "win32")).toThrow(/Approve/);
    expect(()=>validateRenderRequest(request, "linux")).toThrow(/Windows/);
    expect(()=>validateRenderRequest({...request, mode:"--audio-dir"}, "win32")).toThrow(/mode/);
    expect(()=>validateRenderRequest({...request, fullHD:"false"}, "win32")).toThrow(/resolution/);
    expect(()=>validateRenderRequest({...request,script:{...script, scenes:[]}}, "win32")).toThrow(/script/);
  });
  it("projects only allowed script fields and rejects unsafe ids", () => {
    const validated = validateRenderRequest({...request, script:{...script, secret:"PRIVATE", output:"../../test"}}, "win32");
    expect(validated.script).toEqual(script);
    expect(validRenderId("3cc9cb8b-cd51-40b0-a94f-0c618029dd67")).toBe(true);
    expect(validRenderId("../status.json")).toBe(false);
    expect(()=>validateRenderRequest({...request, script:{...script, scenes:[{...script.scenes[0],id:"../test"}]}}, "win32")).toThrow();
  });
  it("accepts only bounded progress for the current scene count", () => {
    expect(renderSceneNumber("Rendering scene 3/4: scene-003 (4.0s)", 4)).toBe(3);
    expect(renderSceneNumber("Rendering scene 5/4: scene-005", 4)).toBeUndefined();
    expect(renderSceneNumber("Rendering scene 1/10: scene-001", 4)).toBeUndefined();
    expect(renderSceneNumber("Saved file", 4)).toBeUndefined();
  });
});
