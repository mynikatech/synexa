-- Run after Liquibase as the matching Synexa schema owner.
-- psql -X -v ON_ERROR_STOP=1 -v environment=local -d synexa_dev -U synexa_dev_user -f DB/scripts/grant-application-access.sql
\set ON_ERROR_STOP on
\if :{?environment}
\else
  DO $$ BEGIN RAISE EXCEPTION 'Missing environment'; END $$;
\endif
SELECT db_name, schema_name, migrate_role, app_role
FROM (VALUES
  ('local','synexa_dev','synexadev','synexa_dev_user','synexa_app_dev'),
  ('dev','synexa_dev','synexadev','synexa_dev_user','synexa_app_dev'),
  ('prod','synexa','synexa','synexa_prod_user','synexa_app_prod')
) AS t(env,db_name,schema_name,migrate_role,app_role)
WHERE env=:'environment'
\gset
SELECT current_database()=:'db_name' AND current_user=:'migrate_role'
   AND EXISTS (SELECT 1 FROM pg_namespace WHERE nspname=:'schema_name'
                   AND pg_get_userbyid(nspowner)=:'migrate_role') AS safe_target
\gset
\if :safe_target
\else
  DO $$ BEGIN RAISE EXCEPTION 'Connect to the matching Synexa database as its schema owner'; END $$;
\endif
BEGIN;
GRANT USAGE ON SCHEMA :"schema_name" TO :"app_role";
GRANT SELECT ON :"schema_name".public_councils, :"schema_name".council_publications,
  :"schema_name".council_categories, :"schema_name".council_participants,
  :"schema_name".council_media TO :"app_role";
COMMIT;
