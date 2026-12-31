# Synexa launch database reference (SYN-05.4)

Separate databases: `synexa_dev` (LOCAL and AWS DEV on separate instances), `synexa` (PROD).
Physical database owned by provisioning administrator; schema by migration login.
LOCAL/DEV schema: `synexadev`. PROD schema: `synexa`.
The API selects its schema via `DB_ENVIRONMENT`. Liquibase tracking tables
are separate from the 18 application tables.

## Accounts and access (7)

| Table | Purpose |
| --- | --- |
| users | Stable identity, normalized email, verification and account status; optional password hash |
| user_profiles | Public display name and preferred language |
| roles | Customer, moderator and admin reference roles |
| user_roles | Account role assignments |
| user_sessions | Expiring/revocable session token digests |
| auth_challenges | Expiring verification, password reset or login challenges and attempt counts |
| user_consents | Versioned terms/privacy/marketing consent records |

Authentication is not yet implemented. Future services must use a suitable
password hashing library, secure random session identifiers, and keyed
digests for low-entropy verification codes. Never store raw passwords,
session tokens or OTPs. Enforce expiry, replay prevention, rate limits,
verified email and role authorization in the service layer. Consent policy
text, retention/anonymization workflows and account deletion handling
must be implemented before accepting real customer accounts.

## Public catalog (5)

| Table | Purpose |
| --- | --- |
| council_categories | Launch categories shared with customer catalog |
| public_councils | Stable slug, publication schedule, withdrawal and current revision |
| council_publications | Reviewed title, question, summary, conclusion, limitations and metadata per revision |
| council_participants | Ordered public aliases and summarized positions per revision |
| council_media | Approved cover, full debate, condensed video, teaser and YouTube URLs per revision |

The existing publisher creates a new revision and switches current visibility
atomically. Previous revisions are retained; the publisher does not update
or delete them. The read API exposes only the current approved publication
when its scheduled date has arrived and it has not been withdrawn.
Private prompts, provider mappings, raw replies and evidence workspaces
remain in the local Council Studio. Video files live in approved media
hosting, not PostgreSQL.

## Engagement and moderation (6)

| Table | Purpose |
| --- | --- |
| council_vote_options | Revision-specific assessment and participant choices |
| council_votes | One choice per account, revision and ballot |
| council_comments | Revision-specific comments, pending by default for moderation |
| council_bookmarks | Saved councils per account |
| council_daily_views | Aggregate daily counts without raw device IDs or IP addresses |
| content_reports | User reports about a council or its comments, with resolution fields |

The publisher creates agree/disagree/not sure choices for the assessment and
participant choices when at least two public positions exist. Future voting
APIs must use the current visible revision; older ballots retain their
original meaning and are not combined into a revised tally. Bookmarks
reference the stable slug. Comment visibility and report resolution require
authorized moderator actions. No customer engagement endpoints or moderation
UI are implemented yet. View counts are aggregate visits, not unique users.

## Migration discipline

Only reference roles and categories are seeded. No demo or production user
accounts, councils or engagement data are inserted. After any initial
baseline is applied, never change its contents or checksum. Add new numbered
YAML files to `liquibase/changes/` and SQL files to `liquibase/sql/`.
The launch baseline deliberately excludes internal orchestration, prompts
and responses, AI assistants, jobs, voice libraries, subscriptions and billing.
