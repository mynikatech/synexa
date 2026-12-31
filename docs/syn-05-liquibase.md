# SYN-05.6 — Memgine-aligned database bootstrap and Liquibase launch baseline

The Gradle DB module mirrors Memgine's established setup: Gradle 8.13,
Liquibase Gradle plugin 2.2.0, Liquibase 4.29.2, JDBC PostgreSQL 42.7.8,
Picocli 4.6.1; environment-specific YAML masters, shared baseline and numbered
change files. The wrapper is the same wrapper from the Memgine project.

| environment | database | database owner | schema | schema owner / Liquibase | app login |
| --- | --- | --- | --- | --- | --- |
| LOCAL | synexa_dev | postgres | synexadev | synexa_dev_user | synexa_app_dev |
| AWS DEV | synexa_dev | RDS administrator | synexadev | synexa_dev_user | synexa_app_dev |
| AWS PROD | synexa | RDS administrator | synexa | synexa_prod_user | synexa_app_prod |

LOCAL and AWS DEV use the same names on **different PostgreSQL instances**,
as in Memgine. Never point DEV at LOCAL or vice versa. Database-name and
login validation cannot distinguish the two hosts; confirm the actual
endpoint before running. Synexa has its own physical database and logins,
not Memgine or Apnafund data. AWS PROD database provisioning is a future
Terraform/RDS task; its bootstrap requires the physical database to exist.
No cloud infrastructure is created by this patch.
Liquibase metadata lives in the bootstrapped application schema using
Liquibase's standard tracking table names.
A deployment role with the relevant database/schema privileges is required.
All DDL uses qualified identifiers; generic destructive Gradle Liquibase tasks
are disabled. Future changes are new numbered YAML and SQL files, never edits
to applied changesets.

## Baseline layout (before the first database update)

This physical structure follows Memgine:

- `liquibase/baseline/sql/001-schema-creation.sql`
- `liquibase/baseline/sql/010-tables.sql`
- `liquibase/baseline/sql/020-indexes.sql`
- `liquibase/baseline/sql/030-foreign-keys.sql`
- `liquibase/baseline/sql/040-validation-constraints.sql`
- `liquibase/baseline/sql/050-reference-data.sql`

The YAML baseline invokes all six populated files in order: schema, tables,
indexes, foreign keys, validation constraints and reference data. Only roles
and category lookup values are seeded; no demo users, votes or councils.
After the first update, the baseline is immutable. Subsequent changes use
`liquibase/changes/` and supporting SQL in `liquibase/sql/`. The empty changes
directory is intentionally allowed. The generated `DB/build/` remains ignored.

**Important:** apply SYN-05.6 only before the first bootstrap or Liquibase
update. It replaces SYN-05.5 naming and tracking placement without altering
any of the six SYN-05.4 baseline SQL files. If an older bootstrap or baseline
has already run, stop and request a compatible forward-only migration. Do not clear checksums,
drop data, or run this revised baseline on that database.

## Launch scope

The 18 application tables are described in [database reference](../DB/reference/README.md).
Public catalog and editorial publication use normalized rows and preserve every
approved revision. The existing public JSON API contract is unchanged.
The remaining tables provide storage for the launch customer account,
authentication, engagement and moderation features. Those write APIs and
customer screens are not implemented by this baseline. The initial API is
still read-only for visitors; there is no automatic account provisioning.

## Step 1 — Environment bootstrap (no pgAdmin DDL)

Memgine's PostgreSQL model creates the database under the administrator,
and the schema under the Liquibase login. Synexa follows that model.
The PostgreSQL server must already exist. Run with a privileged connection
to the maintenance database `postgres`:

```powershell
cd D:\MynikaTech\Synexa
& "C:\Program Files\PostgreSQL\17\bin\psql.exe" -X -h 127.0.0.1 -p 5432 -U postgres -d postgres -v ON_ERROR_STOP=1 -f .\DB\env\local\001-create-synexa-dev.sql
```

The script creates `synexa_dev` owned by `postgres`, `synexadev` owned
by `synexa_dev_user`, and the `synexa_app_dev` login. Two new logins are
prompted for unique passwords using psql's masked prompt. Existing passwords
are never reset. No data is dropped. The bootstrap rejects unexpected
database/schema ownership, elevated application role privileges and legacy
public-schema migration tracking. It only changes privileges in the selected
database, not Memgine or Apnafund. If a prior failed run leaves a login with
no password, an authorized administrator can set it using `\password LOGIN`.

