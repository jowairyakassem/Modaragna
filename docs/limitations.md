# Known limitations

What this build does not do yet, so nobody is surprised. It is a demo, intended to move to a real
deployment later.

## Simulated systems

- **SIS, photo portal and cameras are simulated** (`services/externals-sim`). The interface labels
  simulated data. Real adapters need the university's API access and camera hardware; switch
  `SIMULATE_EXTERNALS` off only once they exist.
- **Face recognition** compares simulated face signatures. A real model (and the consent and data
  protection review that goes with it) is needed before using it with real students.
- **People counting** uses simulated detections. A real detector must keep the same rule: only the count
  leaves the camera service.

## AI

- Without `ANTHROPIC_API_KEY`, minutes, summaries and quizzes come from a built-in extractive generator,
  and lecture questions are answered with the most relevant sentences rather than written answers. Both
  are labelled in the interface.
- Without `OPENAI_API_KEY` or `ASR_URL` there is no real transcription. An instructor can attach their
  own transcript to an upload; otherwise the minutes service uses a sample transcript and marks the
  result as simulated.
- The hosted Whisper API accepts files up to 25 MB. Longer recordings need a self-hosted endpoint in
  `ASR_URL`.
- The Claude and Whisper code paths have not been run against the real APIs in this environment, because
  no keys were provided.

## Smart campus
- Lab door events come from the "Try the door" simulator and are labelled simulated. No physical reader
  is connected, so no event is marked verified, and a refused attempt never opens anything.
- The demand forecast is a straight-line trend over the last 12 weeks of requests. It knows nothing about
  holidays or exams, and marks itself low confidence when fewer than four of those weeks had requests.
- The timetable service's internal move endpoints are covered through the allocation tests only.
- Demo departments, room equipment, lab rules and the two teaching assistants are invented demo data.

## Product

- Light theme only.
- CSV and PDF exports are written in English, even when the screen is in Arabic.
- Timezone is one per campus (`CAMPUS_TZ`).

## Testing gaps

- The upload → transcription → minutes flow was checked in development but not yet inside Docker.
- The twin service has no automated tests of its own; its status rules are tested in the shared contracts.
- Timetable clash checks, energy screens and report exports were checked by hand only.
- Coverage thresholds (70%) are configured per service but not yet enforced in CI.
- The backup and restore procedure in [deployment.md](deployment.md) has not been rehearsed.
- The CI workflow has not run on GitHub yet.

## Repository setup (needs a repository owner)

These items from the "Set up the GitHub repository" issue cannot be done from code:

- Add the six team members as collaborators.
- Protect `main` (and `implement`): pull requests with one review, CI required.
- Create labels, the project board (To Do, In Progress, Done) and the Sprint 1–14 milestones.
- Choose a licence. No `LICENSE` file is included because that is the team's decision.
