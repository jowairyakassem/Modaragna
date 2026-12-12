# AI in Modaragna

Where each model is used, what runs when no key is set, and how to switch the real one on. Everything
works without keys; output from built-in or simulated sources is labelled in the interface.

| Feature | Requirement | With keys | Without keys (default) | Code |
|---|---|---|---|---|
| Transcription | FR9 | Whisper: hosted (`OPENAI_API_KEY`, up to 25 MB) or self-hosted (`ASR_URL`) | Instructor's attached transcript, else a labelled sample transcript | `services/minutes-service/src/adapters.ts` |
| Minutes, summary, quiz | FR9 | Claude (`ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`, default `claude-sonnet-5-5`) | Built-in extractive generator: only sentences from the transcript | `services/minutes-service/src/adapters.ts`, `builtin.ts` |
| Lecture questions | FR10 | Claude writes the answer from the retrieved passages only, or says it is not covered | The most relevant sentences from the passages | `services/search-service/src/main.ts`, `retrieval.ts` |
| Occupancy forecast | FR6 | — | Weekly-pattern model with same-day correction, no external service | `services/prediction-service/src/model.ts` |
| People counting | FR4 | A real detector (to be added) | Simulated detections | `services/occupancy-service/src/counter.ts` |
| Face attendance | FR15 | A real face embedding model (to be added) | Simulated face signatures, cosine match with threshold and margin | `services/attendance-service/src/faces.ts` |

## Rules that hold for any model

- **Grounded answers.** Lecture answers come only from the student's own published lectures and always
  show the source. If nothing covers the question, the student is told so.
- **Instructor review.** Minutes and quizzes are drafts until the instructor publishes them.
- **Privacy.** Occupancy cameras keep only a number. Face matching runs only in rooms with an attendance
  camera, against enrolled students, and refuses ambiguous matches.
- **Time limits.** Question answering gives up on the model after 4.5 s and falls back, so answers stay
  under 5 seconds (NFR4). Transcription has a 14-minute limit, so minutes arrive within 15 (NFR3).

## Switching on

Add the keys to `.env` (see [docs/environment.md](../docs/environment.md)) and restart the minutes and
search services. Nothing else changes. Keys are read only on the server and never reach the browser.
