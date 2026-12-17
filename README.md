<div align="center">

<img src="docs/brand/modaragna-logo-tagline.png" alt="Modaragna, where campus meets intelligence" width="360">

# Modaragna · مدرجنا

**A bilingual smart-campus platform: digital twin, energy, lectures, attendance and administration in one web app.**

[![CI](https://github.com/youssefmoharm/Modaragna/actions/workflows/ci.yml/badge.svg)](https://github.com/youssefmoharm/Modaragna/actions/workflows/ci.yml)
![Node 22](https://img.shields.io/badge/node-22-3d6a9e)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3d6a9e)
![Next.js 16](https://img.shields.io/badge/Next.js-16-13294b)
![PostgreSQL 16](https://img.shields.io/badge/PostgreSQL-16-3d6a9e)
![WCAG 2.1 AA](https://img.shields.io/badge/WCAG-2.1%20AA-276b4d)
![English and Arabic](https://img.shields.io/badge/i18n-EN%20%7C%20AR%20(RTL)-13294b)

[Quick start](#quick-start-docker) · [Features](#what-it-does) · [Architecture](#architecture) · [Development](#development) · [Guides](#guides)

</div>

---

## What it does

Modaragna serves six roles (student, instructor, teaching assistant, administrator, facility manager and IT administrator), each
with its own home screen and menu, in English or Arabic with a full right-to-left layout.

- **Campus digital twin.** Live occupancy of shared areas such as libraries, corridors and cafeterias,
  counted by cameras every minute, with next-hour forecasts. Cameras count people only: no image, face or
  identity is ever stored.
- **Energy.** Daily consumption next to occupancy, with recommendations to reduce or prepare cooling and
  lighting that a facility manager accepts or rejects.
- **Lectures.** Instructors upload a recording and get minutes, a summary and a quiz to review before
  students see them. Students ask questions in English or Arabic and get answers from their own lectures,
  with the source.
- **Attendance.** Face recognition in rooms with an attendance camera, and a QR code that rotates every
  30 seconds everywhere else, with instructor corrections and a full audit trail.
- **Timetable, reports and administration.** Room and instructor clash checks, "what if" simulations,
  CSV and PDF reports, user and role management, and an append-only audit log.
- **Smart campus operations.** Dashboards filtered by building, department, room type, dates, instructor
  and lab. Room change and reservation requests ranked by a published, versioned priority formula with a
  fair tie-break, and approvals that the database makes impossible to double book. Lab access by building
  and department with temporary and permanent grants, an access log that keeps simulated attempts apart
  from verified physical events, and IT alerts with a notes trail.
- **AI that advises, people decide.** Room recommendations and priority scores are deterministic and
  explained. Utilisation forecasts are a linear trend on real history. The campus assistant answers only
  through tools that check the asker's permissions, and says when data is unavailable instead of guessing.
  Without an API key it answers from rules.

> **Demo status.** The student information system, the photo portal and the camera feeds are
> **simulated** and labelled as such in the interface. Lecture minutes use a built-in extractive generator
> until AI keys are added. See [docs/limitations.md](docs/limitations.md).

## Quick start (Docker)

You need Docker with Compose v2.

```sh
node scripts/setup-env.mjs        # creates .env with fresh secrets (never commit it)
docker compose up -d --build      # 14 services, the web app, Postgres, Mailpit and the Caddy gateway
docker compose run --rm seed      # loads the labelled demo data (once)
```

Open <http://localhost:8080>. Emails (password resets, alerts) are caught by Mailpit at
<http://localhost:8025>.

| Role | Email | Home screen |
|---|---|---|
| Student | `ahmed.ali@modaragna.edu` | Today |
| Instructor | `hana.mostafa@modaragna.edu` | Attendance sessions |
| Teaching assistant | `ta.yasmin@modaragna.edu` | Dashboard (allowed to request rooms and labs) |
| Teaching assistant | `ta.sherif@modaragna.edu` | Dashboard (no extra rights yet) |
| Administrator | `admin@modaragna.edu` | Campus dashboard |
| Facility manager | `facility@modaragna.edu` | Campus twin, Energy |
| IT administrator | `it@modaragna.edu` | Campus dashboard, alerts |

The demo password for every account is `Modaragna-2026`. The login page lists these accounts unless
`DEMO_ACCOUNTS=false`.

## Development

Requirements: Node 22, pnpm 10, Docker (for Postgres and Mailpit).

```sh
pnpm install
node scripts/setup-env.mjs
docker compose up -d db mail            # or any Postgres 16 with infra/postgres/01-service-roles.sh applied
pnpm seed
pnpm dev                                # every service with hot reload, web app at http://localhost:3000
```

In development the web app forwards `/api/<service>/…` to each service itself; in Docker the Caddy
gateway does it.

### Tests

```sh
pnpm typecheck
sh scripts/test-db.sh                   # once: creates the integration-test database (uses PG* variables)
pnpm test                               # unit and integration tests
pnpm e2e                                # browser tests against a running, seeded stack (BASE_URL)
```

The integration tests run the real services against a real Postgres database. The end-to-end suite signs
in as every role, checks a student in with a rotating code, creates and deactivates an account, and runs
a WCAG 2.1 AA scan of every screen in English and Arabic.

## Architecture

```
browser ──► Caddy gateway ──► web (Next.js, server-rendered, EN/AR)
                 │
                 └─ /api/<service>/… ──► 13 services + simulators (Fastify, TypeScript)
                                              │
                                              └─► PostgreSQL: one schema and one role per service
```

- **Services** (`services/`): user, campus, occupancy, twin, prediction, energy, lecture, minutes,
  search, notification, report, timetable, attendance, plus `externals-sim` which stands in for the
  SIS, the photo portal and the cameras. Each owns its own schema and can only read its own tables;
  they talk to each other over HTTP with short-lived signed service tokens.
- **Sign-in** issues an Ed25519-signed access token (10 minutes) and a rotating refresh token, both in
  `httpOnly` cookies. Sessions end after 30 minutes without activity; accounts lock for 15 minutes after
  5 failed attempts.
- **Shared code** (`packages/`): `contracts` (roles, permissions, request schemas, notification text)
  and `service-kit` (server setup, auth, migrations, jobs, email).
- **Web app** (`frontend/`): Next.js App Router, server components, CSS modules, right-to-left layout
  in Arabic, no client-side data fetching for first paint.

Diagrams are in [`diagrams/`](diagrams/), requirements and Scrum documents in [`docs/`](docs/).

## Tech stack

| Layer | Technology |
|---|---|
| Web app | Next.js 16 (App Router, server components), React 19, CSS modules, custom EN/AR i18n with RTL |
| Services | Node 22, TypeScript, Fastify 5, zod validation, postgres.js |
| Data | PostgreSQL 16, one schema and one role per service, forward-only migrations |
| Security | Argon2id passwords, Ed25519-signed tokens (jose), httpOnly cookies, rate limiting, append-only audit log |
| Delivery | Docker, Docker Compose, Caddy (automatic HTTPS), GitHub Actions |
| Testing | Vitest (unit and integration against real Postgres), Playwright with axe-core (end-to-end and accessibility) |
| AI (optional) | Claude for minutes, quizzes and answers; Whisper for transcription; built-in fallbacks when no key is set |

## Quality

- **97 unit and integration tests** across 16 packages, run against a real database.
- **20 browser tests**: sign-in for every role, QR attendance, account management, a phone layout, and a
  WCAG 2.1 AA scan of every role's screens in English and Arabic.
- Requirement-by-requirement coverage, and how each was verified, is in
  [docs/features.md](docs/features.md). What is not done yet is in [docs/limitations.md](docs/limitations.md).

## Repository layout

| Folder | Contents |
|---|---|
| `services/` | One folder per service, each with `src/`, `migrations/` and `test/` |
| `frontend/` | The web app |
| `packages/` | Shared contracts and service toolkit |
| `infra/` | Postgres roles script, Caddy gateway, service Dockerfile |
| `tools/seed/` | Demo data |
| `tests/e2e/` | Playwright end-to-end and accessibility tests |
| `docs/` | Requirements (Section 2), Scrum (Section 3), brand, and the guides below |
| `diagrams/` | Architecture (draw.io), use case, class (PlantUML) and object diagrams |
| `ai/` | Where each AI model is used and how to switch it on |
| `wireframes/` | Screen wireframes |

## Guides

- [Environment variables](docs/environment.md)
- [Deployment](docs/deployment.md)
- [Features and requirement coverage](docs/features.md)
- [Known limitations](docs/limitations.md)
- [Contributing](CONTRIBUTING.md)

## Contributing

Work happens on feature branches merged into `implement` through reviewed pull requests; `main` holds
releases. Branch names, commit messages and issue linking are in [CONTRIBUTING.md](CONTRIBUTING.md).

## Team

Built by the Modaragna project team. See the repository's [contributors](https://github.com/youssefmoharm/Modaragna/graphs/contributors).

## Licence

No licence has been chosen yet. Until one is added, all rights are reserved by the authors.
