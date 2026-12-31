# SYN-06.2 — Application DML and separate migration ownership

This change supersedes the temporary catalog-only grants and earlier
instructions to use a migration login for publishing. Do not edit executed
baseline files or the 010-application-access change.

- LOCAL and AWS DEV: synexa_dev_user (Liquibase), synexa_app_dev (runtime).
- AWS PROD: synexa_prod_user (Liquibase), synexa_app_prod (runtime).
- Runtime receives SELECT, INSERT, UPDATE, DELETE on the 18 existing
  application tables and USAGE/SELECT on six identity sequences.
- Runtime does not own the schema or tables, cannot create schema objects,
  alter/drop/truncate tables or grant privileges, and cannot access
  databasechangelog/databasechangeloglock. The bootstrap prevents database
  CREATE/TEMP; the new changeset precondition checks those restrictions and
  that the runtime role is not a member of the migration role.
- The public API stays GET-only for existing customer catalog routes.
  DML capability in PostgreSQL is not authorization for anonymous customers.
  Admin-only publication remains behind the local studio's loopback/same-origin
  gate. Future authentication and server-side authorization must precede any
  public write endpoint. New application tables will receive explicit grants
  through future Liquibase changesets.

## Apply LOCAL via the existing Gradle workflow

```powershell
.\gradlew.bat :DB:validate -PdbEnvironment=local
.\gradlew.bat :DB:update -PdbEnvironment=local
.\gradlew.bat :DB:status -PdbEnvironment=local
```

The existing LOCAL/DEV/PROD master changelogs include the new YAML via
includeAll. Each environment uses its own schema, migration login and app role.
Never target AWS when running a local test. No separate psql grants are needed.

The public API and local admin publisher both use the existing
server/scripts/env/local/https/synexa.env. Do not use migration credentials
in app configuration. The old publisher.env is no longer read; remove it
securely if created. Its ignore rule remains to avoid an accidental check-in.

Restart the local admin GUI with npm run dev:video and the public API using
start-backend.ps1. Nginx and customer Expo do not need a restart for this change.

## Verify as the application login

```sql
SELECT current_user,
       has_table_privilege(current_user, 'synexadev.public_councils', 'SELECT') AS can_select,
       has_table_privilege(current_user, 'synexadev.public_councils', 'INSERT') AS can_insert,
       has_table_privilege(current_user, 'synexadev.public_councils', 'UPDATE') AS can_update,
       has_table_privilege(current_user, 'synexadev.public_councils', 'DELETE') AS can_delete,
       has_schema_privilege(current_user, 'synexadev', 'CREATE') AS can_create,
       has_table_privilege(current_user, 'synexadev.databasechangelog', 'SELECT') AS can_read_liquibase;
```

Expected: four DML privileges true, CREATE and Liquibase SELECT false.
The local publisher uses the same account as the API; publishing errors now
distinguish common permission, login, connectivity and file errors without
logging passwords or connection strings.
