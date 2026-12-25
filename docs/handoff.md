# Handoff board

Shared by Claude Code, Codex (ChatGPT) and the owner. Rules: `AGENTS.md`.
History: `docs/build-log.md`. Keep this file short, and remove tasks once
they are merged and logged.

## Where things stand (checked 2026-12-25, `main` at `550950b`)

- Lint, typecheck and all 1,446 tests pass with T1 and T3 combined.
- **Working:** question generation, reviewer workspace, reviewer accounts and
  pay, offline Practice, progress sync, course selection.
- **Built, locked for lack of content:** the full Mock exam (T3). The 20-question
  demo stays available and is labelled as one.
- **Not built:** baseline diagnostic, post-mock review, weak-topic analytics,
  secure sign-in, payments and vouchers.
- **Content is the main constraint.** The seed has 8 objectives per subject
  (40 in all), a small part of the syllabus. The last recorded sync had 95
  approved questions. The plan's MVP target is 6,900 for these five subjects.

## Locks

| Lock                                         | Held by    |
| -------------------------------------------- | ---------- |
| New database migration (next number: `0024`) | free       |
| `packages/shared/src/index.ts`               | Claude, T3 |

## Tasks, in order

Status: `todo`, `doing`, `review`, `blocked`. The owners are proposals until
the repo owner confirms them.

| ID  | Task                                     | Owner  | Reviewer | Depends on                   | Status  |
| --- | ---------------------------------------- | ------ | -------- | ---------------------------- | ------- |
| T2  | Full syllabus as data                    | Codex  | Claude   | official syllabus from owner | blocked |
| T3  | Real Mock exam from downloaded questions | Claude | Codex    | none                         | review  |
| T4  | Post-mock review screen                  | Codex  | Claude   | T3                           | todo    |
| T5  | Weak-topic analytics                     | Claude | Codex    | T3                           | todo    |
| T6  | Secure candidate sign-in and restore     | Claude | Codex    | owner picks a method         | blocked |
| T7  | Payments and vouchers                    | Claude | Codex    | T6, owner picks a provider   | blocked |

### T2: Full syllabus as data

Replace the 8-objective samples with the complete Subject > Topic > Subtopic >
Objective tree, starting with Use of English and Biology. Take it from the
official document the owner supplies, never from a model's memory. Mark
objectives that need human authorship (plan 7.3). Loading must be repeatable
and must not break existing items' objective links.

### T3: Real Mock exam from downloaded questions

Replace `demo-fixture.ts` with a paper built from the candidate's downloaded
subject packs and the active `exam_configs` blueprint (plan sections 3 and 6.1).
Selection logic goes in `packages/shared`, tests first. If a subject has too
few questions, say so clearly and do not start a short paper as if it were
full. The force-close and resume test must stay green.

### T4: Post-mock review screen

For each question: chosen answer, correct answer, explanation, time spent and
topic (plan 6.1). Works offline.

### T5: Weak-topic analytics

Accuracy by topic, pace, and the ten weakest topics (plan 6.1). Calculations
in `packages/shared`. Show "not enough data" instead of a misleading figure.

### T6: Secure candidate sign-in and restore

Today anyone who knows a candidate's phone number can get into that account.
This must be fixed before a public launch.

### T7: Payments and vouchers

The tables exist (migration `0011`) but no code uses them. Verify payments on
the server and make webhooks idempotent.

## Waiting on the owner

- Supply the official JAMB syllabus documents (T2).
- Restore the paused Supabase project, or export its data.
- Review the pending questions. Agents must not approve them.
- Choose a sign-in method (T6) and a payment provider (T7).

## Handoff notes (newest first)

Template: `date, agent, task: changed / tested / unfinished / needs`

- 2026-12-25, Claude, T3: real Mock exam built on `claude/T3-real-mock`.
  Tested: full suite, Android bundle, live route. Unfinished: a check on a real
  phone.
  For T4: `loadPaperForSession`
  returns each question with its explanation, and works offline.
- 2026-12-25, Codex, T1: added the illustration ticket rewrite and prefix test,
  and changed the demo label to MOCK CBT RESULT. Lint, typecheck, 1,403 tests
  and Android export passed. Reviewed by Claude and merged (PR #38).
- 2026-12-25, Claude, setup: added this board and `AGENTS.md`. No app code
  changed.
