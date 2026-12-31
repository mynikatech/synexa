-- Shared implementation invoked by DB/env/{local,dev,prod}/001-create-synexa-*.sql.
-- The physical database and schema are provisioned before Liquibase.
\set ON_ERROR_STOP on
\if :{?environment}
\else
  DO $$ BEGIN RAISE EXCEPTION 'Use an environment bootstrap entry point'; END $$;
\endif

SELECT db_name, schema_name, migrate_role, app_role, env='prod' AS prod_mode,
       env='local' AS local_mode
FROM (VALUES
  ('local','synexa_dev','synexadev','synexa_dev_user','synexa_app_dev'),
  ('dev','synexa_dev','synexadev','synexa_dev_user','synexa_app_dev'),
  ('prod','synexa','synexa','synexa_prod_user','synexa_app_prod')
) AS t(env,db_name,schema_name,migrate_role,app_role)
WHERE env=:'environment'
\gset

SELECT current_database()='postgres'
   AND (NOT :'local_mode'::boolean OR current_user='postgres')
   AND (NOT :'prod_mode'::boolean OR EXISTS (SELECT 1 FROM pg_database WHERE datname=:'db_name'))
   AND NOT EXISTS (SELECT 1 FROM pg_database WHERE datname=:'db_name' AND pg_get_userbyid(datdba)<>current_user)
   AND NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN (:'migrate_role', :'app_role')
       AND (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls OR NOT rolcanlogin))
   AS safe_target
\gset
\if :safe_target
\else
  DO $$ BEGIN RAISE EXCEPTION 'Wrong administrator, database owner, or role privileges; PROD database must already exist from Terraform'; END $$;
\endif

SELECT NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname=:'migrate_role') AS new_migrator,
       NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname=:'app_role') AS new_app
\gset
\if :new_migrator
  SELECT format('CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS', :'migrate_role') \gexec
  \echo Set password for :migrate_role
  \password :migrate_role
\endif
\if :new_app
  SELECT format('CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS', :'app_role') \gexec
  \echo Set password for :app_role
  \password :app_role
\endif

-- Local and AWS DEV create the database if absent, owned by the administrator.
-- PROD is provisioned by Terraform/RDS; the earlier preflight requires it.
SELECT format('CREATE DATABASE %I OWNER %I ENCODING ''UTF8'' TEMPLATE template0', :'db_name', current_user)
WHERE NOT :'prod_mode'::boolean AND NOT EXISTS (SELECT 1 FROM pg_database WHERE datname=:'db_name')
\gexec
\connect :db_name
-- Do not replace prior ownership or migration history.
SELECT NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname=:'schema_name'
                     AND pg_get_userbyid(nspowner)<>:'migrate_role')
       AND to_regclass(format('public.%I', :'schema_name' || '_databasechangelog')) IS NULL
       AND to_regclass(format('public.%I', :'schema_name' || '_databasechangeloglock')) IS NULL
       AS safe_schema
\gset
\if :safe_schema
\else
  DO $$ BEGIN RAISE EXCEPTION 'Existing schema owner or legacy Liquibase tracking detected; request a forward migration'; END $$;
\endif

BEGIN;
-- RDS administrator is not a superuser. Use a temporary SET ROLE membership
-- when required (PostgreSQL 16+; local installation is PostgreSQL 17).
-- Existing memberships are not altered or revoked.
SELECT NOT pg_has_role(current_user, :'migrate_role', 'SET') AS needs_membership,
       EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.roleid
                WHERE r.rolname=:'migrate_role' AND m.member= (SELECT oid FROM pg_roles WHERE rolname=current_user)) AS direct_membership
\gset
\if :needs_membership
  \if :direct_membership
    DO $$ BEGIN RAISE EXCEPTION 'Existing administrator membership lacks SET permission; review before proceeding'; END $$;
  \endif
  SELECT format('GRANT %I TO %I WITH SET TRUE, INHERIT FALSE', :'migrate_role', current_user) \gexec
\endif

REVOKE ALL ON DATABASE :"db_name" FROM PUBLIC;
GRANT CONNECT ON DATABASE :"db_name" TO :"migrate_role", :"app_role";
-- The unchanged initial baseline contains CREATE SCHEMA IF NOT EXISTS.
-- Grant CREATE only on this dedicated database, never cluster-level CREATEDB.
GRANT CREATE ON DATABASE :"db_name" TO :"migrate_role";
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
CREATE SCHEMA IF NOT EXISTS :"schema_name" AUTHORIZATION :"migrate_role";
SET ROLE :"migrate_role";
GRANT USAGE ON SCHEMA :"schema_name" TO :"app_role";
RESET ROLE;
-- Scope search_path to this database rather than altering other databases.
ALTER ROLE :"migrate_role" IN DATABASE :"db_name" SET search_path TO :"schema_name", pg_catalog;
ALTER ROLE :"app_role" IN DATABASE :"db_name" SET search_path TO :"schema_name", pg_catalog;
\if :needs_membership
  SELECT format('REVOKE %I FROM %I', :'migrate_role', current_user) \gexec
\endif
COMMIT;
\echo Bootstrap complete. Database :db_name schema :schema_name migration login :migrate_role application login :app_role
