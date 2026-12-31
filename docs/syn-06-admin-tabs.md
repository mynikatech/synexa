# SYN-06.3 — Tabbed council administration

The existing local Next.js administration app uses five council stages:
Setup, Discussion, Review, Video studio and Publishing. Council status and
existing completion checks still determine which stages are available.
Setup separates details, evidence/references, participants and moderation.
Discussion separates prompt/evidence, response and history; review separates
overview, each round and the moderator report. Video production separates
script/format, cast, scene editor and render. Draft video saving and render
tracking are unchanged.

Publishing uses five steps: Public details, Perspectives, Assessment, Media,
and Review & publish. The last step lists missing requirements and links to
the relevant editors. The final button requires a valid public document,
all participant perspectives (explicitly disclose nonparticipation), a
reviewed assessment and limitations, selected media available in the local
inbox, a connected publisher, and explicit publication approval. Text-only
publication requires a deliberate choice. Changing the draft, navigating
between publishing steps, or refreshing publisher status invalidates approval.
The local publisher additionally rejects incomplete participant coverage
and unapproved text-only requests.

Council content and existing media are not overwritten. Each publishing
stage automatically saves draft edits in browser local storage, scoped to
the council ID; Save draft and Save & next also write explicitly. The last
publishing tab and participant resume on reopening the council, as do media
choices and text-only intent. Missing selected assets remain visible and
block final approval until replaced or deselected. Refresh assets only
rechecks the local inbox and publisher. Publication approval is never saved
and must be repeated after reopening or editing. If storage fails, the
editor warns and blocks publication until the draft can be saved.

Drafts are private to the same browser profile and origin, like existing video
drafts; they do not yet sync to the server or across devices. Existing
approved publications are independent of draft edits. This is an admin-only
change, with no Liquibase changes, new data directory, or customer app
deployment required.
