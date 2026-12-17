# Contributing

## Branches

- `main` holds released work and is protected. `implement` collects finished features before a release.
- Work on a short-lived branch from `implement`, named `<type>/<issue>-<short-description>`:
  `feature/23-qr-attendance`, `fix/41-rtl-table-overflow`, `docs/17-contributing`.
- Types: `feature`, `fix`, `docs`, `test`, `refactor`, `chore`.

## Commits

- Write the subject in the imperative, at most 72 characters: "Add QR code rotation", not "added qr".
- Explain why in the body when it is not obvious.
- Link the issue in the body: `Refs #23` while work continues, `Closes #23` in the commit or pull
  request that finishes it.

## Pull requests

1. Open the pull request into `implement`, never straight into `main`.
2. Fill in the template: what changed, which issue, how you tested it, screenshots for screens
   (English and Arabic).
3. At least one review from another team member before merging. CI must be green.
4. Prefer "Squash and merge" so each feature lands as one commit.

## Before you push

```sh
pnpm typecheck
pnpm test          # needs the test database: sh scripts/test-db.sh
pnpm e2e           # when you changed a screen; needs a running, seeded stack
```

## Rules of the codebase

- **No secrets in git.** Settings go in `.env` (created by `node scripts/setup-env.mjs`); document new
  ones in `.env.example` and [docs/environment.md](docs/environment.md).
- **Every screen in both languages.** Add text to `frontend/src/i18n/ns/*.ts` in English and Arabic;
  the parity test fails if a key or placeholder is missing.
- **A service owns its data.** Never read another service's schema; call its API.
- **Check the role on the server.** Hiding a button is not access control.
- **No made-up data in the product.** Demo data lives only in `tools/seed`, and simulated sources are
  labelled in the interface.
- **Database changes are new migration files** (`services/<name>/migrations/NNN_description.sql`).
  Never edit a migration that has been merged.

## Issues

Use the templates: **Story** (a user-facing need, with acceptance criteria), **Bug** (steps, expected,
actual) or **Task** (technical work). Add the sprint milestone and move the card on the project board.
