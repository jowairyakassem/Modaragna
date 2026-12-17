# Deployment

Modaragna ships as a Docker Compose stack: 13 services and the simulators, the web app, PostgreSQL 16,
Mailpit and a Caddy gateway. The same images run a demo on a laptop and a single-server deployment.

> **Status.** This is a demo build. The SIS, the photo portal and the camera feeds are simulated. Read
> [limitations.md](limitations.md) before putting real users on it.

## 1. Run the demo

```sh
node scripts/setup-env.mjs
docker compose up -d --build --wait
docker compose run --rm seed
```

Open <http://localhost:8080>; emails land in Mailpit at <http://localhost:8025>. `seed --reset` wipes the
demo data and loads it again.

The gateway is the only container that publishes a port to the network. Postgres and the services stay
on the internal Compose network; Mailpit is bound to `127.0.0.1`. The gateway also refuses every
`/api/<service>/internal/…` route, which is reserved for service-to-service calls.

## 2. Move to a real server

On a Linux host with Docker and a DNS name pointing at it:

1. **Secrets.** Run `node scripts/setup-env.mjs` on the server so the keys are generated there. Never
   copy a development `.env` to production, and keep `.env` readable only by the deploying user
   (`chmod 600 .env`).
2. **HTTPS.** In `.env` set:
   ```sh
   SITE_ADDRESS=campus.example.edu      # Caddy obtains and renews the certificate itself
   GATEWAY_PORT=80
   GATEWAY_TLS_PORT=443
   PUBLIC_APP_URL_DOCKER=https://campus.example.edu
   COOKIE_SECURE=true
   ```
   Caddy redirects HTTP to HTTPS and sends HSTS.
3. **Hide the demo.** Set `DEMO_ACCOUNTS=false` and do not load the demo data. Create the first IT
   administrator (below); they create everyone else from the Users screen, and each person gets a
   welcome email with a link to set their own password.
4. **Email.** Point `SMTP_HOST_DOCKER`, `SMTP_PORT_DOCKER`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`
   and `MAIL_FROM` at the university's mail relay, and remove the `mail` service or leave it unused.
5. **Real integrations.** Set `SIMULATE_EXTERNALS=false` only once real SIS, portal and camera adapters
   exist (see limitations). AI keys are optional: [ai/README.md](../ai/README.md).
6. Start it: `docker compose up -d --build --wait`.

### First administrator

With the demo off there is no account to sign in with. Create one IT administrator, with no password:

```sh
docker compose run --rm seed --first-admin it.office@university.edu "Full Name"
```

That person opens the site, chooses **Forgot password** and sets a password from the emailed link, so
no password is ever typed into a terminal. They then create everyone else from the Users screen.

## 3. Backups and restore

Requirement NFR: restore within 4 hours, lose at most 24 hours of data. Two things hold state:

| What | Where |
|---|---|
| All service data, the audit log included | Postgres volume `pgdata` |
| Lecture recordings | volume `recordings` |

A nightly job that meets the 24-hour target:

```sh
# Database: a consistent logical dump of every schema
docker compose exec -T db pg_dump -U postgres -Fc modaragna > backup/modaragna-$(date +%F).dump
# Recordings
docker run --rm -v modaragna_recordings:/data:ro -v "$PWD/backup":/backup alpine \
  tar czf /backup/recordings-$(date +%F).tgz -C /data .
```

Copy both files off the server and keep at least 14 days. To restore onto a fresh stack:

```sh
docker compose up -d db --wait
docker compose exec -T db pg_restore -U postgres -d modaragna --clean --if-exists < backup/modaragna-YYYY-MM-DD.dump
docker run --rm -v modaragna_recordings:/data -v "$PWD/backup":/backup alpine \
  tar xzf /backup/recordings-YYYY-MM-DD.tgz -C /data
docker compose up -d --wait
```

These commands are the intended procedure; they have not yet been rehearsed end to end on this build.
Rehearse a restore before relying on it.

## 4. Updating

```sh
git pull
docker compose up -d --build --wait
```

Each service applies its own pending database migrations when it starts, inside its own schema.
Migrations only move forward; take a backup before every update.

## 5. Operating it

- `docker compose ps` shows the health of every container; each service has a `/health` check.
- `docker compose logs -f <service>` follows one service's structured JSON logs.
- The Cameras screen shows camera health; offline cameras alert facility managers after a few minutes.
- The Audit log screen records every sign-in, administrative change and refused access. Audit rows cannot
  be edited and cannot be deleted for 12 months.

## 6. Continuous integration

`.github/workflows/ci.yml` runs on every push and pull request:

- **check**: type checks, unit tests and integration tests against a Postgres service container.
- **e2e**: builds the Docker images, starts the full stack, seeds it, and runs the Playwright suite
  (functional, accessibility and phone-size tests) through the gateway.
