# SYN-09 — Production-readiness foundation

This is a forward-only extension of SYN-08.4, not a production deployment.
Registration stays optional for voting, public comments/replies, topic voting
and suggestions. Comment auto-publication remains unchanged. The new migration
100 is included automatically by the existing environment changelog masters.
No paid notification service or new npm runtime dependency is introduced.

## Local application

From the repo root, close/restart the local API after running:

```powershell
.\gradlew.bat :DB:validate -PdbEnvironment=local
.\gradlew.bat :DB:update -PdbEnvironment=local
cd public-api
npm ci
npm run typecheck
npm test
cd ..\customer
npm ci
npm run typecheck
npm run build:web
cd ..
```

Use the database's configured migration-owner credentials, not the app login.
Use the existing local HTTPS scripts to restart the customer API and web app.
No new credentials are needed for the in-app features. Do not change existing
Resend or auth/guest secrets. OTP and Google provider tests are mocked.

## Google sign-in (live local test)

1. Open https://console.cloud.google.com/auth/clients in the Mynika Tech
   Google Cloud project. Create a dedicated **Web application** OAuth client
   for Synexa local testing. Set the consent branding and add the Google
   account(s) under Audience/Test users if in Testing.
2. Add this exact Authorized redirect URI (not the .local hostname):

   `http://localhost:4100/api/v1/auth/google/relay`

   The API's existing localhost relay forwards code/state to
   https://api.synexa.local/api/v1/auth/google/callback; the backend validates
   OAuth state cookie, expiry, PKCE, nonce, Google ID token and verified email.
   This is a server-side redirect flow, not a Google JavaScript SDK integration.
3. Edit the existing private backend file only:
   `server/scripts/env/local/https/synexa.env`

   ```dotenv
   SYNEXA_WEB_ORIGIN=https://synexa.local
   SYNEXA_API_ORIGIN=https://api.synexa.local
   SYNEXA_GOOGLE_CLIENT_ID=your-local-client-id.apps.googleusercontent.com
   SYNEXA_GOOGLE_CLIENT_SECRET=your-local-client-secret
   SYNEXA_GOOGLE_REDIRECT_URI=http://localhost:4100/api/v1/auth/google/relay
   ```

   If settings are absent, the existing `configure-auth.ps1` adds them without
   replacing existing secrets. Do not paste secrets in chat or commit them.
4. Restart local API. Visit https://api.synexa.local/api/v1/auth/config:
   expect email=true (if Resend configured) and google=true.
5. Open https://synexa.local/account in a browser, Continue with Google,
   accept the terms, then complete Google's test-account flow. Expect home
   after login and My account with the correct profile. Sign out and repeat.
   Cancel Google consent and retry; verify no session is created on cancel.
   Test a fresh Google account and an existing email OTP account separately.
   SYN-09.1 now supports secure linking to an existing verified Gmail OTP
   account. Non-Gmail email-first accounts and conflicting Google subjects
   must continue with OTP. See syn-09-1-unified-customer-identity.md.
   Guest voting/comments remain accessible without Google.
6. For local sign-in troubleshooting, confirm both .local hosts are trusted,
   the callback URI exactly matches, the API port is 4100, and the test
   user is authorized. Never log the OAuth code, state, token or API key.

Official setup:
https://developers.google.com/identity/protocols/oauth2/web-server
Production branding, verified domain, policy and consent review:
https://developers.google.com/identity/protocols/oauth2/policies

## Customer and moderation verification

- From My account change profile and notification settings; sign in from two
  browsers and sign out other sessions. The current session remains active.
- The Notifications page shows reply and approved/rejected/completed topic
  notifications. Preferences affect future notifications only. Open a council,
  mark individual/all read; notification rows are scoped to the signed-in
  customer. Replies hidden by moderation or unpublished councils are not exposed.
- Guests and customers can report comments/replies with a category. Duplicate
  open reports are idempotent, with daily per-identity limits and API IP limits.
  Reports never automatically hide content. Moderator reviews reports, hides or
  dismisses; pending and published/hidden views remain available.
- A moderator may complete an approved topic by entering a **published** council
  slug. Registered suggestion author and followers with notifications enabled
  receive in-app updates. Audit log records decisions (latest 100).
- Role assignment stays owner-only. Use the existing owner-only
  `fn_grant_customer_moderator(email)` after account verification. To revoke,
  use the migration-owner connection and remove only that user's moderator role
  (not customer data). No role grant endpoint is exposed.
- Privacy: a user can submit or cancel a deletion request. It is not
  automatic erasure; the migration owner must review requests privately,
  verify identity by a separate trusted channel, decide retention/anonymization
  of votes and public comments under reviewed policy, process and document
  completion. No public/moderator endpoint exposes request identities.
  Owner query, local/dev schema shown (prod uses synexa):

  ```sql
  SELECT u.id, u.email, d.requested_at
  FROM synexadev.account_deletion_requests d
  JOIN synexadev.users u ON u.id=d.user_id
  ORDER BY d.requested_at;
  ```

  Review a deletion/retention procedure before public launch; no destructive
  script is included. In-app notifications are implemented; scheduled email
  newsletters, push delivery and unsubscribe workflow are not enabled.

