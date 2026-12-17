# Environment variables

Every setting lives in one `.env` file at the repository root. Create it with:

```sh
node scripts/setup-env.mjs
```

The script copies `.env.example` and fills in fresh secrets: an Ed25519 signing key, the internal
service secret and both database passwords. **Never commit `.env`**; it is in `.gitignore`. Rotate every
secret before a real deployment.

Each service validates its settings when it starts and exits with a clear message if one is missing or
malformed, so a typo fails fast instead of at the first request.

## Shared by every service

| Variable | Required | Default | What it does |
|---|---|---|---|
| `NODE_ENV` | no | `development` | `production` in Docker. |
| `HOST` | no | `0.0.0.0` | Address each service listens on. |
| `PORT` | no | per service (4001–4013, 4100) | Set by `docker-compose.yml`; leave unset in development. |
| `DATABASE_URL_TEMPLATE` | yes* | | Connection string with `{schema}` in place of the service's schema, for example `postgres://{schema}_svc:PASSWORD@127.0.0.1:5432/modaragna`. Each service connects as its own role and can only reach its own tables. |
| `DATABASE_URL` | yes* | | A single connection string instead of the template, for running one service on its own. |
| `INTERNAL_SERVICE_SECRET` | yes | | At least 32 characters. Signs the short-lived tokens services use to call each other. |
| `PUBLIC_APP_URL` | no | `http://localhost:3000` | The address users open. Used in emails and attendance QR links. |
| `LOG_LEVEL` | no | `info` | `fatal`, `error`, `warn`, `info`, `debug`, `trace` or `silent`. |
| `SIMULATE_EXTERNALS` | no | `true` | Uses the built-in simulators for the SIS, the photo portal and the camera feeds. Simulated data is labelled in the interface. |
| `CAMPUS_TZ` | no | `Africa/Cairo` | Time zone for timetables, attendance windows and simulated occupancy. |
| `<NAME>_SERVICE_URL` | no | `http://127.0.0.1:<port>` | Where each service reaches the others: `USER_`, `CAMPUS_`, `OCCUPANCY_`, `TWIN_`, `PREDICTION_`, `ENERGY_`, `LECTURE_`, `MINUTES_`, `SEARCH_`, `NOTIFICATION_`, `REPORT_`, `TIMETABLE_`, `ATTENDANCE_`, `ALLOCATION_`, `ACCESS_` and `EXTERNALS_SERVICE_URL`. Docker Compose sets them to the container names. |

\* Set one of `DATABASE_URL_TEMPLATE` or `DATABASE_URL`.

## Database

| Variable | Required | What it does |
|---|---|---|
| `POSTGRES_PASSWORD` | Docker only | Password of the `postgres` superuser in the database container. |
| `SERVICE_DB_PASSWORD` | yes | Password shared by the per-service roles (`users_svc`, `campus_svc`, …). `infra/postgres/01-service-roles.sh` creates the roles and schemas with it. Must match the password inside `DATABASE_URL_TEMPLATE`. |
| `TEST_DATABASE_URL_TEMPLATE` | tests only | Same shape as `DATABASE_URL_TEMPLATE`, pointing at the `modaragna_test` database that `scripts/test-db.sh` creates. Integration tests truncate it freely. |

## Sign-in and sessions (user service)

| Variable | Required | Default | What it does |
|---|---|---|---|
| `JWT_PRIVATE_KEY` | yes | | Ed25519 private key, PKCS#8 PEM with newlines written as `\n`. Signs access tokens. Other services fetch the public key from the user service. |
| `ACCESS_TOKEN_MINUTES` | no | `10` | Lifetime of an access token (1–60). Refresh tokens rotate on every use; sessions end after 30 minutes without activity. |
| `COOKIE_SECURE` | no | `false` | Set to `true` behind HTTPS so session cookies are only sent over TLS. |
| `SIS_SYNC_MINUTES` | no | `15` | How often courses and enrolments are pulled from the SIS (or its simulator). |

