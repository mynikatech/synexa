# SYN-08.3 — Complete optional registration and sign-in

Apply this incremental patch after SYN-08.2. Stop the customer API and frontend
before applying the migration. The previous migrations, npm dependencies,
Windows-compatible npm test commands and guest permissions remain unchanged.

## User flow

- Join Synexa is optional. Public council and topic voting, comments and replies
  do not require an account.
- Email sign-in sends a six-digit code via the server's Resend adapter. A new
  visitor enters their email and code first. Only a correct code can reveal that
  profile setup is needed. They then choose their public display name and
  explicitly agree to the terms and privacy notice. Until completion neither
  an account nor a session exists. The code is still subject to the original
  five-minute validity; if it expires during signup, request a new code.
- Returning users with a completed profile and recorded consent sign in with
  email and code only. No second profile setup. Codes are one-use after sign-in,
  the resend timer is 60 seconds, and invalid attempts remain capped at five.
- Google web sign-in uses the existing authorization-code flow, PKCE and
  verified provider identity. A new Google identity can sign up, returning
  Google users reuse their account. OTP with the same email of an existing
  Google-created account also reuses that account. For safety, a Google
  identity is not automatically linked to an existing email-first account;
  continue using email OTP in that case. Explicit linking is not included.
- The existing saved councils, council voting history, followed topics,
  profile, sign out and moderation links remain available. Guest council and
  topic votes transfer on sign-in without double-counting. Guest comments
  retain their original public attribution.
- Real scheduled regular updates and marketing subscriptions are not sent
  by this patch. Join copy describes updates as planned.

## Local upgrade and test

From the repository root in PowerShell:

    .\gradlew.bat :DB:update -PdbEnvironment=local
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\server\scripts\env\local\https\configure-auth.ps1

The configure script creates or retains a private authentication secret and
fills missing config entries. It does not change an existing valid secret.
Edit the private file locally:

    notepad .\server\scripts\env\local\https\synexa.env

Never paste keys in chat, commit the file or put them in frontend.env. Keep
the guest-token secret separate from the authentication secret. The actual
provider credentials are not included in the code or tests.

### Resend

1. Create or open the Mynika Tech/Synexa Resend account.
2. Add a domain you own (e.g. a dedicated sending subdomain of mynikatech.in).
   Use the exact DNS records supplied by Resend. Confirm the domain is verified.
3. Create a Sending access API key limited to the verified sending domain.
4. Populate the following existing private config entries (example only;
   use your actual verified domain and your private key):

    SYNEXA_RESEND_API_KEY=<actual-key>
    SYNEXA_EMAIL_FROM="Synexa <login@verified-sending-domain>"

   Resend's official guide: https://resend.com/docs/dashboard/api-keys/permissions

### Google (web, including mobile web)

1. In Google Cloud Console, create/select the Synexa project, configure the
   OAuth consent screen and add your own account as a test user if required.
2. Create a Web application OAuth client. Register this exact authorized
   redirect URI for the local environment (the localhost relay is intentional):

    http://localhost:4100/api/v1/auth/google/relay

3. Copy the client ID and secret into the private synexa.env. Keep the existing
   local origins:

    SYNEXA_GOOGLE_CLIENT_ID=<actual-client-id>
    SYNEXA_GOOGLE_CLIENT_SECRET=<actual-client-secret>
    SYNEXA_GOOGLE_REDIRECT_URI=http://localhost:4100/api/v1/auth/google/relay
    SYNEXA_WEB_ORIGIN=https://synexa.local
    SYNEXA_API_ORIGIN=https://api.synexa.local

   Google official guide: https://developers.google.com/identity/protocols/oauth2/web-server

For deployed environments use separate credentials, actual public HTTPS
origins and the exact HTTPS /api/v1/auth/google/callback on the API domain
(no localhost relay). Do not configure credentials for a nonexistent domain.

## Validation

In public-api:

    npm run typecheck
    npm test

In customer:

    npm run typecheck
    npm run build:web

Restart the existing API and frontend services. The local HTTPS configuration
check is safe to display (it returns booleans, not keys):

    Invoke-RestMethod -Uri "https://api.synexa.local/api/v1/auth/config"

When only email is configured this should return email=True, google=False.
After configuring both, both should be True. This indicates local configuration
presence, not provider verification or successful delivery.

Manual smoke test: open https://synexa.local/account, enter a test mailbox and
verify the actual Resend email, complete your profile, check My account, then
sign out and sign in using only an email and OTP. Try invalid/expired codes,
resend and a different email. Verify an anonymous council vote appears in
your history after signing in. Once Google credentials are configured, test
a new Google account and returning Google account using the live callback.
No registration should be requested to leave a guest comment.

Automated tests use ephemeral PostgreSQL/PGlite and deterministic OTP delivery
mocks, including the real Resend request-shape test with no external calls.
Google tests exercise the real HTTP start, state/nonce/PKCE logic, callback,
local relay, guest conversion and database boundaries, with only the external
token exchange/ID-token verification boundary mocked. The actual Google
signature check uses google-auth-library in the deployed entry point; no
mock hook or fixed OTP is configured there. Browser/real email/real Google
smoke tests need the private credentials and an actual browser. Native Google
login is not implemented; launching on responsive web first is assumed.

Before public production launch, replace the development-only terms/privacy
notice with reviewed production policies, finalize account deletion and
retention/expired-session cleanup, and ensure moderation coverage. No
notification mail or provider linking is added by this milestone.
