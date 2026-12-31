# SYN-05.1 — Public customer app and publication database

## Architecture
- `frontend/`: existing Next.js internal Council and Video Studio; unchanged.
- `customer/`: separate Expo SDK 55 / React Native / Expo Router app, shared for web, Android and iOS. Web exports to `customer/dist/`.
- `public-api/`: independent Node HTTP API + PostgreSQL. Public catalog is a separate, explicitly curated data model. It is not a view of local private IndexedDB, and does not ingest private backups.
- Media assets are approved, externally hosted HTTPS URLs. Full debate, condensed video, teaser and optional YouTube link are independently assignable. The teaser can be produced outside Synexa. No speech model or renderer is required by the public API or app.
- Launch engagement: authenticated accounts, voting, comments, bookmarks and moderation (storage prepared in SYN-05.4; APIs and screens still to build). Later: server-side private council service, AI-assistant orchestration, durable render queue/workers and object storage. Keep API domains and database privileges separated. Do not deploy the localhost-only render API as a public endpoint.

## First local GUI test (no database required)
On Windows PowerShell from repository root:

```powershell
cd customer
npm ci
npm run web
```

The dev app uses clearly marked illustrative content if no API URL is set. It never silently falls back to demo data if a configured API is unreachable. For Android/iOS, `npm start` starts Expo Go; scan its QR code on a compatible Expo Go installation on the same network. SDK 55 is used to match the existing Memgine workflow; install a compatible Expo Go version, or use a development build if the installed Expo Go no longer supports SDK 55. Expo Go is a development tool, not the final customer app.

## Local PostgreSQL test (Liquibase)
Use the existing PostgreSQL deployment pattern, with a dedicated Synexa database and Synexa-specific schema. Do not run direct schema/table creation in pgAdmin. All versioned DDL is owned by the standalone `DB` Gradle module and applied through Liquibase. See [database configuration and migration](syn-05-liquibase.md). Apply the SYN-05.6 bootstrap/configuration and SYN-05.4 launch baseline before the first Liquibase update; if an earlier baseline was already applied, even partially, stop and request a compatible migration.

From the repository root, bootstrap the dedicated LOCAL database first using
`DB/env/local/001-create-synexa-dev.sql` as described in the database guide. Then
configure the LOCAL properties file and run:

```powershell
Copy-Item DB\env\local\liquibase.local.properties.example DB\env\local\liquibase.local.properties
notepad DB\env\local\liquibase.local.properties
.\gradlew.bat :DB:validate -PdbEnvironment=local
.\gradlew.bat :DB:updateSQL -PdbEnvironment=local
.\gradlew.bat :DB:update -PdbEnvironment=local
.\gradlew.bat :DB:status -PdbEnvironment=local
```

Review the SQL output before update. The bootstrap creates the dedicated `synexa_dev` database and `synexadev` schema; Liquibase creates the tables and tracking metadata as schema owner `synexa_dev_user`.

```powershell
cd public-api
npm ci
Copy-Item .env.example .env
notepad .env
# With DATABASE_URL set securely to the migration login (admin-only CLI):
npm run publish -- examples/demo-council.json --confirm-public
# In a separate terminal with application DATABASE_URL (or app .env):
npm start
```

After Liquibase, apply `DB/scripts/grant-application-access.sql` as described in
the database guide. Set `DATABASE_URL` to the dedicated `synexa_dev` database
and `DB_ENVIRONMENT=local` (URL-encode special characters). Use the migration
login only for the trusted admin CLI and the application login for the server,
in separate terminals with their respective connection credentials. No runtime DDL is performed. The application reads only explicitly schema-qualified public catalog tables and reconstructs the existing public JSON format.

In a separate terminal:
```powershell
Invoke-RestMethod http://127.0.0.1:4100/health
Invoke-RestMethod http://127.0.0.1:4100/api/v1/councils
cd D:\MynikaTech\Synexa\customer
Copy-Item .env.example .env
npm run web
```

If the dev web server chose a port other than 8081, update `CORS_ORIGINS` in the API .env, restart the API. The API-backed example is labelled DEMO in its title and text; never seed it in prod.

For a phone: bind API `HOST=0.0.0.0` only on a trusted local development network; set `EXPO_PUBLIC_API_URL=http://YOUR_LAPTOP_LAN_IP:4100` in customer/.env; use Expo Go with the same LAN. Allow the development port on the Windows private-network firewall only if needed, not public networks. Restart Metro with `npm start -- --clear` when env changes. Remote production API must be HTTPS.

## Publishing an approved council
1. Produce full and condensed video using the local studio; produce the teaser separately if preferred. Host reviewed video assets, posters and captions in your public media storage. MP4 hosting must support byte range requests for seeking; configure CORS if needed. Create a direct HTTPS URL for each MP4, not a share-page URL.
2. Create a new editorial JSON file matching `public-api/examples/demo-council.json` and the strict contract in `customer/src/catalog-contract.ts`. Include only approved public summaries and aliases, moderator assessment, limitations, audience title/question, category/language, participant/round count, chosen artwork or HTTPS cover URL, and optional direct media URLs. Do not copy private prompts, provider mappings, captured conversations, provenance, internal notes, or keys. All submitted text requires manual editorial review.
3. Slug is stable and becomes the route `/council/<slug>`. ISO UTC publication date can be future-dated; those items will not be returned before publication time. `featured` controls homepage selection (newest featured first). Every field must pass validation. Publication and unpublication require explicit CLI confirmation.
4. Run `npm run publish -- path-to-reviewed-council.json --confirm-public` from `public-api`. To revise the same slug, publish the reviewed replacement; revision increments and prior approved content and ballots are retained. To withdraw `npm run unpublish -- council-slug --confirm-public`. Public API filters withdrawn and scheduled records. No customer-facing write endpoint exists yet.
5. The next admin milestone will export curated publication content and provide a GUI to publish/unpublish. Manual CLI publication is deliberate for this first foundation.

## Deployment direction
Build from `customer/` with `npm run build:web` after configuring `EXPO_PUBLIC_API_URL=https://api... ` and `EXPO_PUBLIC_WEB_ORIGIN=https://...` (real production origins). Supply appropriate `CORS_ORIGINS`. Serve the generated SPA from static hosting/Nginx; fallback deep links to index.html (e.g. `try_files $uri $uri/ /index.html;`). Serve API as a separate systemd-managed service behind TLS and reverse proxy; use RDS or separate PostgreSQL DB. No AWS resources created by this work. Bundle IDs proposed `com.mynikatech.synexa`; confirm before app-store registration. Store builds, verified device compatibility, auth and engagement remain separate milestones.

## Checks
```powershell
cd customer
npm ci
npm run typecheck
npx expo install --check
npm run build:web
cd ../public-api
npm ci
npm run typecheck
npm test
```

Public API tests use PGlite, a PostgreSQL engine in WASM, for the same changeset SQL, schema isolation, publication visibility and HTTP tests without external infrastructure. The Gradle/Liquibase migration itself and a live Windows PostgreSQL connection and Expo Go physical devices still need acceptance testing. The test example is not live data. Do not turn on EXPO_PUBLIC_DEMO_MODE for production.
