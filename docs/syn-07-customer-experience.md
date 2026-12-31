# SYN-07.1–07.3 — Customer experience and media visibility

## Customer experience

- The existing Expo app remains the web/Android/iOS codebase, with no new dependencies.
- The home page leads with the featured (or latest) published council and its own thumbnail; it no longer uses the generic studio hero when councils are available.
- Debates are listed newest-first. Search matches normalized case-insensitive keywords, common plurals, public summary, question, title, language, category, and published participant perspectives. All entered words must match. This is not semantic or typo-tolerant search.
- The council page places the full debate immediately below title/metadata on mobile, uses the approved cover until Play, and retains native playback and fullscreen controls.
- The original question and moderator assessment can be expanded. Evidence limitations stay visible. The participant initials remain until actual approved cast metadata is published; do not substitute unrelated stock portraits.

## Media authorization boundary

- Only full debate and cover URLs are returned by customer catalog/detail endpoints. Condensed, teaser, and YouTube distribution metadata stay in the database and the existing local publishing subprocess can read them.
- The public local-media route serves only currently published full-debate.mp4 and thumbnail.webp. Direct GET, HEAD and range requests for known promotional URLs return 404, including existing publications. No republishing or migration is required.
- The local Next.js publishing Media tab identifies the audience and opens the inbox preview through a localhost-only, opt-in admin route with byte-range and HEAD support. It is **not** a remote administrator-login mechanism. Do not expose the local admin studio to the internet.
- Publication validation now treats a council without a full debate as text-only, even if promotional assets or a YouTube link are selected. Explicit text-only approval is required.
- In AWS, keep promotional media objects private and serve only approved public media through the intended delivery path. This patch does not configure S3 or CloudFront; external YouTube visibility is managed separately.

## Run / validate

Stop and restart the customer API, Expo frontend and local production studio.
No database migrations, new dependencies, nginx configuration changes or new environment settings.
Existing published councils and saved publication drafts are retained.
Public catalog and detail, media GET/HEAD/ranges, search, share, mobile widths,
thumbnail playback, and admin preview should be checked on local Windows.

SYN-07.4–07.7 (identity, authenticated votes/bookmarks, moderated comments/reports,
and real engagement metrics) follow the customer account decision and are not
implemented by this patch. The existing baseline tables are available for these
features.
