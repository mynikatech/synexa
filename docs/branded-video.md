# SYN-03.6B — broadcast identity and social teaser

Full debates automatically open with a 6.5-second original instrumental cue and
three cards over the photographed room: One Question. Many Minds. SYNEXA —
A product of Mynika Tech. Dialogue follows without music underneath. Silent
storyboard previews remain silent; recap exports retain their previous format.
Subtitle timestamps start after the opening sequence. This is a still-image
camera edit, not lip-sync animation.

Reels open directly on the topic and switch between the active speakers.
The last 2.4 seconds are reserved for the music signature and a branded invitation
to watch and vote. The original 30-second target is retained. If dialogue exceeds
27.6 seconds, shorten it: the renderer refuses to truncate speech.

In Video Studio, save the full debate draft first. Open 30-second social reel and
choose Generate cinematic teaser (confirm replacing any old draft). Supported
four/five-speaker casts use the photographed set. Complete five-to-thirteen-word
turns from the saved full debate, including their existing attributed chart when
present, can be reused; other excerpts come from the locked council. Add or edit
charts in the scene editor when a real discussion figure is available. Review
all excerpts and evidence context before rendering. No new numerical claims or
stock media are automatically sourced. Longer or unsupported casts keep the
existing roundtable fallback. The branding is independent of the selected voices.

Music is an original generated instrumental, stored as
video/assets/synexa-opening.mp3. It needs no API, additional models, or dependencies.
Keep it with the local renderer; export final MP4/SRT files for publication.

### Cinematic promo and written research report (SYN-03.8)

The new teaser is not a short excerpt from the full video: it is a separate
moderator-led montage with topic-specific illustration, variable cast count,
an optional reviewed evidence insert, and original music. The previous
four-beat host trailer remains readable and renderable. The five-beat cinematic
promo explicitly uses the approved new teaser direction; still images use
camera crops/pushes rather than lip sync or generated video motion.

New participant prompts request only first-person spoken paragraphs, with
complete sentences and evidence/uncertainty woven into the argument. The
moderator returns a structured research report followed by a separate closing
between the exact lines `BEGIN SPOKEN MODERATOR CONCLUSION` and
`END SPOKEN MODERATOR CONCLUSION`. The council stores the entire submission
unchanged. Review displays the report and closing separately; Video Studio
extracts only the closing. Existing unmarked reports retain the earlier
editorial fallback. An incomplete marked conclusion is flagged for review.
