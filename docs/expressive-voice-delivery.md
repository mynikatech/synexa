# SYN-04.1 — Expressive offline voice delivery

This incremental update improves delivery rather than rewriting the council.
It uses the installed Kokoro v1.0 model, selected per-speaker voice IDs and
existing speed settings. No new voices, model downloads, provider account,
subscription, paid API, music or asset changes are required. It does not
change the completed council, script captions, cast, format, or render
approval workflow.

## What changes

The five automatic cinematic promo beats have different vocal intentions:

1. Hook: an attention-grabbing question, slower stressing of the question
   and a short pause before the central comparison.
2. AI reveal: a brighter, more animated and brisk announcement.
3. Cast: confident, clear, conversational delivery.
4. Unresolved challenge: a measured lead-in, a deliberate contrast pause
   and emphasis on the question (e.g. "One standard, or double standards?").
5. Call to action: a warm invitation with a more deliberate ending.

Full/condensed debates use a stronger opening, concise moderator handoffs,
measured participant openings, challenging rebuttals and reflective
conclusions. Existing explicit **Voice delivery · Kokoro** controls take
precedence. Select Auto for the new contextual direction; choose a specific
style to override it.

Kokoro continues to read the actual narration. Natural punctuation is retained.
The synthesis plan splits only at suitable punctuation boundaries, adjusts
phrase pace and silence, and applies modest phrase-level pitch and volume
variation with click-safe boundaries and PCM headroom. It uses NumPy (already
installed with Kokoro), not a separate pitch or emotion model. It does not
add spoken stage directions, unsupported facts, lip sync or simulated human
emotion. The renderer's existing measured 30-second reel budget and refusal
to truncate speech still apply. Very long narration may need shortening.

## Try the actual installed voice before rendering

From the repository root in PowerShell, after stopping Video Studio and
applying the patch, run (replace host with your actual chosen voice ID and
0.99 with your selected speed, if different):

    .\video\.venv\Scripts\python.exe .\video\neural_voice.py --voice host --speed 0.99 --compare-promo .\video\output\delivery-comparison

This produces two offline WAVs, with the same practice sentences, selected
voice and starting speed, and no music:

    video\output\delivery-comparison\previous-delivery.wav
    video\output\delivery-comparison\expressive-delivery.wav

The first uses the former automatic energetic moderator approach. The
second uses the five contextual styles. Compare them in the same media
player. To repeat, choose a different output folder. Add --language hi for
the Hindi practice. These examples are synthetic auditions, not actual
council transcripts.

Restart the studio using the existing local-only launcher (same origin as
your saved councils):

    cd frontend
    npm run dev:video

Open SYN-000008 → Video Studio → 30-second social reel. Keep the saved
approved wording and cast. Select Auto for the individual scene delivery,
review/approve and generate a fresh reel with Kokoro. Old MP4s and saved
drafts are untouched. If a specific line is flat, try challenging,
reflective or energetic explicitly, or audition another existing moderator
voice. Newly generated cast audition WAVs use the new style; older cached
auditions/MP4s are not changed.

The optional A/B command is preferable to relying on cached cast previews.
It also avoids spending time rendering video while tuning the audio. If the
reel exceeds its existing speech budget, shorten words in the editable
draft; do not speed up or truncate already approved claims indiscriminately.

## Tests

Use your installed video environment:

    .\video\.venv\Scripts\python.exe -m unittest discover -s video -p test_expressive_voice.py -v

The test suite verifies all five styles, original words and numbers, explicit
operator overrides, bounded pitch/gain/speed, peak headroom, renderer
dispatch, consistent selected voice and valid same-text A/B WAV generation
using a mock speech engine. These tests make no external calls and do not
require model assets. Compare the actual WAVs and the real newly rendered
30-second video on your machine before publication, especially timing,
named-entity pronunciation, Hindi and whether the contrast feels natural.
Kokoro does not have an instruction-driven emotion/acting interface;
the improvements are deterministic prosody and editorial audio processing,
not natural human acting. A more expressive model would require a separate
local performance/quality evaluation.
