# SYN-03.6A — dialogue and evidence quality

This incremental patch requires the SYN-03.5 cinematic roundtable baseline.

- Regenerate the conversational script to remove recognized echoed council
  metadata, numbered section headings and trailing list markers. Prompt-only
  responses become a conspicuous editable review placeholder, not invented
  content. GUI approval and render requests reject unresolved review
  placeholders and recognized prompt metadata.
- The deterministic generator prefers complete sentences even when a source
  sentence runs beyond its target word count. It does not claim to create a
  fully generative rewrite. Review all excerpts/qualifications; use manual
  narration edits or the optional external rewrite when necessary.
- The main debate closes by asking viewers to vote; the 30-second teaser
  retains the invitation to watch the debate.
- Kokoro speech normalizes typographic punctuation and explicitly speaks
  percentages. Short sentence-boundary pauses and subtle pace variation
  improve delivery without claiming simulated emotions or facial animation.
  Actual voice quality requires listening on the installed Kokoro model.
- Cinematic scenes can carry an **optional evidence chart**. Choose the scene
  discussing the data, click Add evidence chart, enter the title, unit,
  attribution and 1–5 comparable rows. Use percentages on a 0–100 scale;
  other nonnegative values share a zero baseline. Rendered chart inserts
  replace the camera briefly while the existing narration continues, then
  return to the panel. Numeric values and source labels come from the operator;
  no data is discovered or independently verified by Synexa. The chart is
  explicitly labelled unverified.
- Graphs are supported in cinematic landscape and portrait scripts, and
  approval is blocked for invalid chart data. No council response is modified.

Example for the Olympic council: if the existing discussion includes the
administrator's preliminary average overlap claim, enter 60.2 with unit %
and label Reported average overlap, attributed to the administrator's
preliminary analysis over 24 editions. Check the actual supplied evidence
before approval; this number is not an independently verified statistic.

The customer-facing video-first UI, topic-specific images, more elaborate
promotional trailer, integrated room logo and actual animated expressions
remain separate planned work.