## Email

| Variable | Default | What it does |
|---|---|---|
| `SMTP_HOST` | `127.0.0.1` | SMTP server. In the demo, Mailpit catches every email. |
| `SMTP_PORT` | `1025` | |
| `SMTP_SECURE` | `false` | `true` for implicit TLS (usually port 465). |
| `SMTP_USER`, `SMTP_PASSWORD` | empty | Leave empty for Mailpit. |
| `MAIL_FROM` | `Modaragna <no-reply@modaragna.local>` | Sender of password, welcome and alert emails. |

## Lectures and AI

All AI settings are optional. Without keys the platform uses its built-in generators and labels their
output as such. See [`ai/README.md`](../ai/README.md).

| Variable | Default | What it does |
|---|---|---|
| `RECORDINGS_DIR` | `./data/recordings` | Where uploaded recordings are stored. A named volume (`/data/recordings`) in Docker, shared read-only with the minutes service. |
| `ANTHROPIC_API_KEY` | empty | Turns on Claude for minutes, summaries, quizzes and question answering. |
| `ANTHROPIC_MODEL` | `claude-sonnet-5-5` | Model used when the key is set. |
| `OPENAI_API_KEY` | empty | Turns on hosted Whisper transcription (files up to 25 MB). |
| `ASR_URL` | empty | A self-hosted, OpenAI-compatible transcription endpoint (for example a Whisper server). Takes priority over the hosted API and has no size limit. |
| `ASR_MODEL` | `whisper-1` | Model name sent to the transcription endpoint. |

## Smart campus AI (room requests, insights and the assistant)

The room request, lab access and analytics features work fully without AI: priority scores,
room recommendations, access decisions and anomaly alerts are deterministic rules. With a key,
Claude adds advisory extras (reading the urgency of a request's reason, plain-language insight
summaries, and the campus assistant). An administrator always makes the decision.

| Variable | Default | What it does |
|---|---|---|
| `ANTHROPIC_API_KEY` | empty | Shared with the lecture features above. Turns on the advisory AI extras. |
| `ANTHROPIC_INSIGHTS_MODEL` | `claude-opus-5-5` | Model for urgency reading, insight summaries and the assistant. Requests opt into Anthropic's server-side fallback, so a declined request is retried on a fallback model. |
| `AI_DISABLED` | empty | Set to `true` to keep AI off even when a key is present. Everything falls back to the rule-based versions, which are labelled as such. |

## Forecasts

| Variable | Default | What it does |
|---|---|---|
| `FORECAST_HIGH_PERCENT` | `80` | Forecast occupancy, as a percentage of capacity, above which facility managers are alerted. |

## Web app

| Variable | Default | What it does |
|---|---|---|
| `DEMO_ACCOUNTS` | shown | Set to `false` to hide the demo accounts on the sign-in page. Always set it to `false` outside a demo. |
| `<NAME>_SERVICE_URL` | as above | Used in development, where the web app forwards `/api/<service>/…` itself. |

## Docker Compose only

These are read by `docker-compose.yml`, not by the services.

| Variable | Default | What it does |
|---|---|---|
| `ENV_FILE` | `.env` | Which env file the containers load. |
| `GATEWAY_PORT` | `8080` | Host port of the Caddy gateway (HTTP). |
| `GATEWAY_TLS_PORT` | `443` | Host port for HTTPS when `SITE_ADDRESS` is a domain. |
| `SITE_ADDRESS` | `:80` | Set to a domain name (for example `campus.example.edu`) and Caddy obtains and renews a TLS certificate automatically. |
| `PUBLIC_APP_URL_DOCKER` | `http://localhost:8080` | `PUBLIC_APP_URL` inside the containers. |
| `SMTP_HOST_DOCKER`, `SMTP_PORT_DOCKER` | `mail`, `1025` | SMTP server inside the containers (Mailpit by default). |
| `MAILPIT_PORT` | `8025` | Host port of the Mailpit inbox, bound to `127.0.0.1` only. |
