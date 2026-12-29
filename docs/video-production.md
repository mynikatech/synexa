# SYN-03 — Video Studio and local renderer

## SYN-03.3 — Native debate and reel production

See [production studio, voice setup and launch checks](production-studio.md). The primary workflow is now built-in conversation generation, casting and local neural speech. Earlier export/Windows instructions below are retained as fallback development workflows.

Video production is a separate, local workflow. Completing a council does not
publish it. The completed council remains immutable.

## Prepare a video in Synexa

1. Open a fully submitted, completed manual council and choose **Review configuration & discussion → Create video**.
2. Video Studio creates a draft containing a moderator introduction, round transitions,
   short excerpts of the authoritative participant responses, a moderator assessment
   excerpt and a closing question. It does not invent new factual evidence.
3. For a more engaging, shorter recap, choose **Copy video-script prompt** and
   paste it into an external AI chat. Paste the returned scenes JSON into Video
   Studio and **Import scenes**. Check factual accuracy, balanced attribution and
   whether each participant's position has been represented.
4. Edit or reorder scenes, change the on-screen headline, assign a different
   voice slot, and select landscape (16:9) or portrait (9:16). Save a video draft
   explicitly if you want to return to it later. Drafts are stored separately
   in browser localStorage. No video edit changes the council or its provenance.
5. Review every scene and approve the script. **Export video script** downloads
   `SYN-000xxx-video-script.json`. This is a public-facing *edited recap* draft,
   not the private council JSON backup. No hidden provider snapshots,
   internal participant IDs, conversation URLs, prompt histories, or private
   notes are included by the exporter. Original response text may itself disclose
   private or identifying details; review carefully. The renderer never fetches
   evidence or sends data to any service.

## Generate directly in Video Studio (SYN-03.2)

After installing the prerequisites below, save any unsaved video draft and stop
the ordinary Next server. From the repository's frontend directory run:

```powershell
npm run dev:video
```

Open the same localhost:3000 address you used before (do not change the browser
origin, since council data is local to that origin). Open Video Studio, review
the narration, tick the approval checkbox, select the voice mode and resolution,
then click **Generate video**. No JSON download or manual Python command is needed.
Once generation finishes, **Download MP4** and **Download subtitles (.srt)** appear.
The JSON export remains available as a fallback. The selected script is copied
to a render job; later edits do not change a running or finished video.

A render can take several minutes, particularly at 1080p. Progress starts with
speech synthesis, then shows the current scene. Only one render runs at a time.
You can revisit the studio or refresh to see the last job's status. Leave the
server running until the render finishes. A server restart can interrupt work;
start a new job rather than reusing a partially written video. Local job records,
script snapshots and MP4/SRT files are stored under
`video/output/gui-jobs/<job-id>/` (Git-ignored); remove old job folders manually
when no render is running if you need to reclaim disk space.

The local renderer is deliberately disabled in the ordinary `npm run dev` and
`npm start` modes. `npm run dev:video` (or `npm run start:video` after build)
binds only to loopback and enables the API. **Do not expose this local renderer
through a reverse proxy or publicly accessible server.** Production needs
authenticated, authorised jobs, quotas, durable workers and managed storage.
Python defaults to `python` on Windows or `python3` elsewhere; a trusted operator
can set SYNEXA_PYTHON before launch to select a different executable.
The GUI defaults to Kokoro neural voices and also offers Windows, Flite demo voices, or silent preview. Supplied
per-scene audio and custom fonts remain command-line options.

## Local rendering on Windows

Install Python 3.10+ and FFmpeg (both `ffmpeg.exe` and `ffprobe.exe` must
be available on PATH). From the repository root:

```powershell
python -m pip install -r .\video\requirements.txt
ffmpeg -version
ffprobe -version
```

For a quick silent preview (explicitly labelled silent):

```powershell
python .\video\render_video.py "D:\path\SYN-000004-video-script.json" --output ".\video\output\SYN-000004-preview.mp4" --preview
```

For offline computer-generated speech using enabled Windows System.Speech voices:

```powershell
python .\video\render_video.py "D:\path\SYN-000004-video-script.json" --output ".\video\output\SYN-000004.mp4" --tts-windows --full-hd
```

The legacy **voice slot** maps to the installed voice list; the render now refuses any repeated assignment instead of silently sharing a voice. A Windows installed voice may sound robotic and may not
support the selected language. Windows System.Speech is not available on
Linux/macOS. For an English offline demo, if your FFmpeg build includes libflite:

