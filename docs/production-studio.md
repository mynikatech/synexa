# SYN-03.3 — Production studio MVP
The completed council remains immutable. Video drafts and reusable cast presets
are separate browser-local data; the renderer receives only the reviewed public
script. Rendering stays on loopback. It is not a public service.

## One-time Windows setup
From the checkout root, in the same fresh PowerShell session where FFmpeg and
ffprobe are available:
```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\video\setup-kokoro.ps1
```
The setup creates an isolated Python virtual environment under video/.venv,
installs Pillow plus the pinned Kokoro ONNX adapter and SoundFile, downloads
the official model/voice data into video/models/kokoro, then loads the model
and checks all 54 voice identifiers and actual English and Hindi smoke synthesis. The model assets and virtual
environment are Git-ignored. A working internet connection and sufficient disk
space are required only for setup. Python 3.11 recommended. If the installed
eSpeak library is not found, consult the upstream ONNX phonemizer instructions.
No account or API key is needed. No downloads are performed by the renderer.

Restart with `cd frontend; npm run dev:video` using the same browser origin.
The launcher selects video/.venv if present, unless SYNEXA_PYTHON is set.
Kokoro is the default. Missing assets or voice identifiers fail explicitly.
Windows/Flite are development-only alternatives; repeat voices are rejected.
The catalogue includes all 54 Kokoro v1.0 profiles across nine native language groups. English and Hindi synthesis are supported; other native-language narration is not yet enabled. Non-native voices are experimental, not guaranteed accents. Speed is 0.85–1.15. Voice auditions generate the actual model
voice locally and cache the WAV; listen before approving.

To pre-generate all voice samples (optional):
```powershell
.\video\.venv\Scripts\python.exe .\video\neural_voice.py --samples .\video\output\auditions
```
The starter voice catalogue is a set of proposed voice identifiers, not a
claim that their quality has already been approved. Test the moderator first,
then the other voices for clarity, distinctiveness, pronunciation and pace.
Use **Audition entire cast** to hear the selected voices together in a short
synthetic practice conversation; its audio is cached locally.

Upstream references (verify release and licenses before distribution):
- https://github.com/thewh1teagle/kokoro-onnx/blob/main/examples/with_voice.py
- https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.1
- https://huggingface.co/hexgrad/Kokoro-82M (model/voice repository lists Apache-2.0)
- https://pypi.org/project/kokoro-onnx/0.4.8/

## Hindi councils and compatibility
Set the council language to Hindi (or हिंदी), write the topic, responses and moderator assessment in Hindi, then generate the video and reel. Synexa uses Hindi moderator handoffs and closing lines, preserves source passages, and sends narration through Kokoro with the Hindi phonemizer. It does not translate submitted text. Four native Hindi voices are available (hf_alpha, hf_beta, hm_omega, hm_psi); use one moderator and three participants for a wholly native cast. Larger casts can use other voices experimentally. Filter by native voice language and gender, and choose English or Hindi for practice auditions. Hindi rendering needs RAQM-enabled Pillow and Nirmala UI (Windows) or a mixed Latin/Devanagari font such as Eczar (Linux). Existing scripts/presets are compatible; voice IDs and asset version are unchanged. The adapter corrects float speed input for the v1.0 ONNX model without changing installed Python packages.

To verify an existing installation (no reinstallation or downloads):
```powershell
.\video\.venv\Scripts\python.exe .\video\neural_voice.py --check
.\video\.venv\Scripts\python.exe .\video\neural_voice.py --list-voices
```
Listen to native Hindi samples, review text shaping and render a full video and reel before approving Hindi publication. Verify pronunciation of names and code-switching. Voice training metadata follows the upstream Kokoro VOICES.md, including its warnings about limited training coverage.

## Native workflow
1. Open a completed council and Create video. The default new full draft is
   a debate. Older saved scripts remain available as recaps; click Generate
   conversational script to replace the draft, not the source discussion.
2. The native generator selects submitted source passages in source-round
   order, adds short host handoffs and first-person framing where appropriate.
   It is extractive/template-based, not a generative language model: awkward
   prose, omissions and qualifications still require review. No external AI
   chat or JSON copy/paste is mandatory. The optional external rewrite remains.
3. Select one of 12 original starter android portraits, 54 distinct neural
   voice profiles and four studio palettes. Audition voices, change pace and
   save named cast presets for reuse across councils of the same cast size.
   Do not assign the same model voice or avatar twice. Cast names and settings
   travel with the script snapshot, including production catalogue version.
4. Save, review and approve; render with Kokoro at Full HD or use 720p for a
   faster test. The full video shows a large speaker, other panelists, captions,
   active-speaker pulse/cuts, a subject title and selected numerical discussion
   figures explicitly marked as unverified. Pulse is a graphic, not lip sync.
5. Open the Social reel tab. Generate a separate script containing a hook,
   short complete source sentences where available and a closing invitation.
   Review the extracted context. Save independently of the full draft. A new
   reel inherits the current cast. Portrait layout is mandatory.
6. Render the reel. The engine measures actual audio durations, allocates a
   30-second output budget without cutting speech and refuses overlong scripts.
   If it reports excess duration, shorten the speech or adjust pace gently.
   The MP4 and SRT are separate downloads. Full and reel job IDs are separate.
7. Inspect the rendered media outside Synexa and approve before publication.
   No automatic publishing occurs.

## Starter assets and limits
- Twelve original stylized android portraits are bundled, not photorealistic
  speaking humans. Portraits can be regenerated with video/debate_avatar.py.
- Four reusable studio color treatments; not four photorealistic 3-D sets.
- Fixed introductory, closing and teaser layouts; no copyrighted assets or
  music are embedded. Audio captions are proportional rather than word-aligned.
- Custom asset upload/CRUD, photo-realistic animation, model-directed dialogue
  rewriting, dedicated charts/music, publishing storage and public accounts
  are subsequent increments. Do not market the output as live AI dialogue.

## Verification and launch gate
Before merging: run frontend test/typecheck/lint/build and Python unittest.
On Windows, audition all selected voices, render one full council and one reel
and verify MP4 audio/video, subtitles, cast identity, publication disclosure,
source fidelity and no council mutation. Reopen both saved drafts. Reject a
duplicate voice and render with missing Kokoro assets. Verify long reel fails
rather than truncating narration. Test the existing 03.2 download workflow.

**Proposed 7–10-day launch sequence (parallel content preparation):**
- Day 1–2: Windows neural voice and video acceptance; approve default cast;
  select ten initial council questions and complete two reference releases.
- Day 2–4: public read-only council catalogue/detail/video/reel pages with
  server-owned public records and media, explicit draft/published state.
- Day 4–6: deploy secure authentication/voting, anti-abuse, input validation,
  public/private data separation, moderation and release checks. Do not expose
  the loopback renderer or private backups as the public backend.
- Day 5–8: batch review and render the ten approved debates and teasers;
  verify editorial evidence/qualifications and rights. Prepare share copy.
- Day 8–10: staging smoke, mobile/browser checks, backup/recovery, deployment
  and rollout. Release only when quality/security checks pass; the schedule
  is a target, not a guarantee.
