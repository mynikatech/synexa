ALTER TABLE "${schemaName}".users
    ADD CONSTRAINT users_email_check CHECK (email = lower(btrim(email)) AND char_length(email) BETWEEN 3 AND 254 AND position('@' in email) > 1),
    ADD CONSTRAINT users_status_check CHECK (status IN ('active','suspended','deleted')),
    ADD CONSTRAINT users_password_hash_check CHECK (password_hash IS NULL OR char_length(password_hash) BETWEEN 20 AND 512);
ALTER TABLE "${schemaName}".user_profiles
    ADD CONSTRAINT user_profiles_name_check CHECK (char_length(btrim(display_name)) BETWEEN 1 AND 80),
    ADD CONSTRAINT user_profiles_language_check CHECK (char_length(btrim(preferred_language)) BETWEEN 1 AND 40);
ALTER TABLE "${schemaName}".user_sessions
    ADD CONSTRAINT user_sessions_digest_check CHECK (token_digest ~ '^[a-f0-9]{64}$'),
    ADD CONSTRAINT user_sessions_expiry_check CHECK (expires_at > created_at),
    ADD CONSTRAINT user_sessions_revocation_check CHECK (revoked_at IS NULL OR revoked_at >= created_at);
ALTER TABLE "${schemaName}".auth_challenges
    ADD CONSTRAINT auth_challenges_purpose_check CHECK (purpose IN ('verify_email','login','reset_password')),
    ADD CONSTRAINT auth_challenges_digest_check CHECK (secret_digest ~ '^[a-f0-9]{64}$'),
    ADD CONSTRAINT auth_challenges_attempts_check CHECK (failed_attempts BETWEEN 0 AND 5),
    ADD CONSTRAINT auth_challenges_expiry_check CHECK (expires_at > created_at),
    ADD CONSTRAINT auth_challenges_consumed_check CHECK (consumed_at IS NULL OR consumed_at >= created_at);
ALTER TABLE "${schemaName}".user_consents
    ADD CONSTRAINT user_consents_type_check CHECK (consent_type IN ('terms','privacy','marketing')),
    ADD CONSTRAINT user_consents_version_check CHECK (char_length(btrim(policy_version)) BETWEEN 1 AND 40);
ALTER TABLE "${schemaName}".council_categories ADD CONSTRAINT council_categories_sort_check CHECK (sort_order > 0);
ALTER TABLE "${schemaName}".public_councils
    ADD CONSTRAINT public_councils_slug_check CHECK (char_length(slug) BETWEEN 1 AND 100 AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    ADD CONSTRAINT public_councils_revision_check CHECK (revision > 0);
ALTER TABLE "${schemaName}".council_publications
    ADD CONSTRAINT council_publications_revision_check CHECK (revision > 0),
    ADD CONSTRAINT council_publications_title_check CHECK (char_length(btrim(title)) BETWEEN 1 AND 180),
    ADD CONSTRAINT council_publications_question_check CHECK (char_length(btrim(question)) BETWEEN 1 AND 1000),
    ADD CONSTRAINT council_publications_language_check CHECK (char_length(btrim(language)) BETWEEN 1 AND 40),
    ADD CONSTRAINT council_publications_participant_check CHECK (participant_count BETWEEN 2 AND 8),
    ADD CONSTRAINT council_publications_round_check CHECK (round_count BETWEEN 1 AND 12),
    ADD CONSTRAINT council_publications_summary_check CHECK (char_length(btrim(summary)) BETWEEN 1 AND 6000),
    ADD CONSTRAINT council_publications_assessment_check CHECK (char_length(btrim(assessment)) BETWEEN 1 AND 10000),
    ADD CONSTRAINT council_publications_caveats_check CHECK (char_length(btrim(caveats)) BETWEEN 1 AND 4000),
    ADD CONSTRAINT council_publications_artwork_check CHECK (artwork IN ('council','sport','education','technology'));
ALTER TABLE "${schemaName}".council_participants
    ADD CONSTRAINT council_participants_ordinal_check CHECK (ordinal BETWEEN 1 AND 8),
    ADD CONSTRAINT council_participants_alias_check CHECK (char_length(btrim(alias)) BETWEEN 1 AND 60),
    ADD CONSTRAINT council_participants_perspective_check CHECK (char_length(btrim(perspective)) BETWEEN 1 AND 3000);
ALTER TABLE "${schemaName}".council_media
    ADD CONSTRAINT council_media_type_check CHECK (media_type IN ('cover','debate','condensed','teaser','youtube')),
    ADD CONSTRAINT council_media_url_check CHECK (url ~ '^https://[^[:space:]]+$' AND char_length(url) <= 2048);
ALTER TABLE "${schemaName}".council_vote_options
    ADD CONSTRAINT council_vote_options_type_check CHECK (ballot_type IN ('assessment','participant')),
    ADD CONSTRAINT council_vote_options_key_check CHECK (char_length(option_key) BETWEEN 1 AND 60),
    ADD CONSTRAINT council_vote_options_label_check CHECK (char_length(btrim(label)) BETWEEN 1 AND 100),
    ADD CONSTRAINT council_vote_options_sort_check CHECK (sort_order BETWEEN 1 AND 8);
ALTER TABLE "${schemaName}".council_comments
    ADD CONSTRAINT council_comments_body_check CHECK (char_length(btrim(body)) BETWEEN 1 AND 2000),
    ADD CONSTRAINT council_comments_status_check CHECK (status IN ('pending','visible','hidden','deleted')),
    ADD CONSTRAINT council_comments_moderation_check CHECK ((moderated_by IS NULL) = (moderated_at IS NULL)),
    ADD CONSTRAINT council_comments_reason_check CHECK (moderation_reason IS NULL OR char_length(moderation_reason) <= 1000);
ALTER TABLE "${schemaName}".council_daily_views
    ADD CONSTRAINT council_daily_views_count_check CHECK (view_count >= 0);
ALTER TABLE "${schemaName}".content_reports
    ADD CONSTRAINT content_reports_reason_check CHECK (char_length(btrim(reason)) BETWEEN 1 AND 1000),
    ADD CONSTRAINT content_reports_status_check CHECK (status IN ('open','resolved','dismissed')),
    ADD CONSTRAINT content_reports_resolution_check CHECK ((status = 'open' AND resolved_by IS NULL AND resolved_at IS NULL) OR (status IN ('resolved','dismissed') AND resolved_by IS NOT NULL AND resolved_at IS NOT NULL)),
    ADD CONSTRAINT content_reports_note_check CHECK (resolution_note IS NULL OR char_length(resolution_note) <= 1000);