AWS DEV uses `DB/env/dev/001-create-synexa-dev.sql` as the RDS administrator
against the DEV endpoint. AWS PROD uses
`DB/env/prod/001-create-synexa-prod.sql` after Terraform creates the database.
The common `DB/scripts/bootstrap-environment.sql` handles temporary
SET ROLE membership for RDS administrators who need it, removing the newly
granted membership in the same transaction. Use PostgreSQL 16+ for that
syntax and a trusted TLS connection. Do not use cloud scripts on a local host.
The AWS scripts have not yet been tested on RDS.

## Step 2 — Configure Liquibase and apply the baseline

From the Synexa repository root:

```powershell
Copy-Item DB\env\local\liquibase.local.properties.example DB\env\local\liquibase.local.properties
notepad DB\env\local\liquibase.local.properties
```

Set:
```properties
url=jdbc:postgresql://127.0.0.1:5432/synexa_dev
username=synexa_dev_user
password=YOUR_LOCAL_PASSWORD
```

The real properties file is ignored. For DEV/PROD, use
LIQUIBASE_URL, LIQUIBASE_USERNAME and LIQUIBASE_PASSWORD from the deployment
secret mechanism, or the corresponding untracked environment file. Keep
passwords out of command arguments, committed files, and chat. Check the target
carefully; migration login owns the application schema and has CREATE on that
dedicated database for the existing initial schema changeset. It does not
have cluster-level CREATEDB or CREATEROLE privileges.

```powershell
.\gradlew.bat :DB:validate -PdbEnvironment=local
.\gradlew.bat :DB:updateSQL -PdbEnvironment=local
# Inspect the SQL before applying it. It should target synexadev and Synexa tracking tables only.
.\gradlew.bat :DB:update -PdbEnvironment=local
.\gradlew.bat :DB:status -PdbEnvironment=local
# Repeat update to verify no outstanding changesets.
.\gradlew.bat :DB:update -PdbEnvironment=local
```

DEV and PROD use `-PdbEnvironment=dev` or `prod` on approved RDS endpoints.
Gradle rejects mismatched database names and migration login names.
The database name cannot distinguish LOCAL from AWS DEV, so inspect the hostname too.

## Step 3 — Grant application access

After the baseline succeeds, run as the schema owner:

```powershell
& "C:\Program Files\PostgreSQL\17\bin\psql.exe" -X -h 127.0.0.1 -p 5432 -U synexa_dev_user -d synexa_dev -v environment=local -f .\DB\scripts\grant-application-access.sql
```

The two login names match Memgine's pattern. Unlike Memgine's broader
default CRUD grants, the Synexa customer API receives only the existing
public-catalog SELECT privileges for now. Additional grants are introduced
with authenticated APIs rather than pre-granting access to accounts and
sessions. The catalog SELECT grants include scheduled/withdrawn revisions;
the existing API enforces public visibility in its queries. This is
deliberate least privilege relative to blanket CRUD grants.

## App connection

Set `public-api/.env` to the application login and `DB_ENVIRONMENT=local`:

```dotenv
DATABASE_URL=postgresql://synexa_app_dev:URL_ENCODED_PASSWORD@127.0.0.1:5432/synexa_dev
DB_ENVIRONMENT=local
```

For the trusted admin-only publication CLI, use the migration/schema owner
login in a separate process with its own securely supplied DATABASE_URL.
The public server rejects migration credentials; the CLI rejects app
credentials. No separate publisher login is created at this stage.
Before exposing publishing as a service, define an appropriately restricted
publisher role. The administrative CLI never runs as the customer server.

If the earlier provisional `npm run migrate` was already executed, it may have
created `public.public_councils`. This update will not drop, modify or copy that
table; preserve it, review any records, then republish approved data to the
new schema. Do not run a drop command.

## Verification
`public-api/npm test` exercises the exact SQL linked by the changelog against
PGlite, including all six baseline steps, foreign keys, constraints, reference
rows, no demo data, separate LOCAL/DEV and PROD schemas, normalized publication
round trips, revision preservation, vote integrity, comment/report validation,
withdrawal, HTTP visibility and isolation from a decoy public table. These tests do not execute the Java Liquibase runner.
The read-only acceptance query is `DB/tests/001-public-councils-baseline.sql`.
Actual psql bootstrap (including CREATE DATABASE and password prompts) and
Gradle/Liquibase execution need acceptance testing against the laptop database.
The integration tests execute the table/index/constraint/reference SQL as
non-superuser schema owners, exercise the app grants, login validation and
permissions in PGlite. PGlite cannot simulate database-level grants; the
redundant pre-created schema step is tested as admin.
They do not simulate the whole psql physical bootstrap or Java Liquibase.
