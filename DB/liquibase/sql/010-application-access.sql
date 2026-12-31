-- Synexa public catalog application access.
-- Applied by Liquibase after the initial baseline, for LOCAL, DEV and PROD.
-- Grant only the permissions required by the current read-only API.
-- Authentication, engagement and publishing grants require separate reviews.

GRANT USAGE ON SCHEMA "${schemaName}" TO "${appRole}";

GRANT SELECT ON TABLE
    "${schemaName}".public_councils,
    "${schemaName}".council_publications,
    "${schemaName}".council_categories,
    "${schemaName}".council_participants,
    "${schemaName}".council_media
TO "${appRole}";

-- Liquibase metadata is not accessible to the runtime application.
REVOKE ALL PRIVILEGES ON TABLE
    "${schemaName}".databasechangelog,
    "${schemaName}".databasechangeloglock
FROM "${appRole}";
