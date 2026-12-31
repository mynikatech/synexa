# SYN-08 — Customer identity and initial engagement

Apply after SYN-07.4 and 07.4B. Do not apply the temporary 07.4C invitation.
If already applied, reverse 07.4C before applying this patch.

## Scope
- Email OTP with Resend HTTPS API (sending-only API key and verified sender).
  Six digits, five-minute database-enforced validity, 60-second resend
  cooldown, at most five verification attempts per challenge. Resends
  invalidate older codes; a delivery failure cancels its challenge.
- Google web OpenID Connect authorization code + PKCE, state cookie, nonce,
  verified ID token and authoritative Gmail/Workspace email. No access or
  refresh tokens retained. External-email Google accounts must use email OTP.
- Account, profile, sign out, post-vote join link, guest-to-account vote
  conversion; existing registered choices win on collisions.
- Registered audience votes, bookmarks, suggested topics, upcoming approved
  topics/voting, private followed-topic list, private council voting history
  (most recent 200 saved ballot choices, revision-labelled), comments and
  role-gated moderation queue. Following does not affect votes. Guest council votes
  remain available; suggestions, upcoming-topic voting and comments require
  sign-in for this first release.
- No automatic link to an existing email account when first signing in with
  Google; use email OTP instead. Explicit provider linking is a follow-up.

## Database
050 extends auth_challenges and adds user_identities. 060 adds topic
suggestions/votes and registered-vote, bookmark, comment and moderation
functions. Existing baseline and executed 010–040 remain untouched. All
runtime SQL goes through parameterized PostgreSQL function calls. New
functions are SECURITY INVOKER, schema-qualified, with explicit app EXECUTE
grants and no default PUBLIC execution. No custom triggers. App role retains
DML, never DDL; separate migration role executes Liquibase.

## Local setup
Stop API and Expo customer frontend. From repository root:
    .\gradlew.bat :DB:update -PdbEnvironment=local
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\server\scripts\env\local\https\configure-auth.ps1
Populate the private server/scripts/env/local/https/synexa.env.
Resend: create a restricted sending key; verify your sender domain and set
SYNEXA_RESEND_API_KEY and SYNEXA_EMAIL_FROM (e.g. Synexa <login@your-verified-domain>).
Do not put secrets in frontend.env or commit synexa.env. Local and deployed
environments should have separate keys and OAuth clients. No default OTP,
no OTP logging, and no live provider credentials are included.

For Google, create a Web application OAuth client in Google Cloud Console.
Register the exact local redirect URI:
    http://localhost:4100/api/v1/auth/google/relay
The local-only callback relays the authorization code + state to the HTTPS
API at api.synexa.local; the original verifier and nonce stay server-side.
Enter the client ID and secret in synexa.env. Set the consent screen/test
users as appropriate. For AWS dev/prod use the actual HTTPS API origin
followed by /api/v1/auth/google/callback, not the localhost relay, and set
SYNEXA_WEB_ORIGIN, SYNEXA_API_ORIGIN and CORS_ORIGINS to that environment.
The Google callback is web-only for now. Native Expo Google login needs a
separate system-browser/deep-link token handoff; device cookie persistence
for email OTP also needs validation. Browser/mobile web is launch-testable.
No Nginx change.

Install backend dependencies and validate:
    cd public-api
    npm ci
    npm run typecheck
    npm test
    npm run test:auth
    cd ../customer
    npm run typecheck
    npm run build:web
    cd ..
Start the services using existing start-backend.ps1 and start-frontend.ps1.
A missing key disables the corresponding login method (no mock production
login). The automated tests do not require any private environment file or
provider account. They start an isolated API and exercise the production
database functions against an ephemeral PGlite PostgreSQL instance. Test
fixtures inject a deterministic generator and in-memory email sender; the
Resend adapter separately uses an injected fake HTTP transport. The OTP is
never included in an API response, and the deployed entry point cannot
select a fixed code or fake delivery via an environment variable. To manually
sign in through the normal local browser UI, configure a real verified Resend
sender; the mock is deliberately limited to the automated test process. The terms/privacy route is a local-development notice only; publish
approved terms/privacy, retention, deletion and contact info before launch.

## Moderator bootstrap
Register the intended moderator's verified email normally. Use the migration
owner connection (NOT app user) and call:
    SELECT synexadev.fn_grant_customer_moderator('verified-email@example.com');
Use the correct environment schema; never grant to an unverified account.
Then sign in and open My account > Moderation queue. Only moderator/admin
roles may review pending items. Approved topics appear in Upcoming councils;
approved comments appear on the associated published revision.

## Test status and launch limitations
Automated DB tests use actual migrations on PGlite and an injected mail
sender; they do not contact Resend or Google. They cover challenge expiry,
failed-attempt lockout, resend invalidation, delivery cancellation, HMAC-only
storage, replay, guest-vote merge (including collisions), account sessions,
moderation, privacy of personal history and follows, and credential-free
Google authorization setup/state checks plus the post-verification database
identity boundary. A real Google authorization-code exchange and verified
ID-token callback have not been tested. Manually verify real delivery,
Google callback, browser/mobile, consent, account logout, guest conversion,
moderation and resends. Native Google integration, provider linking, account
deletion, topic-to-council linkage UI, user reporting, notifications,
guest topic suggestions and anonymous topic votes are follow-up work.
OAuth pending state and IP rate limits are process-local; multi-instance
deployment requires a shared state/rate-limit store or equivalent design.
Schedule expired session/challenge cleanup and retention policies before
launch. External OAuth and email delivery failures must not leak secrets.
