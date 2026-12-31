# SYN-06.1 — Local council publication

The public API and the local administrator publisher use the same application
login. Liquibase migration 020-application-dml grants application-table DML,
not schema ownership or DDL. The public HTTP API still exposes only its
read-only endpoints; publishing is a separate local administrator action.
Do not expose this local-only publisher endpoint on AWS. An authenticated
administration service and S3/CloudFront storage are future deployment work.

## One-time setup (after SYN-05.7)
- Confirm the local HTTPS customer app and API work and the Liquibase grants
  were applied.
- Apply Liquibase changeset 020-application-dml using the migration login.
- The existing `server/scripts/env/local/https/synexa.env` already contains
  synexa_app_dev credentials. No separate publisher configuration is required.
  If you created publisher.env earlier, it is obsolete; remove it securely.
- Default published media root: repository `data/media`. Optional:
  set SYNEXA_MEDIA_ROOT to an absolute path in synexa.env.
  The application does not serve raw files from the inbox.
- Restart the public API and restart the admin GUI via `npm run dev:video`
  from frontend/. Customer Expo does not need a code change.
- Verify https://api.synexa.local/health and https://synexa.local.

## Publish a completed council
1. Open the local administration GUI, go to the completed council,
   Review configuration & discussion, then **Publish council**.
2. Open the inbox path shown on screen. For SYN-000002 the default is
   `data/publish-inbox/syn-000002/`. Copy approved media here:
   - full-debate.mp4
   - condensed-debate.mp4
   - social-reel.mp4
   - thumbnail.webp (an actual WebP image, not a renamed JPEG)
   These are optional; publish a text-only council if necessary. Keep the
   original render files unchanged. External teaser files work the same way.
3. Refresh status and assets, select the files to include. Enter/review the
   public summary, individual positions, moderator assessment and caveats.
   The UI offers recorded source text for review and editing; it does not
   automatically invent missing positions. For an unavailable/refused response,
   describe that accurately rather than invent a position.
4. Preview the public text and confirm the review checkbox.
5. Publish. The assets are copied to an immutable unique directory
   `data/media/councils/syn-000002/v-<uuid>/`. Each publication creates a DB
   revision atomically. Only the reviewed public metadata and HTTPS URLs enter
   the DB, not the private transcript, prompts, credential or media bytes.
6. Refresh https://synexa.local and open the council. The API serves videos
   from `https://api.synexa.local/media/...` with HTTP range support.

Load current published text for updates; select the complete desired media
set again from the inbox. New revisions use unique URLs, never overwrite the
old files. Unpublish removes the listing and access through the local media
API. Old and orphan disk files are retained for manual review/cleanup; the
current public API will not serve them. Preview is a text/media-selection
preview, not a video player. There is no browser upload; the inbox workflow
avoids uploading large files through Next. Subtitles/evidence attachments are
not published by this change because the existing public media schema only
contains cover, debate, condensed, teaser and youtube.

## Validation
From public-api/:
```powershell
npm run typecheck
node --import tsx --test tests/publication.test.ts tests/local-media.test.ts
```
From frontend/:
```powershell
npm run typecheck
npm run build
```

Keep local DB credentials, raw media, inbox and published media out of Git.
The local backend runs on loopback behind Nginx. The local admin endpoint
requires the existing loopback/video launcher and same-origin JSON POST.
Never expose the admin development server publicly.
