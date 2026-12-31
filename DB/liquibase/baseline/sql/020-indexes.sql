CREATE UNIQUE INDEX users_email_ci_idx ON "${schemaName}".users (lower(email));
CREATE INDEX user_roles_role_idx ON "${schemaName}".user_roles (role_code);
CREATE INDEX user_sessions_user_idx ON "${schemaName}".user_sessions (user_id, expires_at) WHERE revoked_at IS NULL;
CREATE INDEX auth_challenges_user_idx ON "${schemaName}".auth_challenges (user_id, purpose, expires_at) WHERE consumed_at IS NULL;
CREATE INDEX user_consents_user_idx ON "${schemaName}".user_consents (user_id, consent_type, recorded_at DESC);
CREATE INDEX public_councils_publication_idx
    ON "${schemaName}".public_councils (published_at DESC, slug) WHERE unpublished_at IS NULL;
CREATE INDEX council_publications_category_idx ON "${schemaName}".council_publications (category_code, council_slug, revision);
CREATE UNIQUE INDEX council_participants_alias_ci_idx
    ON "${schemaName}".council_participants (council_slug, revision, lower(alias));
CREATE INDEX council_votes_tally_idx ON "${schemaName}".council_votes (council_slug, revision, ballot_type, option_key);
CREATE INDEX council_comments_visible_idx ON "${schemaName}".council_comments (council_slug, created_at DESC) WHERE status = 'visible';
CREATE INDEX council_comments_moderation_idx ON "${schemaName}".council_comments (status, created_at);
CREATE INDEX council_comments_user_idx ON "${schemaName}".council_comments (user_id);
CREATE INDEX council_bookmarks_council_idx ON "${schemaName}".council_bookmarks (council_slug);
CREATE INDEX content_reports_queue_idx ON "${schemaName}".content_reports (status, created_at);
CREATE INDEX content_reports_council_idx ON "${schemaName}".content_reports (council_slug, comment_id);
-- A user may report a particular council/comment once; a null comment marks a council report.
CREATE UNIQUE INDEX content_reports_council_unique_idx ON "${schemaName}".content_reports (reporter_id, council_slug) WHERE comment_id IS NULL;
CREATE UNIQUE INDEX content_reports_comment_unique_idx ON "${schemaName}".content_reports (reporter_id, comment_id) WHERE comment_id IS NOT NULL;
