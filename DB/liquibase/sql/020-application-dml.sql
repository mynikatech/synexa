-- Runtime application DML for the existing launch tables only.
-- The migration role remains the schema/table owner. No grant option,
-- CREATE, TRUNCATE, REFERENCES, TRIGGER, or sequence UPDATE is granted.
GRANT USAGE ON SCHEMA "${schemaName}" TO "${appRole}";
REVOKE CREATE ON SCHEMA "${schemaName}" FROM "${appRole}", PUBLIC;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
    "${schemaName}".users,
    "${schemaName}".user_profiles,
    "${schemaName}".roles,
    "${schemaName}".user_roles,
    "${schemaName}".user_sessions,
    "${schemaName}".auth_challenges,
    "${schemaName}".user_consents,
    "${schemaName}".council_categories,
    "${schemaName}".public_councils,
    "${schemaName}".council_publications,
    "${schemaName}".council_participants,
    "${schemaName}".council_media,
    "${schemaName}".council_vote_options,
    "${schemaName}".council_votes,
    "${schemaName}".council_comments,
    "${schemaName}".council_bookmarks,
    "${schemaName}".council_daily_views,
    "${schemaName}".content_reports
TO "${appRole}";

-- Existing identity sequences; no ability to reset the sequence via setval.
GRANT USAGE, SELECT ON SEQUENCE
    "${schemaName}".users_id_seq,
    "${schemaName}".user_sessions_id_seq,
    "${schemaName}".auth_challenges_id_seq,
    "${schemaName}".user_consents_id_seq,
    "${schemaName}".council_comments_id_seq,
    "${schemaName}".content_reports_id_seq
TO "${appRole}";

-- Never use GRANT ... ON ALL TABLES: tracking tables are not application data.
REVOKE ALL PRIVILEGES ON TABLE
    "${schemaName}".databasechangelog,
    "${schemaName}".databasechangeloglock
FROM "${appRole}", PUBLIC;
