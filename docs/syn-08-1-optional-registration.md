# SYN-08.1 — Optional registration and public discussion

Apply after SYN-08 v2. Do not reapply older patches or change the checksums of
changesets 050 or 060. New changeset 070 is an incremental database upgrade.

## Customer experience

- No account required to read public councils, cast council votes, read approved
  comments/replies, submit comments/replies, suggest topics or vote on approved
  upcoming topics.
- Registration remains visible. Account holders can save councils, keep their
  council voting history across devices, and follow upcoming topics. Regular
  email updates are planned, not sent by this release.
- Guest display names are optional; unnamed visitors appear as Guest. Named
  guests are explicitly labelled Guest. Signed-in comments use the profile name.
  Guest names are not verified identities. No email is required to comment.
- All comments and replies initially enter the existing moderator queue. Public
  views never include pending/rejected messages. A verified moderator account
  must be available even though public registration is optional.
- Comments belong to a council and retain their original publication revision.
  Approved historical comments remain readable while the council is public.
  Prior versions are labelled in the UI; unpublished councils hide the whole
  discussion. Root comments and their one-level reply threads each have 50-item
  cursor pages (More comments/More replies), not a hard cap on readable comments.
  A reply requires an approved, visible root on the same council. You can add
  additional replies within a thread; deeper nesting is not supported.
- Signing in transfers existing guest council and upcoming-topic votes to the
  account without a duplicate count. Guest comments and suggestions remain
  attributed as Guest rather than being retroactively assigned to an account.

## Anti-spam and privacy

- The existing signed Secure HTTP-only guest cookie identifies a browser; the
  database stores a digest rather than the raw token. Cookie consent/retention
  and privacy disclosures must be finalized before public launch.
- Guest comments and replies share a limit of 5 per hour per browser, 20
  per hour per IP. Registered comments/replies retain 10 per hour per account.
- Guest suggestions: 3/day per browser, 10/day per IP. Registered suggestions:
  5/day per account.
- Guest upcoming-topic vote operations: 20/minute per browser, 120/minute per
  IP. One vote per topic per guest or account; remove or recast idempotently.
- Guest identity initialization: 120 requests per 10 minutes per IP. All
  engagement reads are also rate-limited. IP keys are hashed in process memory,
  never stored in the DB. Failed/invalid guest write attempts may consume
  allowance. Persistent content submission caps are additionally enforced in
  PostgreSQL.
- Browser cookies aren't proofs of real-world unique users. Cookie deletion,
  multiple devices, shared IPs and multiple API instances complicate abuse
  prevention. IP limits are process-local; use a shared rate store for scale,
  monitor abuse, and add reporting/challenge controls as needed. Keep public
  posting moderated. Reporting, comment edit/delete, reactions and automatic
  moderation are not implemented here.
- Existing account-only endpoints and moderator authorization remain protected.

## Local verification

Stop the API and customer frontend. Apply the incremental migration:
    .\gradlew.bat :DB:update -PdbEnvironment=local

Then in public-api:
    npm run typecheck
    npm test
    npm run test:auth

In customer:
    npm run typecheck
    npm run build:web

Restart API and customer frontend. The existing SYNEXA_GUEST_TOKEN_SECRET
must be configured (SYN-07.4B). No Resend or Google credentials are necessary
to browse, submit guest comments, suggest topics or vote; a real verified
moderator account requires configured sign-in. Backend tests use mocks.

Test both as a guest and with a moderator account. Submit a comment and a
reply, check that neither is publicly visible until approved, and then view
them in another browser. Verify that a guest can suggest a topic and vote,
an account can follow it, guest vote conversion does not double-count, and
unpublished councils no longer display comments.