```powershell
python .\video\render_video.py ".\video\sample-script.json" --output ".\video\output\demo.mp4" --tts-flite
```

Flite has five English synthetic voices, rejects repeated assignments and is a demonstration option, not natural-sounding production narration. For higher-quality neural voices use
separately generated AI voice clips, one file per scene, named exactly as displayed
in Video Studio, e.g. `scene-001.mp3`, `scene-002.wav`.
Place the clips in an audio directory and use:

```powershell
python .\video\render_video.py "D:\path\SYN-000004-video-script.json" --output ".\video\output\SYN-000004.mp4" --audio-dir ".\video\audio" --full-hd
```

No paid AI service is called automatically. The optional external recap chat and
external voice generation are administrator actions. Keep the audio directory
private. After changing scene narration, regenerate its corresponding clip;
the renderer cannot verify that a supplied recording matches the text.

## Outputs

- H.264/AAC MP4, 720p by default or 1080p with `--full-hd`.
- Branded speaker cards and captions paced to measured scene audio duration.
- Separate UTF-8 SRT captions based on proportional text timing; this is not
  speech recognition or word-accurate alignment. Silent preview uses estimated
  reading durations.
- AI narration disclosure in rendered videos. No copyrighted or other music is
  embedded. No external images are fetched.

Output names are protected from accidental overwrite. Use a different destination
or explicitly pass `--overwrite`. A render validates every audio file before
encoding and uses temporary files that are cleaned up afterwards. If text does
not fit the design, the render fails with a message so the operator can shorten
the text. The `--font` option accepts an installed TrueType font for languages
not covered by the default system font.

## Validation

```powershell
cd frontend
npm test
npm run typecheck
npm run lint
npm run build
cd ..
cd video
python -m unittest -v test_render_video
cd ..
```

The included sample script is a synthetic demonstration, not a real council.
Test the actual completed council separately: check its Video Studio scenes,
render a preview, then supply or generate voices. Inspect every scene and
caption before publication. Browser-based draft persistence, Windows TTS, voice
quality and production publishing require local testing. Production cloud
rendering, natural voice service integration and upload/publish jobs are
intentionally left to the next release.

## SYN-03.8 — three output formats and cinematic promotion

Video Studio now has independent **Full debate**, **Condensed YouTube debate** and
**30-second social reel** tabs. A newly opened format inherits the active cast;
saved drafts and render-job histories remain separate. The full-video script
includes every round with longer complete-sentence source excerpts; the
condensed edition uses shorter excerpts, all participants, and opening/middle/final
rounds if there are more than three. Its target is 3–5 minutes, not a forced
duration; short source discussions may be shorter, and long indivisible
arguments may be longer. Edit/review the script before production.

The new portrait teaser uses five moderator-only beats: topic question,
human-to-AI reveal, the actual participant count, an unresolved question, and
the invitation to visit Synexa. The renderer cuts through topic images,
the studio reveal, each participant, optional evidence graphics and the signature
card. The cast may be 2–8 participants. The photographed room remains limited to
the existing three/four participant configurations; other counts use the
virtual studio and grouped portraits. All input assets are local; no generative
API or external video download is required.

The topic is classified using a small editable catalog of seven visual packs
(sport, education, economy, technology, international affairs, science, society).
Choose a different pack in Video Studio or import up to four rights-cleared
topic-specific JPG/PNG/WebP stills (compressed JPEGs travel inside the separate
script). Built-in images are illustrative, not authenticated news photography.
Always check visual accuracy and rights for recent events. No external image or
footage is fetched. The optional chart in promo beat four requires source
attribution and is clearly marked as not independently verified. Numbers are
never automatically invented or extracted from prose. The original instrumental
underscore and approved Synexa signature are included. Kokoro receives
"Sin-ex-ah" for brand pronunciation; display text remains Synexa. Audition the
selected voice to confirm pronunciation.

Existing completed councils and legacy drafts are not migrated or altered.
Open a legacy reel and select **Generate cinematic promotional teaser** to
create the new draft explicitly. Save each format separately. The render API
continues to require approval and uses the same single local job lock. Production
publishes the finished MP4s, not the local renderer, neural model or private data.

### SYN-04.0: larger cinematic panels and dialogue delivery
Cinematic roundtable supports 3–9 total speakers (2–8 participants plus moderator).
Existing Arena drafts may be switched using **Use cinematic roundtable**.
Select **Voice delivery · Kokoro** for an automatic or per-scene pacing style.
The underlying locked responses, speaker voices, and completed council remain unchanged.
The expressive timing does not add emotions, lip sync or unsupported dialogue.
