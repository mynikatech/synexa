ALTER TABLE "${schemaName}".user_profiles ADD CONSTRAINT user_profiles_user_fk FOREIGN KEY (user_id) REFERENCES "${schemaName}".users(id);
ALTER TABLE "${schemaName}".user_roles ADD CONSTRAINT user_roles_user_fk FOREIGN KEY (user_id) REFERENCES "${schemaName}".users(id),
    ADD CONSTRAINT user_roles_role_fk FOREIGN KEY (role_code) REFERENCES "${schemaName}".roles(code);
ALTER TABLE "${schemaName}".user_sessions ADD CONSTRAINT user_sessions_user_fk FOREIGN KEY (user_id) REFERENCES "${schemaName}".users(id);
ALTER TABLE "${schemaName}".auth_challenges ADD CONSTRAINT auth_challenges_user_fk FOREIGN KEY (user_id) REFERENCES "${schemaName}".users(id);
ALTER TABLE "${schemaName}".user_consents ADD CONSTRAINT user_consents_user_fk FOREIGN KEY (user_id) REFERENCES "${schemaName}".users(id);
ALTER TABLE "${schemaName}".council_publications ADD CONSTRAINT council_publications_council_fk FOREIGN KEY (council_slug) REFERENCES "${schemaName}".public_councils(slug),
    ADD CONSTRAINT council_publications_category_fk FOREIGN KEY (category_code) REFERENCES "${schemaName}".council_categories(code),
    ADD CONSTRAINT council_publications_editor_fk FOREIGN KEY (published_by) REFERENCES "${schemaName}".users(id);
-- The stable identity and first revision are inserted atomically. The
-- current revision pointer is checked at transaction commit.
ALTER TABLE "${schemaName}".public_councils ADD CONSTRAINT public_councils_current_revision_fk
    FOREIGN KEY (slug, revision) REFERENCES "${schemaName}".council_publications(council_slug, revision) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "${schemaName}".council_participants ADD CONSTRAINT council_participants_publication_fk FOREIGN KEY (council_slug, revision) REFERENCES "${schemaName}".council_publications(council_slug, revision);
ALTER TABLE "${schemaName}".council_media ADD CONSTRAINT council_media_publication_fk FOREIGN KEY (council_slug, revision) REFERENCES "${schemaName}".council_publications(council_slug, revision);
ALTER TABLE "${schemaName}".council_vote_options ADD CONSTRAINT council_vote_options_publication_fk FOREIGN KEY (council_slug, revision) REFERENCES "${schemaName}".council_publications(council_slug, revision);
ALTER TABLE "${schemaName}".council_votes ADD CONSTRAINT council_votes_option_fk FOREIGN KEY (council_slug, revision, ballot_type, option_key) REFERENCES "${schemaName}".council_vote_options(council_slug, revision, ballot_type, option_key),
    ADD CONSTRAINT council_votes_user_fk FOREIGN KEY (user_id) REFERENCES "${schemaName}".users(id);
ALTER TABLE "${schemaName}".council_comments ADD CONSTRAINT council_comments_publication_fk FOREIGN KEY (council_slug, revision) REFERENCES "${schemaName}".council_publications(council_slug, revision),
    ADD CONSTRAINT council_comments_user_fk FOREIGN KEY (user_id) REFERENCES "${schemaName}".users(id),
    ADD CONSTRAINT council_comments_moderator_fk FOREIGN KEY (moderated_by) REFERENCES "${schemaName}".users(id);
ALTER TABLE "${schemaName}".council_bookmarks ADD CONSTRAINT council_bookmarks_user_fk FOREIGN KEY (user_id) REFERENCES "${schemaName}".users(id),
    ADD CONSTRAINT council_bookmarks_council_fk FOREIGN KEY (council_slug) REFERENCES "${schemaName}".public_councils(slug);
ALTER TABLE "${schemaName}".council_daily_views ADD CONSTRAINT council_daily_views_council_fk FOREIGN KEY (council_slug) REFERENCES "${schemaName}".public_councils(slug);
ALTER TABLE "${schemaName}".content_reports ADD CONSTRAINT content_reports_reporter_fk FOREIGN KEY (reporter_id) REFERENCES "${schemaName}".users(id),
    ADD CONSTRAINT content_reports_council_fk FOREIGN KEY (council_slug) REFERENCES "${schemaName}".public_councils(slug),
    ADD CONSTRAINT content_reports_comment_fk FOREIGN KEY (council_slug, comment_id) REFERENCES "${schemaName}".council_comments(council_slug, id),
    ADD CONSTRAINT content_reports_resolver_fk FOREIGN KEY (resolved_by) REFERENCES "${schemaName}".users(id);