## Production (example Linux/systemd + Nginx)

Do not deploy directly over Memgine. Proposed DNS names (confirm first):
https://synexa.mynikatech.in and https://api-synexa.mynikatech.in.
Keep the customer and API hosts under the same registrable domain for
secure SameSite cookies; the admin/publishing studio and migration connection
stay private. Templates are under server/scripts/env/prod.

1. Back up and verify restore of dedicated prod database; create required
   dedicated DB/schema and roles using existing documented bootstrap. Use a
   private network/security group for PostgreSQL. Run Liquibase validate,
   updateSql review and update on DEV then PROD with the migration owner;
   JDBC production connection should verify TLS with the trusted CA.
2. Install Node 20.19+ (supported LTS preferred), Nginx, and your privately
   configured production environment. Create an unprivileged synexa service
   user. Deploy the repo release to /srv/synexa; install dependencies using
   npm ci within public-api and customer. Set only the customer public
   build-time values from customer.env.example and build customer web.
3. Copy public-api.env.example to /etc/synexa/public-api.env outside repo.
   Protect owner/root permissions (0600). Generate two independent 32-byte
   random hex secrets privately (e.g. openssl rand -hex 32 twice), use a
   sending-only Resend key and verified sender. URL-encode DB password,
   provide the trusted RDS PostgreSQL CA file readable by the app, and
   never include SSL overrides in DATABASE_URL. The API validates origins,
   private loopback binding, secret separation, production DB TLS settings
   and the exported HTML shell. API uses the application role and verifies
   the PostgreSQL certificate. Production Google configuration is optional
   until all values are set; when enabled create a separate production OAuth
   client and use https://api-synexa.mynikatech.in/api/v1/auth/google/callback.
   Review Google consent policy/branding, verified ownership and publish
   consent configuration before live public sign-in.
4. Place the systemd template under /etc/systemd/system only after checking
   absolute paths, runtime user/group and Node location. Install public TLS
   certificates for both approved domains. Adapt Nginx template as a separate
   config in the existing HTTP context; do not replace other vhosts. Run
   `nginx -t` before reload, enable the service, and confirm /health.
   The API must not listen externally on 4100. Do not expose admin or local
   media routes. Public images and videos must use authorized HTTPS asset
   hosting (including cover images for social previews). Configure CORS for
   asset hosting as needed, review CSP against actual media paths, and test
   web video playback on desktop and mobile before launch.
5. Real deployment needs a verified production domain, DB, certificates,
   secrets, media hosting, backups/restore rehearsal, logging and alerts.
   Rate limit and OAuth state caches are process-local; deploy one API process
   initially. For multiple instances move relevant transient limits/OAuth
   state to shared storage before load balancing. Configure log rotation and
   retention; Nginx template excludes query strings from access logs.
   Never log verification codes, cookies or OAuth callback query strings.
6. Review and finalize production Terms/Privacy (identity, third-party
   providers, retention, notification/reporting, deletion process, contact,
   applicable requirements); UI notice is functional copy, not legal review.
   Verify real account deletion operations and support readiness.
7. Run live browser smoke: guest vote/comment/reply, account OTP, Google login,
   notification, moderation and report flow, privacy request, public and API
   HTTPS, deployment restart, search and share. Test authorized and
   unauthorized API requests, cross-origin requests, and backup/restore.

## Search and social previews

Optional local smoke test after customer web export: set
`SYNEXA_WEB_INDEX_FILE=D:/MynikaTech/Synexa/customer/dist/index.html`
in the private local backend environment, restart API, then visit
https://api.synexa.local/sitemap.xml and
https://api.synexa.local/council/your-published-slug (view page source to
verify metadata). The existing local Expo/HTTPS setup is unchanged;
the production Nginx template routes the actual public website paths.


With production HTML template configured, the web-host Nginx routes public
home and council URLs to the API-generated HTML. Sitemap and robots are
generated from published councils only. Council pages have server-generated
canonical, description, Open Graph and Twitter metadata (cover image when
the council has an HTTPS coverUrl), public-readable text fallbacks, and 404
for missing/unpublished councils. Private account/moderation/notification
pages use noindex. The existing Share control uses the configured public web
origin. Submit /sitemap.xml in search console only once the real site launches;
verify with platform share-preview tools. SEO indexing is not guaranteed.

## Acceptance and known boundaries

Automated tests use isolated PGlite with migrations and fake accounts/provider
delivery; no real emails or OAuth network calls. Real Google sign-in, RDS,
Nginx/systemd, social preview crawlers and mobile browser deployment require
environment smoke testing. No account hard-delete operation, marketing email
automation or native Google login is included. Voice/avatar experimentation
remains separate.
