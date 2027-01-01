# SYN-09.1 — Unified customer identity

Live DEV Google authentication was proven by the user's successful sign-in
with a previously unregistered Gmail account. The prior migration deliberately
rejected an email-first customer's first Google sign-in. This forward change
allows an eligible existing customer to use either auth method.

## Policy

- New Google accounts continue to follow the existing registration flow.
- A verified Google ID token for the exact same normalized **Gmail** email
  can bind its immutable Google subject to an active, already email-verified
  account with a completed profile and existing terms/privacy consent. No
  additional OTP is required in this case.
- Existing Google bindings take precedence for returning sign-in; a Google
  subject cannot be moved to a different customer or replace an existing
  bound Google subject. Changing an email claim is not an account merge.
- The customer's user ID, profile, votes, topics, bookmarks, comments,
  notifications, settings and roles are preserved. The existing session
  issuance and guest-vote merge rules are unchanged.
- Unverified, suspended or incomplete accounts are not automatically linked.
  Existing Workspace/non-Gmail email-first accounts still need to use email
  OTP until a separate explicit linking flow exists. Addresses that differ,
  including Gmail aliases, are not automatically merged.
- The API retains Google token validation, verified email, nonce, state,
  PKCE, expiry, origin and cookie controls. The database continues to use
  the original account and Google-subject advisory locks and unique
  identity constraints. Migration 110 replaces only the existing helper;
  no earlier changeset is changed, no account records are backfilled/deleted.

## Apply after SYN-09

From the repository root:

```powershell
.\gradlew.bat :DB:validate -PdbEnvironment=local
.\gradlew.bat :DB:update -PdbEnvironment=local
cd public-api
npm run typecheck
npm test
cd ..\customer
npm run typecheck
cd ..
```

Restart the backend and customer app through the existing local HTTPS
scripts. No Google Cloud or Resend credentials need changing.

## Live smoke test

1. Sign out of the successful new Gmail test account.
2. Sign in through Google with the original Gmail that registered using OTP.
   Confirm redirection to home and the existing display name/voting history.
3. Sign out, use Google again, and verify the same account.
4. Sign out, then use email OTP for the same Gmail. Verify the same profile
   and history. This is an optional live email test; automated tests use mocks.
5. Confirm that existing guest participation and the other Gmail Google account
   still work. No new user should appear during linking for the original Gmail.

After local acceptance, apply the same forward migration to each separately
configured DEV/PROD database using the appropriate migration owner. Reuse the
previous environment-specific Google redirect, issuer configuration and secrets.
Do not use development OAuth credentials in PROD.

Automated regression coverage includes normal Google/OTP login, returning
Google sign-in, exact Gmail OTP-to-Google linkage with preserved user ID,
profile, bookmarks and voting history, duplicate account prevention, Google
subject conflicts, changed email claims, OTP after link, unverified accounts,
non-Gmail Workspace collisions and suspended accounts. The live linking test
remains for the deployment owner; Google/Resend are mocked in automated tests.
