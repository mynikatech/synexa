# SYN-07.4 — Anonymous audience voting

## Scope
A published council offers two independent ballots: agreement with the
moderator assessment, and most convincing AI participant. Options are read
from the existing revision-specific ballot tables. A guest can vote without
registration and change their choice. Results are returned only for ballots
that guest has answered, and update immediately after a vote and every 20
seconds while results are visible. Registered vote counts are included.
Neither other guests' tokens nor individual ballots are exposed.

## Schema
The corrected 030-anonymous-voting changeset extends the existing
council_votes table; there is no separate guest-vote table. It adds a
surrogate identity primary key and an optional visitor digest. A check
constraint requires exactly one identity (registered user or guest digest).
Two partial unique indexes enforce one active vote per ballot/revision for
each registered user or guest. Existing registered votes, original ballot
foreign keys and tally indexes are preserved.

040-council-functions defines the PostgreSQL function interface for health,
publication, unpublication, public/admin retrieval, polls and guest voting.
Server business SQL is confined to parameterized function calls. No custom
triggers are introduced. Functions run with caller privileges, with explicit
schema qualification and PUBLIC execution revoked. The application retains
the existing 020 DML privileges; the database does not prohibit direct DML
by that credential. Restricting the role to execution only is a separate
security-policy choice. New privileges are sequence usage/select and function
execution, not DDL.

Both changesets are discovered by the existing local/dev/prod master
changelogs, using schemaName and appRole properties. Baseline and applied
010/020 changesets are untouched; no bootstrap rerun or reset is required.
**Apply the correction before executing 030.** If the earlier 030 has already
run in any environment, stop and prepare a forward-only corrective migration
instead of modifying an executed change.

Casting uses a revision check and locks the published pointer within one
statement. Republishing creates a new ballot revision: prior votes are
retained but not counted against the new revision.

## Local execution
Stop the API and Expo frontend. From the repository root:
    .\gradlew.bat :DB:update -PdbEnvironment=local
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\server\scripts\env\local\https\configure-voting.ps1
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\server\scripts\env\local\https\start-backend.ps1
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\server\scripts\env\local\https\start-frontend.ps1
Run the services in separate terminals. No nginx restart or admin studio
update is required. Do not commit synexa.env. The configuration script only
generates a secret if absent/empty, retains existing valid secrets, refuses
invalid nonempty secrets, and adds the local trusted-proxy setting if missing.
For AWS, provision a unique persistent 64-hex-character secret in the private
backend environment. Do not rotate it casually; that invalidates guest cookies.
Enable SYNEXA_TRUST_LOOPBACK_PROXY only if the actual loopback reverse proxy
overwrites X-Real-IP, as the existing local Nginx does.

## API and protection
GET/POST /api/v1/councils/:slug/polls. A GET returns a signed, random, one-year
host-only HTTPS HttpOnly SameSite=Lax cookie if absent. POST must send that
cookie, the current revision, a supported ballot and a valid option. The DB
stores only the SHA-256 visitor digest, not the raw cookie or IP. Browser
requests use credentials: include and the existing exact-origin HTTPS allowlist.
No external polling, OTP or CAPTCHA provider. Per-process bounded rate limits
for IP and guest token help reduce abuse; IP keys are hashed and temporary.
A multi-instance production API needs shared/edge rate limiting for comparable
protection across instances. Cookie deletion or multiple browsers can allow
additional votes; these results are audience polls, not verified one-person
one-vote surveys. Future registration needs explicit guest-to-account merging
to avoid double-counting. Native Expo cookie persistence requires device
testing; the shared Expo UI and HTTPS mobile-browser flow are the launch focus.

## Tests
API integration tests exercise the actual migration SQL as a migration role,
preservation of registered votes, application-role DML and function privileges, token integrity, CORS credentials and origin
checks, missing cookies, invalid options, one active vote per visitor/ballot,
concurrent updates, two independent guests, aggregate account votes, rate
limiting, unpublish and stale revision checks. Expo web typecheck/build and
browser/mobile acceptance testing are separate.

Browser acceptance:
1. Open a published council; two polls show options but not aggregate counts.
2. Vote on the verdict; see results. Change your vote; total does not rise.
3. Vote for a participant; both independent results appear.
4. Refresh/reopen in the same browser; choices are retained.
5. Open an incognito window, vote, and verify the result updates in the first
   window (immediately on refresh or within the periodic interval).
6. Ensure an unpublished council has no voting endpoint. A new publication
   version starts a new ballot, retaining old records in the database.
