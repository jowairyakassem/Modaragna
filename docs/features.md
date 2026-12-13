# Features and requirement coverage

Each functional requirement from Section 2 (`docs/requirements/`) with where it lives and how it was
checked. "Automated" means a test in this repository runs it on every CI build; "checked by hand" means
it was exercised in the running app (English and Arabic screenshots) but has no automated test yet.

**Test totals at the time of writing:** 97 unit and integration tests across 16 packages, and 20
browser tests (functional, WCAG 2.1 AA scans of every role's screens in both languages, and a phone-size
check), all passing.

| Requirement | What a user can do | Service · screen | How it was checked |
|---|---|---|---|
| **FR1 Authentication** | Sign in, sign out, reset a forgotten password by email, lock after 5 failed attempts for 15 minutes, sign out after 30 idle minutes | user · `/login`, `/reset-password` | Automated: user-service integration tests (lockout, unlock, one-time reset link, same answer for unknown email); e2e sign-in for every role, sign-out, refused admin pages for a student |
| **FR2 Users** | IT creates, edits, deactivates, reactivates and unlocks accounts; new people get a welcome email to set their own password; role changes end the person's sessions; SIS courses and enrolments sync on a schedule; instructors are assigned to courses | user · `/users`, `/users/[id]`, `/courses` | Automated: integration tests (IT-only, duplicates, role change, no self-lockout); e2e creates an account, reads the email in Mailpit, deactivates it |
| **FR3 Campus structure** | IT manages buildings, spaces and cameras; spaces with history need a second confirmation to delete | campus · `/campus`, `/campus/cameras` | Automated: campus-service integration tests (8) and e2e camera placement rule |
| **FR4 Occupancy** | Cameras count people in shared areas every minute; only the number is stored; classrooms and labs are never counted; offline cameras alert facility managers | occupancy, externals-sim | Automated: counter tests, campus rule tests, e2e. Feeds are simulated |
| **FR5 Digital twin** | Live map of buildings and areas with status colours, history charts, refresh every minute | twin · `/twin`, `/twin/[id]` | Checked by hand (EN/AR); area status rules automated in contracts tests; accessibility scan automated |
| **FR6 Prediction** | Next-hour forecast per area and building, accuracy tracked against what happened, alert above `FORECAST_HIGH_PERCENT` | prediction | Automated: model tests (6). Forecast quality on real data is unknown |
| **FR7 Energy** | Upload meter readings (CSV), see consumption next to occupancy, accept or reject reduce/prepare recommendations, change thresholds | energy · `/energy` | Automated: rule and upload validation tests (7); screens checked by hand |
| **FR8 Lecture recordings** | Instructors upload MP3, MP4, WAV or M4A (up to 2 GB); files are checked by content, not name | lecture · `/lectures`, `/lectures/recordings/[id]` | Automated: file signature tests (3); upload checked by hand in development, not yet in Docker |
| **FR9 Minutes** | Minutes, summary and quiz from each recording; instructor reviews and edits before publishing | minutes · `/lectures/minutes/[id]` | Automated: built-in generator tests. Claude and Whisper paths need API keys and are untested here |
| **FR10 Lecture search** | Students ask in English or Arabic and get an answer from their own published lectures, with the source, or a clear "not covered" | search · `/ask` | Automated: retrieval tests including Arabic normalisation (6) |
| **FR11 Audit** | Every sign-in, change and refused access is recorded; the log is append-only and kept for 12 months; IT filters it | user · `/audit` | Automated: append-only and filter integration tests; e2e checks a refused access appears |
| **FR12 Notifications** | In-app inbox and email for camera, minutes, energy, forecast and timetable events; per-person alert settings | notification · `/notifications`, `/settings` | Automated: text tests in both languages; inbox checked by hand |
| **FR13 Reports** | Occupancy, energy, prediction accuracy and attendance reports with CSV and PDF export, limited by role | report · `/reports`, `/reports/[id]` | Automated: CSV safety and PDF rendering tests, role limits in contracts tests; exports downloaded by hand |
| **FR14 Timetable** | Sessions with room and instructor clash checks, "what if" moves, change notifications | timetable · `/timetable` | Automated: time arithmetic tests (2); clash rules checked by hand |
| **FR15 Attendance** | Face recognition in rooms with an attendance camera; elsewhere a QR code that rotates every 30 seconds, scanned or typed; instructor corrections with a reason | attendance · `/attendance`, `/attendance/scan`, `/teaching` | Automated: code rotation and face matching tests (7); e2e instructor opens a session and a student checks in, and a wrong code is refused |

## Cross-cutting requirements

| Area | What was done | How it was checked |
|---|---|---|
| Arabic and English | Every screen, email and notification in both; right-to-left layout in Arabic; the choice is saved per person | Automated: key and placeholder parity test; e2e language switch |
| Accessibility | WCAG 2.1 AA colour contrast, keyboard-reachable tables, labelled forms, focus states | Automated: axe scans of every role's screens in both languages |
| Dark mode | Light, dark or follow the device, from the menu or Settings; remembered per browser in a cookie so pages render in the right theme with no flash | Automated: axe scans of every role's screens in dark mode; e2e theme switch |
| Motion | Screens fade in; grey placeholders while data loads; campus map numbers and colours glide on updates; charts draw in once; a drawn tick on check-in; a countdown ring on the QR code. All of it turns off when the device asks for reduced motion | Checked by hand in the browser; reduced-motion rule in `globals.css` |
| Search (Ctrl+K / ⌘K) | Jump to any page in the role's menu, and to rooms and courses the role has a page for; IT administrators can also find people by name, email or student number | Automated: e2e search finds a page and a person |
| Pop-up alerts | New alerts pop up in the corner within about 15 seconds, while the tab is open (this is polling, not push); the unread count follows | Automated: e2e a timetable change pops up for the student without a reload |
| Responsive | 360 px phones to wide screens; the navigation folds into a menu | Automated: phone-size e2e test (no sideways scrolling) |
| Roles | Five roles; each sees only its own menu and pages; every service checks the role again | Automated: contracts role tests, integration tests, e2e |
| Security | Argon2id passwords, Ed25519-signed short-lived tokens in httpOnly cookies, rotating refresh tokens, per-service database roles, rate-limited sign-in, CSV formula neutralisation, file type checks, internal routes blocked at the gateway, security headers | Integration tests and a manual review; `pnpm audit --prod` clean at the time of writing |
| Deployment | One Docker image per service, Caddy gateway with automatic HTTPS, CI that builds and tests the whole stack | Full stack built and run locally under Compose; CI workflow not yet run on GitHub |
