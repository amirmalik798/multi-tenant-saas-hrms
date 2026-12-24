# HRMS Docker environment

This repository runs the complete HRMS stack in Docker: Next.js frontend, Next.js backend/API, and PostgreSQL 18. The Compose setup is intended for local Windows/macOS/Linux development and uses production-mode standalone Next.js containers.

## Architecture

- Frontend: `http://localhost:3001`
- Backend API (local diagnostics): `http://localhost:3000`
- PostgreSQL: container port `5432`, optionally exposed on host port `5433`
- Internal frontend-to-backend destination: `http://backend:3000`
- Database name from the supplied dump: `crm_db`

Only loopback host addresses are published. PostgreSQL is not exposed to the LAN.

## Requirements

- Docker Desktop with Docker Compose v2 (Windows users should use the WSL 2 backend).
- The supplied PostgreSQL custom-format dump.
- A terminal in the repository root.

## First-time setup (PowerShell)

1. Create the local environment file:

   ```powershell
   Copy-Item .env.docker.example .env.docker
   ```

2. Open `.env.docker` and replace every `REPLACE_...` value with a unique secret. Generate values using Node.js:

   ```powershell
   node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
   ```

   Generate separate values for `POSTGRES_PASSWORD`, `DB_PASSWORD`, all three session passwords, `RATE_LIMIT_HMAC_SECRET`, and `CRON_SECRET`. The three session passwords must be different. Do not commit `.env.docker`.

3. Place the supplied dump in the ignored backup directory with this exact path:

   ```text
   backups/crm_db.dump
   ```

   For example, create the directory and copy the downloaded attachment:

   ```powershell
   New-Item -ItemType Directory -Force backups
   Copy-Item "C:\path\to\postgresql(2).dump" "backups\crm_db.dump"
   ```

   The dump is custom format, so the restore process uses `pg_restore`. The database dump is deliberately excluded from Git.

4. Configure email before testing invitations, password resets, and expiry reminders. For Resend, set `EMAIL_MODE=resend`, `RESEND_API_KEY`, and a verified `MAIL_FROM_EMAIL`. For isolated Mailtrap tests, set `EMAIL_MODE=sandbox`, `MAILTRAP_API_TOKEN`, and `MAILTRAP_INBOX_ID`.

5. Build and start the stack:

   ```powershell
   docker compose --env-file .env.docker up --build -d
   ```

   Compose starts PostgreSQL first, waits for its health check, then runs the one-shot `db-restore` service. That service restores `backups/crm_db.dump` only when the core `public.organizations`, `public.employees`, and `public.users` tables are not all present and the target database has no existing public tables. It uses one transaction and refuses to overwrite an unrelated or partially initialized database. The backend waits until restoration and application-role setup complete successfully; the frontend waits until the backend health check passes.

6. Check status and logs:

   ```powershell
   docker compose --env-file .env.docker ps
   docker compose --env-file .env.docker logs -f db db-restore backend frontend
   ```

7. Open `http://localhost:3001`.

## Normal operations

Start/rebuild after source or Dockerfile changes:

```powershell
docker compose --env-file .env.docker up --build -d
```

Stop containers without deleting database data:

```powershell
docker compose --env-file .env.docker down
```

View service health:

```powershell
docker compose --env-file .env.docker ps
```

View recent backend logs:

```powershell
docker compose --env-file .env.docker logs --tail 200 backend
```

Open a PostgreSQL shell as the database administrator:

```powershell
docker compose --env-file .env.docker exec db psql -U hrms_owner -d crm_db
```

Create a fresh custom-format backup:

```powershell
docker compose --env-file .env.docker exec db pg_dump -U hrms_owner -d crm_db -Fc -f /tmp/crm_db.dump
New-Item -ItemType Directory -Force backups
docker compose cp db:/tmp/crm_db.dump ./backups/crm_db-latest.dump
```

## Database persistence and safety

- PostgreSQL data is stored in the named volume `hrms_postgres_data`, mounted at `/var/lib/postgresql` for the PostgreSQL 18 image.
- `docker compose down` preserves the database volume.
- **Do not run `docker compose down -v` unless you intentionally want to permanently delete the Docker database volume.**
- The supplied dump is used only for first initialization. Once the HRMS schema exists, normal starts skip restoration and preserve subsequent application data.
- The restore container creates a separate `hrms_app` login and grants it access to the restored application objects. The backend does not use the PostgreSQL administrator account.
- Existing SQL migrations are not automatically replayed against the restored database. The dump is expected to contain the current schema. Apply future migrations deliberately, after taking a backup, using the database administrator account.

### Apply the UK sponsorship document metadata update

After pulling a version that includes `20261224_add_uk_sponsorship_document_metadata.sql`, take a database backup first, then run this from the repository root in PowerShell:

```powershell
Get-Content -Raw .\backend\scripts\migrations\20261224_add_uk_sponsorship_document_metadata.sql |
  docker compose --env-file .env.docker exec -T db psql -v ON_ERROR_STOP=1 -U hrms_owner -d crm_db
```

The migration adds structured metadata storage to the existing sponsorship and employee-document records. It does not delete or rewrite uploaded files or document versions. It is safe to rerun.

### Remove retired UK sponsorship metadata fields

After pulling a version that includes `20261224_remove_unused_uk_sponsorship_metadata_fields.sql`, back up the database, then run this from the repository root in PowerShell:

```powershell
Get-Content -Raw .\\backend\\scripts\\migrations\\20261224_remove_unused_uk_sponsorship_metadata_fields.sql |
  docker compose --env-file .env.docker exec -T db psql -v ON_ERROR_STOP=1 -U hrms_owner -d crm_db
```

This migration removes the retired `referenceNumber`, `placeOfIssue`, and `notes` keys from UK sponsorship JSONB metadata in both sponsorship records and current/historical employee-document rows. It preserves all other metadata, uploaded files, document versions, and expiry dates. It is safe to rerun.

## Configuration and security

- Secrets are supplied at runtime through the untracked `.env.docker` file; they are not copied into either image.
- Both Next.js images use standalone output, multi-stage builds, and a non-root runtime user.
- The frontend rewrite is compiled with `BACKEND_ORIGIN=http://backend:3000`. Inside a container, `localhost` refers to that same container, not the backend service.
- Host ports are bound to `127.0.0.1`; change this only when intentionally configuring a reverse proxy and network access.
- `RATE_LIMIT_TRUSTED_IP_HEADER` is optional for this loopback-only local stack. When it is blank, unified login retains its per-email rate limit and skips only the extra IP-based bucket. For a public deployment, set it only to a header that a trusted reverse proxy overwrites with exactly one client IP; never trust a browser-controlled forwarding header.
- The frontend/backend session, origin-validation, tenant authorization, API contracts, and existing feature routes are unchanged.
- GitHub Actions schedules and external hosting resources are not modified by this local Docker setup.

## Troubleshooting

- If `db-restore` fails, inspect it with `docker compose --env-file .env.docker logs db-restore`. The backend intentionally remains stopped until restore succeeds.
- If the restore reports an existing schema, it skips the dump to protect current data.
- If PostgreSQL reports a port conflict, change `DB_FORWARD_PORT` in `.env.docker`. The backend and frontend ports can similarly be changed with `BACKEND_PORT` and `FRONTEND_PORT`.
- If the browser cannot reach the API, check the Compose service status and logs. The internal frontend-to-backend destination must remain `http://backend:3000`.
