# Cinematic roundtable — expanded in SYN-04.0

The approved visual direction is included as an offline camera asset pack.
It includes the exact four-person prototype room (moderator + three guests)
and a matching five-person room (moderator + four guests), plus new round-table
wide and overhead views for 3, 6, 7, 8 and 9 total speakers. The new room
uses the existing fictional cast, with portrait-composite close-ups for the
additional guests. Small differences in AI-generated group shots may remain. All people are fictional AI-generated characters;
no video is an actual recording. The assets are static stills, not lip-synced
avatars. Natural body movement, facial animation and synchronized mouth
movement remain a later milestone.

## Video Studio
- New full-debate and reel drafts with 3–9 **total speakers** default to
  **Cinematic roundtable**.
- For an existing saved Video Studio draft, click **Use cinematic roundtable**,
  or select it in Casting Studio → Virtual studio. This keeps the narration,
  actual selected voice IDs and pace, and changes the photographed cast only
  as needed. Review the visual cast and audition every voice after switching.
  Existing saved drafts remain untouched until explicitly saved.
- The room has Adrian in the moderator chair; choose any supported guest
  identity to swap that guest's photographed seat with another guest. A
  participant's alias and selected Kokoro voice do not change when you swap.
  Existing saved presets can be applied when their studio and cast are valid.
- For other freely selectable avatars, use the previous
  virtual studios. Twelve modular avatars and all 54 local Kokoro voice profiles
  remain available there. Hindi remains supported by the existing voice and
  font pipeline; rooms with more than four speakers require auditioned cross-language voices
  if more than four native Hindi voices are needed.
- Overhead, wide, and active-speaker buttons preview the actual stills in the GUI.
- Select 720p, narrate with Kokoro, review/approve and generate. The renderer
  uses the opening overhead/wide camera shots, direct first-person dialogue
  close-ups, periodic cutaways, and a closing wide shot. A restrained continuous
  camera push adds motion to each scene; no simulated lip movement is claimed.
- Portrait reels share the same physical room. The wide/overhead views retain
  the entire table; close-ups crop to the active speaker. The reel remains 30
  seconds and narration that does not fit is rejected rather than truncated.
- Legacy recap remains a separate slide-based style. The existing council
  schema, response locks, review approval, script export, local-only render
  access, output job tracking and Kokoro setup are unchanged.

## Verification
With the SYN-03.4 baseline already applied, test:
1. Start with a completed council of six participants (seven including host).
   Open Video Studio, switch to Cinematic roundtable if the existing saved
   draft uses Arena, confirm seven people in overhead/wide.
2. Select each participant's scene; confirm distinct close-up and voice.
   Swap two guest identities and confirm the previews follow them.
3. Regenerate or edit the script only if needed; no source response is changed.
4. Render Silent storyboard preview at 720p; inspect the opening and speaker
   transitions. Then choose Kokoro and render an approved narrated video.
5. Save the draft, reload, and confirm that the studio, cast and dialogue persist.
6. Open 30-second social reel, approve and generate portrait video; verify the
   30-second duration, moderator delivery, composition and final call to action.
7. Test prior flexible styles for 2–9 total speakers and compare original
   completed council data before/after.
8. Run `npm run typecheck`, `npm test` in frontend and
   `python -m unittest discover -s video -v` from the repository root.

Assets live in frontend/public/production/cinematic/ and are shipped in the
patch. No new models, pip packages, cloud calls or production EC2 changes are
required. Production can serve only the reviewed pre-generated MP4s as planned.

## Conversational delivery
In Video Studio, open a scene and select **Voice delivery · Kokoro**. Automatic
mode varies pace and pauses for openings, rebuttals, conclusions and hosting.
Override the scene with measured, challenging, reflective or energetic pacing.
This is local punctuation-aware speech timing, not a model emotion or pitch control.
Regenerating the script updates the moderator opening and exact known provider
refusals without rewriting the original council. Preserve any manually edited draft
by saving it before regenerating. A real Kokoro audition is still required.
