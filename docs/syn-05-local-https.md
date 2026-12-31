# SYN-05.7 — Local HTTPS customer stack

Follow the Memgine pattern: Windows Nginx terminates TLS using mkcert, and
proxies to the two distinct local services. Neither Node nor Metro owns the
TLS certificate. The customer app remains Expo (web, Android, iOS), and the
existing public API continues to use PostgreSQL/Liquibase.

| Service | Browser endpoint | Internal listener |
| --- | --- | --- |
| Customer web | https://synexa.local | 127.0.0.1:8083 (Expo) |
| Public API | https://api.synexa.local | 127.0.0.1:4100 |
| Database | Not public | 127.0.0.1:5432 |

The local database is synexa_dev, schema synexadev, runtime login synexa_app_dev.
The local launcher checks that the database URL actually points to the local
host; the AWS DEV database may have the same name. No schema changes are
required. The admin council/video studio (frontend/) is unchanged.

## One-time Windows setup

With the local DB bootstrap and Liquibase migrations already complete:

1. Ensure Node 20.19+ (or the supported installed newer release), mkcert and
   a recent Windows Nginx are installed. Reuse the Memgine Nginx *binary*,
   not its configuration. If necessary set SYNEXA_NGINX_HOME to the full
   directory containing nginx.exe. MEMGINE_NGINX_HOME and PATH are also
   recognized. Do not copy the mkcert CA private key to another machine.
2. From the repository root in an **administrator PowerShell**:
   ```powershell
   powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\server\scripts\env\local\https\setup.ps1
   ```
   This adds only missing Synexa hosts entries, installs the local mkcert CA,
   generates a certificate for both hostnames and copies missing environment
   templates. Existing local configs are not overwritten.
3. Open server/scripts/env/local/https/synexa.env and replace REPLACE_ME with
   the password for synexa_app_dev. URL-encode any reserved characters.
   Do not use the migration user, postgres or AWS credentials. Frontend
   environment contains only public configuration, never database credentials.
   Local launcher endpoints are deliberately fixed to the table above.
4. In a regular PowerShell, from the repository root:
   ```powershell
   cd public-api
   npm ci
   npm run typecheck
   npm test
   cd ..\customer
   npm ci
   npm run typecheck
   cd ..
   ```

## Start and verify

Ports 80 and 443 are required for the separate Synexa Nginx instance. If
Memgine Nginx already occupies those ports, stop it with Memgine's own script
before starting Synexa. No existing processes are killed by this setup.
Running both websites simultaneously would require a shared reverse proxy
configuration; that is not introduced here. Expo uses 8083 to avoid Memgine's
8081. The API uses its existing 4100 instead of Memgine's 8082.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\server\scripts\env\local\https\start-all.ps1
```

Wait for the public API and Metro readiness in the two newly opened PowerShell
windows. Metro may automatically open its internal HTTP URL. Use
https://synexa.local instead.

```powershell
Invoke-RestMethod https://api.synexa.local/health
Invoke-RestMethod https://api.synexa.local/api/v1/councils
curl.exe -I http://synexa.local/
curl.exe -i -H "Origin: https://synexa.local" https://api.synexa.local/api/v1/councils
```

Expect health status ok, a catalog response (empty until a council is
published), an HTTP redirect to HTTPS and the exact allowed CORS origin.
Open https://synexa.local in the browser. Do not bypass TLS verification.
If the browser flags the mkcert CA, resolve trust before proceeding.
The catalog demo flag is off.

To start separately, execute start-nginx.ps1, start-backend.ps1 and
start-frontend.ps1 in separate PowerShell processes using the same
-NoProfile -ExecutionPolicy Bypass -File syntax as above. To stop, press
Ctrl+C in each service terminal, close those terminals, and run:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\server\scripts\env\local\https\stop-nginx.ps1
```

reload-nginx.ps1 verifies the configuration and reloads only the Synexa
instance. Certificates, private keys, environment files, logs and PID files
are ignored by Git.

## Mobile and AWS

Responsive web testing works on the laptop now. These hostnames resolve only
on the laptop and listeners are intentionally loopback-only. Expo Go on a
physical phone cannot use these local endpoints as-is. Use a reachable,
trusted HTTPS DEV deployment for the phone API; do not turn off verification.
Local phone access would require explicit LAN binding, device DNS and trust
configuration and is a separate task.

Proposed DEV: synexa-dev.mynikatech.in / api-synexa-dev.mynikatech.in.
Proposed PROD: synexa.mynikatech.in / api-synexa.mynikatech.in.
Use Memgine's AWS infrastructure approach later with separate database,
secrets, DNS, publicly trusted certificates and environment-specific
deployment configuration. No cloud infrastructure is created here.
