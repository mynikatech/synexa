-- Launch baseline only. Internal council orchestration remains in local Studio.
CREATE TABLE "${schemaName}".users (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email text NOT NULL,
    password_hash text,
    email_verified_at timestamptz,
    status text NOT NULL DEFAULT 'active',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE "${schemaName}".user_profiles (
    user_id bigint PRIMARY KEY,
    display_name text NOT NULL,
    preferred_language text NOT NULL DEFAULT 'English',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE "${schemaName}".roles (
    code text PRIMARY KEY,
    label text NOT NULL
);
CREATE TABLE "${schemaName}".user_roles (
    user_id bigint NOT NULL,
    role_code text NOT NULL,
    granted_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, role_code)
);
CREATE TABLE "${schemaName}".user_sessions (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id bigint NOT NULL,
    token_digest text NOT NULL UNIQUE,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    revoked_at timestamptz
);
CREATE TABLE "${schemaName}".auth_challenges (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id bigint NOT NULL,
    purpose text NOT NULL,
    secret_digest text NOT NULL,
    failed_attempts integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    consumed_at timestamptz
);
CREATE TABLE "${schemaName}".user_consents (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id bigint NOT NULL,
    consent_type text NOT NULL,
    policy_version text NOT NULL,
    granted boolean NOT NULL,
    recorded_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE "${schemaName}".council_categories (
    code text PRIMARY KEY,
    label text NOT NULL UNIQUE,
    sort_order integer NOT NULL UNIQUE
);
-- Stable council identity and visibility. Each reviewed republication creates
-- a new immutable revision, so prior votes/comments retain their context.
CREATE TABLE "${schemaName}".public_councils (
    slug text PRIMARY KEY,
    published_at timestamptz NOT NULL,
    unpublished_at timestamptz,
    revision integer NOT NULL DEFAULT 1,
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE "${schemaName}".council_publications (
    council_slug text NOT NULL,
    revision integer NOT NULL,
    title text NOT NULL,
    question text NOT NULL,
    category_code text NOT NULL,
    language text NOT NULL,
    participant_count integer NOT NULL,
    round_count integer NOT NULL,
    summary text NOT NULL,
    assessment text NOT NULL,
    caveats text NOT NULL,
    artwork text NOT NULL,
    featured boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    published_by bigint,
    PRIMARY KEY (council_slug, revision)
);
CREATE TABLE "${schemaName}".council_participants (
    council_slug text NOT NULL,
    revision integer NOT NULL,
    ordinal integer NOT NULL,
    alias text NOT NULL,
    perspective text NOT NULL,
    PRIMARY KEY (council_slug, revision, ordinal)
);
CREATE TABLE "${schemaName}".council_media (
    council_slug text NOT NULL,
    revision integer NOT NULL,
    media_type text NOT NULL,
    url text NOT NULL,
    PRIMARY KEY (council_slug, revision, media_type)
);
CREATE TABLE "${schemaName}".council_vote_options (
    council_slug text NOT NULL,
    revision integer NOT NULL,
    ballot_type text NOT NULL,
    option_key text NOT NULL,
    label text NOT NULL,
    sort_order integer NOT NULL,
    PRIMARY KEY (council_slug, revision, ballot_type, option_key),
    UNIQUE (council_slug, revision, ballot_type, sort_order)
);
CREATE TABLE "${schemaName}".council_votes (
    council_slug text NOT NULL,
    revision integer NOT NULL,
    ballot_type text NOT NULL,
    user_id bigint NOT NULL,
    option_key text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (council_slug, revision, ballot_type, user_id)
);
CREATE TABLE "${schemaName}".council_comments (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    council_slug text NOT NULL,
    revision integer NOT NULL,
    user_id bigint NOT NULL,
    body text NOT NULL,
    status text NOT NULL DEFAULT 'pending',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    moderated_by bigint,
    moderated_at timestamptz,
    moderation_reason text,
    UNIQUE (council_slug, id)
);
CREATE TABLE "${schemaName}".council_bookmarks (
    user_id bigint NOT NULL,
    council_slug text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, council_slug)
);
-- Aggregate anonymous viewing analytics; no raw device identifiers or IPs.
CREATE TABLE "${schemaName}".council_daily_views (
    council_slug text NOT NULL,
    view_date date NOT NULL,
    view_count bigint NOT NULL DEFAULT 0,
    PRIMARY KEY (council_slug, view_date)
);
CREATE TABLE "${schemaName}".content_reports (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    reporter_id bigint NOT NULL,
    council_slug text NOT NULL,
    comment_id bigint,
    reason text NOT NULL,
    status text NOT NULL DEFAULT 'open',
    created_at timestamptz NOT NULL DEFAULT now(),
    resolved_by bigint,
    resolved_at timestamptz,
    resolution_note text
);
