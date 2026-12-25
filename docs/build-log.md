# Build log

Chronological record of what's been built, what's open, and what's next.
Newest entry at the bottom.

## Session order

Two source documents supply session prompts, and this repo interleaves
them rather than finishing one before starting the other:

- **the playbook** — `docs/claude-code-prompt-playbook.md`. The
  candidate-facing app track. Numbers its own sessions `Session 1`
  through `Session 5`, then an unordered "Later sessions" list.
- **the reviewer workspace prompts** — `docs/reviewer-workspace-prompts.md`.
  The review-pipeline track. States plainly that it is a "Phase 1
  blocker" to be built "before bulk generation" — which is why this repo
  left the playbook after its Session 3 and has not returned to it since.
  Letters its own sessions `Session A` through `Session F`.

Neither document's own numbering is the canonical sequence for this
repo — **the table below is**. A session prompt's heading in its source
document (`Session 3`, `Session B`, …) is not the same number as this
project's session (`03`, `05`, …); read the table, not the heading, when
you need "what comes next."

| Canonical | Source document            | Heading in that document                                                                                                                                        | Status                  |
| --------- | -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| 01        | playbook                   | Session 1 — Scaffold                                                                                                                                            | done, PR #2             |
| 02        | playbook                   | Session 2 — Data model                                                                                                                                          | done, PR #3             |
| 03        | playbook                   | Session 3 — Scoring engine (pure logic, no I/O)                                                                                                                 | done, PR #4             |
| 04        | reviewer workspace prompts | Session A — Item state machine and review domain model                                                                                                          | done, PR #5             |
| 05        | reviewer workspace prompts | Session B — Queue assignment service                                                                                                                            | done, PR #6             |
| 06        | reviewer workspace prompts | Session C — Review submission and the answer-before-key flow                                                                                                    | done, PR #7             |
| 07        | reviewer workspace prompts | Session D — The reviewer workspace UI                                                                                                                           | done, PR against `main` |
| 08        | reviewer workspace prompts | Session E — Offline layer for the workspace                                                                                                                     | done, PR against `main` |
| 09        | reviewer workspace prompts | Session F — Gold items, audit, and payment accrual                                                                                                              | done, PR against `main` |
| 10        | playbook                   | "Using Claude to generate the question bank" (the item generation pipeline, `tools/item-gen/`)                                                                  | done, PR against `main` |
| 11        | reviewer workspace prompts | "Then: the contributor brief board"                                                                                                                             | not started             |
| 12        | playbook                   | Session 4 — Mock CBT engine                                                                                                                                     | not started             |
| 13        | playbook                   | Session 5 — Offline sync                                                                                                                                        | not started             |
| 14+       | playbook                   | "Later sessions" (diagnostics rollup, adaptive engine, payments and entitlements, admin review tooling, institution portal) — no individual prompts written yet | not started             |

This resolves two forward references already sitting in the session 05
entry below, written before this table existed: "session 09" (the content
lead dashboard reading `goldStockoutsSince`) is workspace-prompts
Session F, and "session 10" (the generation pipeline calling
`shouldSampleForReview`) is the playbook's item generation pipeline —
both guessed correctly, and both now fixed by this table rather than by
memory.

**Why the playbook's own Session 4 and Session 5 are not this repo's
sessions 04 and 05.** The playbook numbers its own track independently
of the reviewer-workspace track; the two schemes only happen to overlap
in digits. This repo's actual session 04 is workspace-prompts Session A
(item state machine), and session 05 is workspace-prompts Session B
(queue assignment) — neither is the playbook's Mock CBT engine or
Offline sync, which land at canonical 12 and 13 instead, well after the
reviewer workflow finishes. The playbook's own headings for its Session 4
and Session 5 now carry a note pointing back here, so reading that file
in isolation doesn't suggest otherwise.

The playbook's own closing "review tool" prompt (the short, unlabeled one
right after the item-generation prompt) is **superseded**, not queued —
workspace-prompts' Session A through F is the same feature, specified in
far more depth, and is already done through session 06. It is not this
project's canonical session 10 or anywhere else in the table; it's dead
prompt text kept for the playbook's own narrative continuity, annotated
in place.

## BLOCKING

Items here gate other work. They are not "open notes" to be carried
forward — nothing that depends on them may ship until they are resolved.
Nothing is currently open.

### B1 — No authentication on the reviewer endpoints (opened session 05, RESOLVED session 06b)

`GET /review/next` and `GET /review/next-batch` take `reviewerId` as a
**query parameter**. Any caller can therefore request any reviewer's queue
and claim items as them, which also means they can write
`review_decisions` and `item_state_transitions` rows attributed to somebody
else — into append-only tables, where a false attribution cannot be
corrected, only annotated.

**The rule: `reviewerId` comes from an authenticated session, never from
the request. No reviewer-facing endpoint ships without it.**

**Blocks Session D.** A client built against the current signature would
encode "the caller names the reviewer" in its request layer, its offline
cache keys and its sync payloads. That is expensive to unpick afterwards,
and it is exactly the kind of shape that survives a rewrite. Resolve this
before Session D builds anything against these routes.

Resolving it means: the reviewer identity is derived server-side from the
session, `reviewerId` disappears from the query string, and a test asserts
that a request naming a different reviewer than the authenticated one is
rejected rather than honoured.

**Resolved in session 06b** (`session/06b-reviewer-auth`). `reviewerId`
comes from a verified session bearer token — `resolveReviewerId` in
`apps/api/src/reviewer-identity.ts` — on every reviewer route, including
the new escalation-resolution route. There is no `reviewerId` in any
request state a caller controls, so "a request naming a different
reviewer" isn't a case that gets rejected, it's a case that cannot arise —
stronger than the original resolution criterion asked for. `POST
/review/login` issues the token. Session D is unblocked.

## Session 01 — scaffold (2026-08-06, `session/01-scaffold`, PR #2, merged)

**Built:**

- pnpm workspace scaffold: `apps/admin` (Next.js), `apps/api` (Express),
  `apps/mobile` (Expo, with a react-native stub so its tests can run under
  vitest), `packages/shared`, root eslint/prettier/tsconfig, CI workflow
- `tools/` added as a workspace member, with a README noting
  `docx-to-md.py` as a one-off import tool
- CLAUDE.md rule: no business logic in `apps/mobile`
- Node engine requirement bumped to `>=22`; CI action majors bumped to match

**Open at close:** none blocking — scaffold merged clean.

**Next:** implement the database schema (session 02).

## Session 02 — schema (2026-08-06, `session/02-schema`, PR #3, merged)

**Built:**

- `@jamb/db`: 11 migrations covering every entity in plan section 8.4
  (syllabus hierarchy, subject combinations, users, passages, items with
  the full 7.6 metadata schema, exam configs, sessions, attempts,
  mastery/spaced-repetition, institutions/cohorts, commercial entities)
- A custom migration runner (`up` / `down [--all]`), transactional per
  file, proven by an integration test that a failing statement rolls back
  the whole migration
- An idempotent seed script loading the 2026 exam config and
  `docs/jamb-seed-items.json`
- `attempts` append-only guard (DB trigger rejecting `UPDATE`/`DELETE`),
  proven by an integration test, not just a manual check
- `docker-compose.yml` + `.env.example` for local Postgres
- CI: added a `postgres:16` service so both integration tests actually run
  in CI instead of skipping
- `docs/implementation-plan.md` §7.4: added distractor-rationale
  completeness as an explicit automated gate
- `packages/db/README.md`: documents why the migration runner is bespoke
  (not `node-pg-migrate`) and the two conditions that trigger a swap — a
  second contributor running migrations, or any production data

**Open at close:** none blocking — both PRs merged into `main` the same
day.

**Next:** the scoring engine (session 03).

## Session 03 — scoring (2026-08-07, `session/03-scoring`, PR #4, merged)

**Built:**

- `packages/shared/src/scoring.ts`: a pure, dependency-free
  `scoreExam(config, attempts)` returning per-subject scores and an
  aggregate. All item counts and marks are read from `ExamConfig`, never
  hard-coded.
- No `negativeMarking` field on `ExamConfig` — removed by design rather
  than left unread; "no negative marking" is a fixed invariant of the
  algorithm, documented as such in `packages/shared/README.md`.
- Attempts are append-only (CLAUDE.md rule 2), so `scoreExam` resolves the
  latest attempt per item via a `sequence` field that must be unique per
  item. A duplicate sequence anywhere in an item's history throws — caught
  even when the collision isn't against the current running maximum
  (`[5, 7, 5]` throws on the second 5).
- `scoreExam` throws, rather than silently tolerating, on: an attempt
  referencing a subject outside the config (including a stale/superseded
  row for an otherwise-valid item), more distinct items for a subject than
  its `itemsPerSubject` allows, and a config whose `totalMarks` doesn't
  equal the sum of `marksPerSubject` across its subjects.
- Rounding rule: half up, per subject; the aggregate is the sum of the
  already-rounded subject scores. Documented in
  `packages/shared/README.md`, explicitly flagged as pending verification
  against a real UTME result slip — a design decision, not a value taken
  from the plan.
- 16 unit tests, written before the implementation and shown for review
  across three rounds before any code was written (tests red → reviewed →
  implementation → green).

**Open at close:**

- The rounding rule (half up, per subject) has not been verified against
  an actual UTME result slip.
- `scoreExam` takes an already-resolved, per-subject `ExamConfig` (a flat
  `{ subjectId, itemsPerSubject, marksPerSubject }[]`). Resolving a real
  candidate's 4 actual subjects from `exam_config_subject_rules` (role-based:
  compulsory/elective) plus their `subject_combination` is a join this
  module deliberately does not do — that belongs to a future repository
  layer, not the pure scoring function.
- No repository layer yet connects `packages/db`'s `attempts` table to
  `scoreExam`'s `ScoringAttempt` shape — in particular, mapping `sequence`
  from `attempts.created_at`/`id` ordering as documented in
  `packages/shared/README.md` is not yet implemented anywhere.

**Next:** the repository layer / `apps/api` routes that assemble an
`ExamConfig` and `ScoringAttempt[]` from the database and call
`scoreExam`; a session-sync / idempotent attempt-submission endpoint.

## Session 04 — item lifecycle state machine (2026-08-08, `session/04-state-machine`, PR #5, merged)

**Built:**

- `packages/shared/src/item-lifecycle.ts`: the single home for the item
  lifecycle vocabulary — the 11 states, approval routes, risk tiers,
  independent-solve verdicts, review actions, the structured rejection
  taxonomy, panel roles, reviewer statuses. No package retypes these.
- `packages/shared/src/item-state-machine.ts`: pure
  `transition(state, event, context)` implementing plan 7.10. Throws on
  any illegal transition rather than returning a falsy result. Legal
  transitions live in one table of source states per event; `rejected` and
  `retired` are terminal by appearing in no list.
- Migration `0012`: completed the items lifecycle metadata
  (`independent_solve_verdict` gained `not_run` and became NOT NULL,
  `risk_tier` gained `not_generated`, plus `contributor_id` and
  `sampled_for_review`), and added `reviewers`, `reviewer_subjects`,
  `review_decisions`, `review_claims`, `gold_items`, `moderator_audits`
  and `item_state_transitions`.
- `review_decisions` and `item_state_transitions` are append-only, guarded
  by triggers, following the `attempts` pattern from `0008`.
- `lifecycle-vocabulary.test.ts`: parses the migrations' CHECK constraints
  and fails if they drift from the shared constants. `@jamb/db` took a
  workspace dependency on `@jamb/shared` to make this possible.
- 217 state machine tests: every legal transition, an exhaustive sweep
  asserting the other 126 (state, event) pairs throw, and each guard with
  a test asserting it throws.

**Decisions worth remembering:**

- `gates_passed` never promotes. It queues everything as `pending_review`;
  the automated route in 7.14 is reached only through `auto_gate_promote`,
  which asserts all three conditions and throws. Skipping human review is
  a deliberate act, not something a caller can fall into.
- `transition` returns `{ status, approvalRoute, actorUserId, occurredAt }`
  rather than a bare state, so the approval route is derived in exactly one
  place and the audit row is a direct product of the transition.
- An expired claim returns to `needs_second_review` when a prior decision
  exists, so a lapsed second review cannot be approved by one reviewer.
- CLAUDE.md's push rule was narrowed to pull requests, resolving a
  contradiction with the stop hook.

**Open at close:** `item_state_transitions` had no writer — the machine
returned the row's contents but nothing persisted it. (Closed in session
05.)

## Session 05 — reviewer queue (2026-08-08, `session/05-queue`, PR against `main`)

**Built:**

- `packages/shared/src/review-queue-policy.ts`: the pure half of the queue
  (plan 7.9, 7.11) — `priorityOf`, `requiresHumanReview`,
  `isEligibleForReviewer`, `compareQueueEntries`, `shouldServeGoldItem`,
  `shouldSampleForReview`, `validateReviewQueueConfig`. 55 tests.
- `packages/db/src/review-queue-repository.ts`: `getNextItem`,
  `getNextItemBatch`, `releaseExpiredClaims`, `flagForJudgement`,
  `goldStockoutsSince`. Serving and claiming happen in one transaction,
  with candidates locked by `SELECT ... FOR UPDATE OF i SKIP LOCKED`.
- Migration `0013`: `review_queue_configs` (versioned, one active row),
  `items.gate_flagged`, `review_queue_gold_stockouts`, and indexes for the
  queue scan, the reviewer-exclusion check and the claim sweep.
- `apps/api`: `GET /review/next` and `GET /review/next-batch`. No list,
  filter or search route exists, deliberately. The queue service is
  injected and the DTO lives in `@jamb/shared`, so importing the app in a
  test never opens a database connection.
- 33 queue integration tests including 20 concurrent `getNextItem` calls
  returning 20 distinct items, plus a ranking drift test driving all 396
  combinations of item facts through both the SQL and the shared policy.

**Decisions worth remembering:**

- Filtering the queue on the sampling draw alone was wrong, and was caught
  while writing the tests: it would have dropped low-risk unsampled items
  whose independent solve disagreed — the priority-1 band, the single
  highest-value signal the pipeline produces. `requiresHumanReview` is the
  negated 7.14 triple, with gate-flagged and second-review items queueable
  regardless. The triple itself is now `qualifiesForAutomatedRoute`, read
  by both the state machine and the queue.
- Ordering is band, then `created_at`, then id. The age tiebreak stops the
  ordinary band starving during a generation wave; the id tiebreak makes
  the order total.
- Gold items take the same exclusions as ordinary ones, including "already
  decided by this reviewer" — otherwise one judgement is counted twice in
  the accuracy score.
- Plan 7.9 gained an explicit sixth case: human-authored contributions
  queue in band 5, behind suspected errors.
- `items.gate_flagged` is written only in the same transaction as the
  `routed_for_judgement` transition, so the flag cannot contradict the log.

**Bug found and fixed:** `pg` returns `int8` as a string, so every
`id: number` in `@jamb/db` was a lie — latent across the whole package,
invisible because both sides of every comparison were strings. `client.ts`
now parses `int8` to a number; the 2^53 bound and when to revisit it are
documented in `packages/db/README.md`.

**Open at close:**

- `shouldSampleForReview` has no caller. The generation pipeline calls it
  when it writes `items.sampled_for_review` (session 10).
- The review payload omits the correct option entirely, per 7.10's
  blind-answer control. The endpoint that reveals the key after a reviewer
  records their own answer does not exist yet.
- `releaseExpiredClaims` has no scheduler. It is a function with tests, not
  a running background job.
- `goldStockoutsSince` has no reader; the content lead dashboard consumes
  it in session 09.
- **No authentication anywhere — see BLOCKING item B1 at the top of this
  file.** `reviewerId` is a query parameter, so any caller can request any
  reviewer's queue and claim items as them. This is not an open note to
  carry forward; it blocks Session D.

**Next:** the decision-recording endpoint (approve / edit and approve /
reject with reason / escalate), which is what makes the queue a workflow
rather than a dispenser.

## Session 06b — reviewer authentication (2026-08-09, `session/06b-reviewer-auth`, PR against `main`)

Resolves BLOCKING item B1, opened in session 05: the five reviewer routes
(session 06's `solve` / `reveal` / `decide` plus session 05's `next` /
`next-batch`) took `reviewerId` as an unauthenticated query parameter.

**Built:**

- `packages/db`: `password_hash` on `reviewers` (migration `0015`,
  nullable — a reviewer can exist before ever being given a credential);
  `authenticateReviewer` / `setReviewerPassword`; stateless HMAC-SHA256
  session tokens (`signSessionToken` / `parseSessionToken`); `scrypt`
  password hashing — both via Node's built-in `crypto`, no new dependency.
- `ReviewerNotActiveError` moved out of `review-queue-repository.ts` into
  its own dependency-free `reviewer-errors.ts` (re-exported from there for
  existing callers), and `@jamb/db/package.json` gained an `exports` map
  exposing it and `session-tokens.ts` as standalone subpaths — so
  `apps/api` can `instanceof`-check the error and verify tokens without
  importing `@jamb/db`'s index, which opens a connection pool at load time.
- `apps/api/src/reviewer-identity.ts`: `resolveReviewerId` /
  `resolveReviewerSession` now verify a `Bearer` token instead of reading
  `req.query.reviewerId`; `requireModerator` middleware.
- `POST /review/login` (`emailOrPhone` + `password` → a signed token).
  Every failure — wrong password, unknown identifier, no password set, or
  a correctly-authenticated but inactive reviewer — returns the identical
  `401 { error: 'invalid_credentials' }`, so the response never tells a
  caller which case applied.
- `POST /review/:itemId/resolve-escalation` (session 04 guard 5: only a
  moderator rules on an `escalated` item), gated by `requireModerator`, no
  claim check. `decideOnItem` was not touched. `transition()`'s own
  moderator-only guard is exercised directly too — `requireModerator` is a
  cheap up-front gate, not the authority.
- An app-level Express error middleware maps `ReviewerNotActiveError` to
  401 for any route, reusing `loadReviewer`'s activation check (7.8) rather
  than adding a second one.
- Every existing route test switched from `?reviewerId=` to a signed
  bearer token; new tests cover 401 (missing/malformed/expired session) on
  all five original routes plus login and resolve-escalation, and 403 for
  a non-moderator on resolve-escalation.
- An end-to-end test with no fakes anywhere: seeds a reviewer and password
  against the real database, logs in over real HTTP, and uses the returned
  token as a real `Authorization` header against `GET /review/next` wired
  to the real `@jamb/db` services — proving the mechanism is usable, not
  only that its pieces typecheck in isolation.

**Decisions worth remembering:**

- `role` is a snapshot in the token, taken at login; it does not update
  until the token is re-issued. `status` (active/suspended) is deliberately
  **not** in the token — it's re-checked against the database via
  `loadReviewer` on every request, so a suspended reviewer is rejected on
  their very next request regardless of what an unexpired token claims.
  Documented on `SessionTokenPayload` itself so a later session doesn't
  assume a role change is immediate.
- A reviewer with no `password_hash` set is treated identically to a wrong
  password — never an open door, never a crash reaching `scrypt`. Tested
  directly (`reviewer-auth-repository.integration.test.ts`).
- `resolveEscalation` is `decideOnItem`'s sibling, not a mode of it: no
  claim to check, no blind answer, no idempotency key, no
  `edit_and_approve`. `parseResolveEscalationInput` only accepts
  `approve`/`reject` — `escalate` and `edit_and_approve` are refused like
  nonsense, not merely unsupported by omission.

**Open at close:**

- No self-service signup or password reset. A reviewer's password is
  provisioned out of band via `setReviewerPassword`, called directly —
  there is no route for it yet. Explicitly out of scope for this session.
- No rate limiting on `POST /review/login`.
- Session tokens cannot be revoked before they expire — there's no
  server-side session store to revoke against, by design (stateless). A
  compromised token is live until its TTL runs out.

**Next:** Session D, the reviewer workspace UI — unblocked by this
session.

## Session 07 — reviewer workspace UI (2026-08-09, `session/07-workspace-ui`, PR against `main`)

Builds `apps/admin` into the reviewer-facing app (plan 7.9): a login
screen, and a single-item review screen — no list, filter, search, or
queue browser anywhere, on desktop or mobile.

**Built:**

- `packages/db`: `getNextItem`/`getNextItemBatch` now prefer a
  reviewer's own live claim over a fresh priority-ordered assignment.
  Previously `lockCandidates`' `NOT EXISTS (review_claims ...)` filter
  excluded an item with _any_ unexpired claim, including the calling
  reviewer's own — so a reviewer re-polling while still holding an item
  (a page reload mid-review, in particular) got handed something else,
  stranding the original item in `in_review` until it naturally expired.
  New `ownLiveClaims()` query fills slots from the reviewer's own claims
  first; `lockCandidates`'s existing exclusion means the two sets can
  never overlap. No prior test proved either behavior — confirmed
  empirically (wrote the test, watched it fail against the unfixed
  query) before fixing it.
- `apps/admin/src/lib`: three pure, dependency-free modules, tested with
  no DOM — `review-flow-reducer` (the one-item state machine: loading →
  solving/deciding → choosingReason/editing → back to loading),
  `api-client` (typed fetch wrappers; every one of the five reviewer
  routes reports a uniform `unauthorized` reason on 401, `login`
  reports `invalid_credentials` instead since a 401 there means
  something different), `keyboard-shortcuts` (A-D / 1-4 / Enter / Esc →
  intent, pure key-to-intent mapping with no DOM knowledge).
- `apps/admin/src/{auth,hooks,components}`: `AuthProvider` holds the
  session token in memory only (`useState`, never `localStorage` or
  `sessionStorage` — a refresh logs the reviewer out, deliberately);
  `useReviewFlow` sequences the API calls (call reveal right after
  serving an item — `not_yet_solved` means solve-first, `ok:true` means
  straight to deciding, so the client never needs to know an item's
  `risk_tier` at all) and calls `logout()` on any unauthorized outcome;
  `useReviewFlowKeyboard` wires the pure shortcut mapping to real
  `keydown` events, suppressed inside text fields except Escape. Every
  component (`SolveStep`, `DecideStep`, `RejectionReasonPicker`,
  `InlineEditForm`, `ReviewHeader`, `LoginForm`, `EmptyQueueState`,
  `ErrorState`) tested with React Testing Library.
- Tailwind v4 with hand-rolled design tokens (48px touch targets, a
  360px-first type scale) — the session prompt referenced "the
  frontend-design skill" for design tokens; no such skill, or any
  design-tokens source, exists anywhere in this repo or the available
  skills. Flagged to the user rather than invented silently; Tailwind
  and the token choices were then explicitly approved.
- `next.config.mjs` rewrites `/api/review/*` to the real API
  server-side, so the browser only ever makes same-origin requests — no
  `cors` dependency needed on the API side. Admin's dev server moved to
  port 3001 (both it and the API default to 3000).
- `@testing-library/react`, `@testing-library/user-event`, and `jsdom`
  added to `apps/admin` as devDependencies (approved) — the package had
  zero component-testing setup beforehand (`environment: 'node'`, no
  DOM lib in `tsconfig.json` either, fixed alongside).
- 115 tests across the reducer, api-client, keyboard-shortcuts, auth,
  hooks, and every component.
- **End-to-end verification against the real running stack**, not just
  unit tests: seeded a reviewer with a password and four items (two
  low-tier, two high-tier) through the same fixtures the integration
  tests use, ran the real API and admin dev servers, and drove the
  actual browser with Playwright — a 360px touch pass (both high-tier
  items, since `risk_tier = 'high'` is queue priority 2 and always
  precedes priority 5's low-risk sampling: the touch pass never saw a
  low-tier item, and that is correct behaviour, not a gap) and a
  desktop keyboard-only pass (both low-tier items, straight to
  deciding). Confirmed: no scrolling at 360px (`scrollHeight` equalled
  viewport height exactly), the disagreement banner rendering
  prominently when the blind solve disagreed with the proposed key, all
  four actions reachable both ways, Escape cancelling the reason picker
  back to deciding, the queue draining to the empty state, and an
  unauthenticated visit to `/` redirecting straight to `/login`.

**Decisions worth remembering:**

- The client never carries a `risk_tier` field or branches on it
  anywhere. `GET /review/:itemId/reveal`'s own response — `not_yet_solved`
  vs `ok: true` — is the only signal the UI needs to choose solve-first
  vs. straight-to-deciding. One less thing for the client to get wrong
  by holding a stale copy of a server fact.
- Disagreement with the proposed key is the most visually prominent
  thing in `DecideStep`, per 7.9. `agreesWithKey` is `null` for a
  low-tier item (no blind answer was ever recorded), and the UI shows
  no agreement/disagreement indicator at all in that case, exactly
  matching `agreesWithKey()`'s contract in `@jamb/shared`.
- "Reviewed this session" is a real, live count; "accuracy" and
  "earnings" render as `—`, not a guessed number. Session F / canonical
  session 09 doesn't exist yet, and there is no honest way to compute
  either without it.
- Objective retagging (part of 7.9's "inline editing" list) is not
  offered in `InlineEditForm`. There is no endpoint to browse or search
  the objective tree — only an `objectiveId: number` on the served item
  — so building a picker for it isn't possible yet. Stem, options, key
  and explanation are all editable; objective is a known, flagged gap.

**Merge note:** this branch was built on `main`, which did not yet have
session 06b's auth work (`POST /review/login`, bearer-token gating) —
that PR was never opened. Rather than build a UI against routes that
didn't exist on this branch, `origin/session/06b-reviewer-auth` was
merged directly into `session/07-workspace-ui` (one conflict, in
`review-queue.fixtures.ts`'s `insertReviewer`/`insertReviewerWithRole` —
resolved by keeping both). Both PRs still need to land on `main`.

**Open at close:**

- No offline layer (session E / canonical 08): a reload mid-item loses
  client-side state; the server-side claim just expires normally at
  `claim_duration_minutes`. `getNextItemBatch`'s own-claim preference
  (this session) means a reviewer who reloads _before_ the claim expires
  gets the same item back rather than a fresh one, but there is still no
  local cache, no offline queue, and no resume of an in-flight solve
  answer that hadn't been submitted yet.
- No rate limiting anywhere in the login path (carried over from
  session 06b's own open item).
- Neither this PR nor session 06b's has been merged into `main` yet.

**Next:** session E, the offline layer for the workspace — or session
06b/07's PRs landing on `main` first, whichever the user prioritises.

## Session 08 — offline layer for the workspace (2026-08-09, `session/08-workspace-offline`, PR against `main`)

Makes `apps/admin` usable with no connection (plan 7.9 "offline capable",
8.3's sync design). Built on top of session 07's `api-client.ts` and
`review-flow-reducer.ts` rather than a parallel path, per the session
prompt's explicit instruction.

**Pre-check (per the session prompt):** confirmed `api-client.ts` had no
retry or queuing behaviour of any kind before this session — every method
was a single direct `fetch`, and a network failure just returned
`{ok:false, reason:'request_failed'}` and stopped.

**Built:**

- `packages/shared`: `DecisionContext = 'live' | 'late_arrival'` added to
  `DecideResult`/`DecideOutcome`/`ResolveEscalationOutcome`.
- `packages/db` migration `0016_review_decision_late_arrival`:
  `review_decisions.decision_context` (`'live'` default, partial index on
  `'late_arrival'`). `decideOnItem` gains two things in the same pass,
  since both touch the same insert path:
  - **The late-arrival branch.** When the caller holds no live claim,
    `everClaimedByReviewer()` checks `item_state_transitions` for a past
    `'claimed'` event by this reviewer (the claim row itself is
    overwritten on reassignment and proves nothing) — if they genuinely
    once held the item, the decision is recorded as an audit-only
    `decision_context: 'late_arrival'` row: no `transition()` call, no
    `items` write, no touching the current holder's claim or decision.
    A reviewer who never held the item at all is still refused.
  - **Idempotent retry.** The insert is
    `ON CONFLICT (idempotency_key) DO NOTHING RETURNING id`; a conflict
    means this exact decision was already recorded, and the outcome
    returned is looked up fresh rather than re-derived, identical to what
    the original request got back.
- `apps/api`: `/decide`'s response now includes `decisionContext`.
- `apps/admin/src/lib/offline-store.ts` (new): IndexedDB (via
  `fake-indexeddb/auto` in tests, real in the browser) — cached items
  (with `claimExpiresAt` and, for non-high-tier items only, a prefetched
  `reveal`), a pending-decisions queue keyed by idempotency key, a
  pending-solves queue for blind answers queued offline.
- `api-client.ts`: `getNextItemBatch` wired up (the server route
  `/next-batch` already existed from session 05 but nothing on the client
  called it); `decide` takes an optional `idempotencyKey` and threads
  `decisionContext` through its outcome.
- `review-flow-reducer.ts`: `solving` gains `queued: boolean` and a new
  `blindAnswerQueued` event — the resting state for a high-tier item's
  blind answer recorded offline with nowhere to advance to until
  reconnection actually reveals it. `selectOption`/`solveSubmitted` now
  throw if dispatched once already queued.
- `useReviewFlow.ts`: the orchestrator for all of the above —
  `requestNextItem` serves from the cache when offline (oldest
  `claimExpiresAt` first); `submitSolve`/`submitDecision` queue instead of
  posting, whether genuinely offline or a live attempt failed with
  `request_failed`; a background effect (`session`/`offlineStore`/
  `isOnline` in its deps) flushes the queue then prefetches a fresh batch
  on every connect or reconnect. Returns `isOnline`, `cachedItemCount`,
  `pendingDecisionCount`, `pendingSolveCount`, `nextClaimExpiry`, and
  `lateArrivalCount` for the UI.
- `AuthProvider`: exposes `offlineStore: OfflineStore | null` (opened
  lazily and asynchronously, `null` until ready), injectable for tests
  exactly like `apiClient`.
- Service worker (`public/sw.js`, stale-while-revalidate for same-origin
  GETs, explicitly excluding `/api/*`) caches the app shell so the page
  itself loads offline; registered from a small client component
  (`ServiceWorkerRegistration`) mounted in `app/layout.tsx`. Review data
  is never routed through it — that guarantee lives entirely in
  `offline-store.ts`.
- `ReviewHeader` and `SolveStep` surface the new state: an offline badge,
  cached/pending counts, earliest claim expiry, a late-arrival count, and
  (in `SolveStep`) a "queued — will reveal once you're back online"
  notice with inputs disabled.
- `fake-indexeddb` added to `apps/admin` as a devDependency (approved).
- Tests: 60 new across `offline-store`, `api-client`, `review-flow-reducer`,
  `useReviewFlow`, `ReviewHeader`, `SolveStep`, `ServiceWorkerRegistration`
  (162 total in `apps/admin`, up from 115); 5 new in `packages/db`'s
  `review-decision.integration.test.ts` (120 total). DONE WHEN's three
  named scenarios each have a direct test: reviewing 10 items fully
  offline then reconnecting syncs all ten exactly once
  (`useReviewFlow.test.tsx`); the same decision uploaded three times
  produces exactly one row, proved at both the repository layer (direct
  `decideOnItem` calls) and the hook layer (a decision that fails once
  with `request_failed` is retried with the *same* stored idempotency
  key, never a fresh one); a decision against an expired, reassigned
  claim is retained as a `decision_context: 'late_arrival'` row, proved
  at both layers too.

**Decisions worth remembering:**

- **High-tier reveal stays online-only — no exceptions for offline.**
  The plan's answer-before-key control (7.10) is enforced at the server;
  prefetching a high-tier item's reveal into IndexedDB "just so it's
  there" would move that guarantee onto the reducer remembering not to
  render data it already has, which is a strictly weaker place for it to
  live. The consequence, accepted deliberately: a high-tier item queued
  offline blocks that review session at that item until reconnection —
  there is no "skip it and come back," matching the same anti-cherry-
  picking principle the workspace already enforces everywhere else.
- **A late-arrival decision is accepted whenever the reviewer once truly
  held the claim — full stop, not only when it was provably reassigned.**
  `review_claims` is keyed on `item_id` alone and gets overwritten on
  reassignment, so "expired but nobody reclaimed it yet" and "expired and
  reassigned" are indistinguishable from that table alone. Treating any
  post-expiry decision as late-arrival is the simpler, safer rule — an
  offline decision's exclusive window on an item closed the moment its
  claim expired, regardless of who (if anyone) holds it now.
- **`decision_context` is a real, queryable column — not inferred from
  "no state transition occurred."** The user's explicit requirement,
  anticipating session F / canonical 09's inter-rater agreement work,
  which needs to select on this positively rather than reconstruct it
  from absence.
- **The idempotency contract needs both halves to hold.** Server:
  `ON CONFLICT (idempotency_key) DO NOTHING` plus a fallback lookup.
  Client: the same generated key reused across every retry of one queued
  write, never minted fresh per attempt. Documented together in
  `CLAUDE.md` since one without the other is not actually idempotent.
- **A stale ref in a DOM event listener effect is a real bug class, not
  a theoretical one.** Found via a flaky keyboard test that only failed
  under repeated/loaded runs: `useReviewFlowKeyboard`'s `[flow]`-keyed
  effect tore down and rebuilt the `keydown` listener on every render;
  this session's added async state (offline counts refreshing in the
  background) increased render frequency enough to reliably expose the
  race. Fixed with the latest-ref pattern, using `useLayoutEffect` for
  the ref sync specifically — see `CLAUDE.md`'s new entry for why
  `useEffect` there was insufficient.

**Open at close:**

- Session F / canonical 09 (gold items, audit, payment accrual,
  inter-rater agreement) is what will actually query
  `decision_context = 'late_arrival'` for the first time — nothing reads
  it yet beyond the count surfaced in `ReviewHeader`.
- No UI affordance to inspect *which* items are queued or cached (by
  design — 7.9 forbids a queue browser, and that principle was extended
  here rather than carved out an exception for the offline case), only
  aggregate counts.
- The service worker's app-shell cache is exercised only by its own
  component test (`ServiceWorkerRegistration.test.tsx`, which mocks
  `navigator.serviceWorker.register`); `sw.js` itself was not run in a
  real browser this session, unlike session 07's live Playwright pass —
  this session's DONE WHEN was phrased as tests to cover, not a live
  driving pass, so that's what was built to.
- Neither this PR nor (per session 07's own "open at close") any earlier
  one has been checked against `main` in this session — the user's usual
  PR-and-merge workflow from session 07 wasn't invoked this time.

**Next:** session F (canonical 09) — gold items, audit, and payment
accrual — or whatever PR/merge housekeeping the user prioritises first.

## Session 09 — gold items, audit, and payment accrual (2026-08-09, `session/09-audit-payment`, PR against `main`)

Closes the quality loop and the money loop (plan 7.11): gold-item scoring,
moderator audit, accuracy thresholds, inter-rater agreement, payment
accrual, the weekly payment run, and the content-lead dashboard.

**Built:**

- `packages/shared`: four new pure logic modules, each tests-first —
  `gold-scoring-policy.ts` (`scoresAgreement`, `edit_and_approve` counts as
  approve, and checks the edited key against the reference when both are
  present), `earnings-policy.ts` (`computeEarningsKobo` deliberately takes
  no `action` parameter — rejections pay the same as approvals *by
  construction*, not by convention, so there is nothing to "optimise"
  later), `accuracy-threshold-policy.ts` (`evaluateAccuracyThreshold`:
  `ok` / `recalibrate` / `deactivate`, tracking consecutive failures),
  `inter-rater-agreement.ts` (`computeInterRaterAgreement`, explicitly
  documented as a content signal, not a reviewer signal). `content-lead-policy.ts`
  adds the dashboard's shapes, the `ContentLeadService` contract, and
  `aggregateRejectionReasons` — sums the repository's per-subject-week rows
  into one per-subject-reason total across the whole window, which is what
  actually answers "which prompt defect to fix next" rather than a single
  week's top row.
- `packages/db` migrations `0017`–`0019`: `items.inference_cost_usd`;
  `payment_rate_configs` / `payment_batches` / `payment_batch_lines` /
  `reviewer_earnings` (versioned-config-table pattern, append-only guard
  triggers); `gold_item_scores` (append-only) and
  `accuracy_threshold_configs`. `reviewer_earnings` gets a *partial*
  immutability guard: `amount_kobo`/`rate_basis` never change; `paid_at`/
  `payment_batch_id` may move from NULL to a value exactly once.
- Repositories, each with its own integration tests against a real
  Postgres: `reviewer-quality-repository.ts` (`scoreGoldDecision`, rolling
  `accuracy_score`), `reviewer-earnings-repository.ts` (`recordEarning`,
  reads the active `payment_rate_configs` row), `moderator-audit-repository.ts`
  (random weekly sample of one reviewer's approvals, excluding anything
  already audited), `accuracy-threshold-sweep.ts` (recalibrate re-issues
  nothing yet — it only flips `reviewers.status` to `'calibrating'`, since
  generating an actual 30-item set is unbuilt; deactivate reuses the
  *existing* `quarantined`→`reworked` transitions to requeue the reviewer's
  recent approvals, rather than inventing a new lifecycle event — both
  handlers were already actor-free), `inter-rater-agreement-repository.ts`
  (pairs the two chronologically-earliest *live* decisions per item — the
  state machine's own guards mean a live-decided item never accumulates a
  third), `payment-run-repository.ts` (`generatePaymentRun`: locks every
  unpaid `reviewer_earnings` row, idempotent within one transaction because
  a second call sees its own prior UPDATE and finds nothing left unpaid),
  `content-dashboard-repository.ts` (five metrics), `content-lead-service.ts`
  (the pool-managed composition of all of the above, exposed from `@jamb/db`'s
  index — only the composed functions, never the per-client pieces).
- `decideOnItem` wires gold scoring and earnings into its existing
  transaction, for both `'live'` and `'late_arrival'` decisions alike.
  Neither call's result is ever reflected in the outcome returned to the
  caller.
- `apps/api`: `requireContentLead` middleware (mirrors `requireModerator`).
  `/content-lead/dashboard` and `/content-lead/payment-runs` are
  content-lead-gated; `/content-lead/audit-sample` and
  `/content-lead/audits/:itemId` are moderator-gated, with `moderatorId`
  always taken from the session, never the request body.
- `apps/admin`: `/content-lead`, a `content_lead`-only route (redirects
  anyone else to `/`; login sends a `content_lead` session there instead
  of the reviewer workspace). `ContentLeadDashboard` renders all six
  metrics, with a "Fix next" callout driven by `aggregateRejectionReasons`.
  `useContentLeadDashboard` takes an explicit `enabled` flag — without it,
  the fetch effect fires once on mount for *any* authenticated session
  before the page's own redirect-away effect has a chance to run, since
  hooks run unconditionally ahead of a component's early return.

**DONE WHEN verification:** ran the real stack against a live, seeded
Postgres database — `pnpm typecheck` and `pnpm test` clean across all five
packages (831 tests, zero failures, zero skips with `DATABASE_URL` set);
seeded a `content_lead` reviewer and a deliberately lopsided rejection
history (`implausible_distractor` dominant at 9 across two weeks, beating
any single week's row), started `apps/api` and `apps/admin`'s dev servers,
logged in through the real `/api/review/login` route and fetched
`/api/content-lead/dashboard` through the same Next.js proxy the browser
uses — the response matched the seed exactly, `implausible_distractor`
first. Playwright is not installed in this environment and wasn't added
without asking first, so this was a live HTTP round-trip through the real
proxy and route stack rather than a captured screenshot; `ContentLeadDashboard.test.tsx`
separately proves that exact response shape renders correctly in the DOM.

**Decisions worth remembering:**

- **Earnings are never clawed back on deactivation.** When
  `sweepReviewerAccuracy` deactivates a reviewer and requeues their recent
  approvals for re-review, the `reviewer_earnings` rows for those decisions
  are left untouched. The user's own framing: the work was genuinely done
  at the time, and removal from the panel is the remedy, not retroactive
  unpaid work. Stated here and in `sweepReviewerAccuracy`'s own doc comment
  so it isn't rediscovered as a question later.
- **Convention: a comparison that must stay blind to the user needs
  symmetric work, not just symmetric output.** Gold-item scoring must not
  leak through timing any more than through status codes or response
  shape. `scoreGoldDecision` originally ran one query for a non-gold
  decision but four for a gold one (lookup, insert, average, update) — a
  reviewer measuring response latency across many decisions could in
  principle use that asymmetry to infer which of their own past items were
  gold. Fixed by running the accuracy recompute-and-write unconditionally:
  for a non-gold decision it just rewrites the same value, since no new
  `gold_item_scores` row exists to change it. Only the one `INSERT` still
  differs. A dedicated integration test asserts `decideOnItem`'s outcome is
  identically shaped and valued for a gold item and an ordinary one — same
  reasoning as collapsing the two 403 cases in session 06, extended from
  "the response must look the same" to "the server must have done the same
  amount of work to produce it." Matching output while branching
  internally on the hidden fact is not enough — the branch itself is a
  side channel. **This will come up again in session 10:** sampled review
  (an item pulled for spot-check re-review, invisible to the reviewer who
  drew it) is the same shape of problem as a gold item — a decision whose
  hidden status must not be inferable from how the request behaves. Route
  it through the same discipline: identify every place the sampled/
  not-sampled branch changes query count, call count, or control flow, and
  make the unsampled path do the equivalent work rather than skip it.
- **A reviewer's second-review status cannot be read from `item.status` at
  decide time.** Claiming an item already transitions it from
  `needs_second_review` to `in_review` *before* `decideOnItem`'s own
  `SELECT status ... FOR UPDATE` runs, so `item.status === 'needs_second_review'`
  can never be true when a live decision is being recorded — regardless of
  whether it's the first or second reviewer. Found via an end-to-end wiring
  test (the second reviewer's earnings came back short the high-tier
  second-review bonus), fixed by computing `isSecondReview` from
  `priorDecisions.length > 0` instead, which was already being loaded for
  the state-machine call at that point.
- **`inference_cost_usd` and `reviewer_earnings.amount_kobo` are never
  summed.** Different currencies; blending them without a real exchange
  rate would fabricate precision that doesn't exist. The dashboard reports
  `avgInferenceCostUsd` and `avgReviewerFeesKobo` as two separate numbers —
  the plan's own "split into" framing, taken literally.
- **`TRUNCATE subjects, users CASCADE` cannot reach `payment_batches`.**
  It's referenced *from* `reviewer_earnings`/`payment_batch_lines`, never
  the reverse, so nothing in the subjects/users cascade graph points at it.
  A test that runs a real payment left a stray batch row polluting a later
  file's row-count assertions; fixed by adding `payment_batches` to
  `review-queue.fixtures.ts`'s `TRUNCATED_TABLES` explicitly, which also
  protects every future test that touches payment data the same way.

**Open at close:**

- Recalibration (`sweepReviewerAccuracy`'s `'recalibrate'` verdict) only
  flips `reviewers.status` to `'calibrating'` — it does not re-issue an
  actual 30-item calibration set, because nothing in this repo generates
  or serves one yet. Whatever session eventually builds calibration sets
  should read this status as its trigger.
- No bank-transfer batch *file* is generated — `generatePaymentRun`
  produces `payment_batches`/`payment_batch_lines` rows and a per-reviewer
  statement is queryable from them, but nothing writes them out to a file
  format a real payment processor would accept. The session prompt's
  "generate a bank transfer batch file" is satisfied at the data level,
  not the file-export level.
- The content-lead dashboard has no UI for triggering a payment run or
  recording a moderator audit — `/content-lead/payment-runs` and
  `/content-lead/audits/:itemId` exist and are tested at the route level,
  but nothing in `apps/admin` calls them yet. The DONE WHEN requirement was
  specifically the dashboard rendering live data with the rejection-reason
  aggregation obvious at a glance; those two routes were built because the
  session prompt named them explicitly, not because the dashboard page
  needed them.
- Subject names never reach the dashboard — every subject-scoped row
  renders as `Subject #<id>`. `ContentDashboard` only carries `subjectId`;
  resolving it to a name would mean either a join the repository queries
  don't currently do or a second fetch the admin app doesn't yet make.

**Next:** whatever PR/merge housekeeping the user prioritises first, or
the item generation pipeline (canonical session 10).

## Session 10 — the item generation pipeline (2026-08-09, `session/10-generation-pipeline`, PR against `main`)

Builds `tools/item-gen`, the batch program that authors items with the
Anthropic API, gates them automatically, and writes them into the same
lifecycle every other item goes through (item-generation-spec.md, plan
7.3/7.4/7.14). Wires the two things earlier sessions built with no
caller: `shouldSampleForReview` (session 05) and `items.inference_cost_usd`
(session 09).

**Built:**

- Workspace: `pnpm-workspace.yaml`'s `tools` entry becomes `tools/*`
  (previously matched nothing — no `package.json` sat directly under
  `tools/`). New `item-gen` package; a root `item-gen` script filters into
  it so `pnpm item-gen --subject chemistry --objective-id 42 --count 10`
  works verbatim from the repo root.
- Migration `0020_item_embeddings`: `items.stem_embedding DOUBLE
  PRECISION[]`, nullable. No pgvector — duplicate detection is a linear
  scan of one subject's rows in application code, fine at plan 7.2's
  target volumes (thousands per subject, not millions).
- `packages/shared`: `item-gen-gates.ts` (tests first) —
  `computeKeyDistribution`, `permuteToRebalance` (greedy least-used-label
  assignment, `{{OPTION:A}}` placeholder rewriting instead of regex-guessing
  literal letters in the model's prose — see its own doc comment),
  `validateItemSchema` (four options, one key, distractor_rationale on
  every wrong option, no duplicate/all-or-none/length-outlier options),
  `cosineSimilarity`, `detectsCalculationHeuristic` +
  `resolveContainsCalculation` (three independent signals: explicit
  operators, calculation-indicating phrasing, all-numeric options — ORs
  with the model's own self-report, never lowers it). `item-gen-cost.ts`
  (tests first) — `computeCallCostUsd` against a maintained pricing table,
  `apportionAuthoringCost`, `computeItemInferenceCostUsd`.
- `packages/db`: `item-generation-repository.ts` —
  `loadObjectiveContext` (subject/topic/subtopic/objective, joined up the
  hierarchy), `insertGeneratedItem`, `loadLiveBankEmbeddings` (everything
  in the subject not `rejected`/`retired`), `promoteGeneratedItem` — the
  exact `applyRequeueTransition` pattern from session 09's
  accuracy-threshold-sweep: `transition()` from `@jamb/shared`, then one
  `items` UPDATE and one `item_state_transitions` INSERT, for both
  `auto_gate_promote` and `gates_passed` alike. New `@jamb/db/fixtures`
  export subpath (mirroring the existing `./session-tokens` /
  `./reviewer-errors` pattern) so `tools/item-gen`'s integration tests can
  seed real syllabus/subject data with `review-queue.fixtures.ts` without
  duplicating it.
- `tools/item-gen/src/`: `anthropic-client.ts` / `voyage-client.ts` — plain
  `fetch`, no SDK, injectable `fetchImpl`; `retry.ts` — exponential
  backoff, injected `sleep`; `authoring-prompt.ts` (spec §4's template plus
  `contains_calculation` in the requested JSON, since `deriveRiskTier`
  needs it and the spec's own listed keys don't include it) /
  `independent-solve-prompt.ts` (stem + options only — `IndependentSolveInput`
  has no `isCorrect`/`distractorRationale` field at all, so leaking the key
  into the blind-solve prompt is a compile-time impossibility, not a
  runtime discipline); `parse-authoring-response.ts` (turns the model's
  JSON into `ItemDraft`s, dropping anything too malformed to even attempt);
  `raw-response-logger.ts` (every raw response to `generated-items-raw/`,
  a directory `.gitignore` already anticipated); `gate-report.ts`; the
  orchestration core `run-generation.ts` and the thin CLI entry `cli.ts`.
- Per-item pipeline order (cheapest checks first, so a doomed item never
  pays for a call it didn't need): schema validation (free, local) →
  duplicate check (one Voyage embed call) → independent solve (one
  Anthropic call) → sampling draw (low-risk items only) → insert +
  promote, all in one transaction. A schema failure or duplicate hit skips
  the solve call entirely.
- Concurrency-limited (hand-rolled limiter, no `p-limit` dependency) per
  batch; duplicate detection compares against the live bank and every item
  already inserted earlier in the same batch.

**DONE WHEN verification:** `pnpm typecheck` and `pnpm test` clean across
all six packages — 924 tests, zero failures. `runGeneration`'s own
integration test suite exercises the full pipeline against fake HTTP and a
real Postgres database: a batch producing one auto-gated item, one
pending-review item (independent solve disagreed), and one gate-failed
item (missing distractor_rationale) in a single run; a near-duplicate of
an existing live item flagged without ever calling the solve API for it;
a low-risk item forced into the sampling draw landing in pending_review
instead of auto-gated; a structurally malformed authored item discarded
before it ever becomes a row; authoring cost apportioned exactly across
the items that survived to insertion. No `ANTHROPIC_API_KEY` or
`VOYAGE_API_KEY` exists in this environment, so the literal
"running against one Chemistry objective produces 10 items in the
database" was not executed against the real API this session — the user
chose "build fully tested, defer the live run" when asked, and that is
what this delivers: every code path proven against fakes, the real batch
run is the user's to make once real keys are set.

**Decisions worth remembering:**

- **A comparison that must stay blind needs symmetric work — but only
  where something is actually hidden.** The session 09 timing-side-channel
  convention was checked against this session's own sampling draw: a
  high-risk item is excluded from the automated route by `risk_tier`
  alone, and `risk_tier` is already visible in the item's own content (a
  calculation item looks like one) — nobody is trying to keep that hidden.
  So the sampling draw only runs for low-risk items; skipping it for a
  high-risk item reveals nothing that wasn't already obvious. The
  convention is about protecting a genuinely hidden fact's inferability,
  not about making every branch do identical work regardless of whether
  anything is actually secret.
- **`contains_calculation` is `modelSelfReport OR heuristicMatch`, never
  the reverse.** The heuristic (explicit operators, calculation-indicating
  phrasing, all-numeric options) can only raise the flag to true, never
  lower a model's own `true`. A false positive costs one extra human
  review; a false negative risks an unreviewed wrong key reaching a
  candidate — the asymmetry in that trade-off is why the combination isn't
  symmetric either.
- **Authoring cost is apportioned across the items actually inserted, not
  the items requested — including a `gate_failed` item, excluding only a
  draft too malformed to become a row at all.** A batch that authored 10
  items but only 7 survived to insertion still divides the full authoring
  cost by 7, not 10: the 3 failed items' share is redistributed onto the
  survivors, never written off. This is a deliberate accounting choice,
  documented in `item-gen-cost.ts`'s own comment, because it's what makes
  the content-lead dashboard's "cost per approved item" an honest number —
  silently excluding failed items' cost would make a batch with heavy
  waste look exactly as cheap as a clean one.
- **A pre-existing cross-package test race, exposed by this session's new
  integration tests, not caused by them.** `apps/api`'s
  `login-end-to-end.integration.test.ts` inserts a `users` row and then a
  `reviewers` row in two separate, unguarded queries. `pnpm -r run test`
  runs every package's test script concurrently by default, and CI's own
  `pnpm test` step does exactly that against one shared Postgres service —
  so a `tools/item-gen` integration test truncating `users` mid-way
  through that two-step insert produces a real, intermittent FK-violation
  failure, confirmed by running `apps/api`'s suite alone (passes every
  time) versus the full `pnpm test` (flaked). Fixed at the root: the root
  `test` script now runs with `--workspace-concurrency=1`, so no two
  packages' DB-touching integration tests ever run at the same time. Each
  package's own `fileParallelism: false` already prevented the same race
  *within* one package; this closes the gap *between* packages.
  **This trades CI wall-clock time for correctness, deliberately — it is
  not a permanent ceiling.** If that trade stops being worth it as more
  packages accrue their own integration suites, the real fix is giving
  each package's integration tests their own database or schema, so
  concurrent truncation across packages stops being possible in the first
  place, rather than raising this back toward concurrent execution and
  reintroducing the race. `--workspace-concurrency=1` is the cheap fix for
  today's package count, not the permanent shape of this trade-off.
- **Rebalancing the key distribution controls the prompt, not the parser.**
  `permuteToRebalance` needs `explanation`/`method_steps` to reference an
  option after its label has changed. Regex-guessing which literal letter
  in the model's free-form prose means "option A" (versus the article "a",
  or an unrelated capital letter) is exactly the kind of fragile heuristic
  this repo has avoided elsewhere — so the authoring prompt asks the model
  to write `{{OPTION:A}}` instead of the letter, and rebalancing is then a
  deterministic string substitution, not a guess.

**Open at close:**

- The real batch run against a live Chemistry objective — DONE WHEN's
  literal database-row outcome — has not been executed. `runGeneration`
  is proven against fake HTTP and a real database; the actual API cost
  and the real model's actual output quality (does the authoring prompt
  in practice produce items that pass the gates at a reasonable rate?)
  are unverified until a real run happens.
- No embedding model version pinning beyond the `VOYAGE_MODEL` env var's
  current value — if Voyage deprecates a model version, `stem_embedding`
  values generated under different model versions would be compared
  against each other by `loadLiveBankEmbeddings`/`cosineSimilarity` with
  no warning that they're not directly comparable. Not a problem at this
  session's scale (one model, one run), worth a column recording which
  embedding model produced a given vector before this pipeline runs at
  real volume.
- `MODEL_PRICING` in `item-gen-cost.ts` is a maintained constant with no
  live pricing API behind it — its own comment says to verify it against
  Anthropic's current published pricing before trusting a real cost
  figure. It was not verified against a live source this session.
- The multi-objective / whole-subject batch run the sequencing table in
  the spec (§6) implies ("Wave 1: Use of English, Biology... 2,000 items")
  is out of scope — the CLI processes exactly one `--objective-id` per
  invocation, matching the literal usage example. Running a whole wave
  means invoking it once per objective, currently with no orchestration
  wrapper around that loop.

**Next:** a real batch run against a live Chemistry objective once
`ANTHROPIC_API_KEY`/`VOYAGE_API_KEY` are available, or whatever the user
prioritises next.

## `tools/item-gen` provider switch: Anthropic → OpenAI (2026-08-16)

Not a numbered session — infra work forced by a real-world constraint, done
while getting the app running locally for the first time (Windows, local
PostgreSQL 18) ahead of the session 10 "real batch run" that was still open.
**Reason: Anthropic's billing did not accept the user's available payment
method; OpenAI credits were already paid for.** Scope was deliberately kept
to the text-generation calls only — Voyage (embeddings, duplicate detection)
is a separate vendor with its own payment method and was left untouched, a
choice made explicitly rather than assumed.

**Built:**

- `tools/item-gen/src/openai-client.ts` replaces `anthropic-client.ts`:
  `POST https://api.openai.com/v1/chat/completions`, `Authorization: Bearer`
  (not `x-api-key`), request `{model, messages, max_tokens}`. OpenAI's Chat
  Completions API has no top-level `system` field the way Anthropic's
  Messages API does — a `system` input is prepended as a `{role: 'system'}`
  message instead, kept as a caller-facing option on `callOpenAi` even though
  no current call site in `run-generation.ts` uses it, for shape-parity with
  the module it replaces. Response shape: `choices[0].message.content` /
  `usage.prompt_tokens`/`completion_tokens`, vs. Anthropic's `content[].text`
  / `input_tokens`/`output_tokens`. Same injected-`fetchImpl` discipline,
  same `isRetryable*Error` classification (429/5xx retryable) as the module
  it replaces.
- `tools/item-gen/src/fetch-types.ts`: `FetchImpl` extracted out of the
  provider client file it used to live in (`anthropic-client.ts`) into its
  own tiny module, since `voyage-client.ts` already depended on that type
  and importing a generic type from a specific provider's client file would
  have been the wrong direction of coupling once that file was `openai-client.ts`
  instead.
- `run-generation.ts`: both call sites (authoring, independent-solve) swapped
  to `callOpenAi`/`isRetryableOpenAiError`; `RunGenerationDependencies` fields
  renamed `openaiApiKey`/`openaiModel` (matching the existing
  provider-specific naming precedent — not a new generic abstraction, since
  there's no present need to swap providers again easily).
- `cli.ts`: `OPENAI_API_KEY`/`OPENAI_MODEL` env vars, default model
  `gpt-4.1`.
- `packages/shared/src/item-gen-cost.ts`: `MODEL_PRICING`'s Claude entries
  removed (dead once nothing passes those model strings anymore) and
  replaced with `gpt-4.1: { inputCostPerMillionUsd: 2, outputCostPerMillionUsd: 8 }`,
  verified directly against `developers.openai.com/api/docs/pricing` at
  the time this entry was added — standard tier, not cached-input or batch
  pricing. This repo's own Claude pricing entries (session 10) were never
  verified against a live source per that session's own build-log entry;
  this one was, closing that gap for at least this row.
- `.env.example`: `ANTHROPIC_API_KEY` → `OPENAI_API_KEY`, comment updated;
  `VOYAGE_API_KEY`'s comment reworded since "Anthropic has no embeddings
  endpoint" was the old justification for Voyage's independence and no
  longer the accurate reason (OpenAI also has no embeddings call used by
  this pipeline; Voyage's independence stands regardless of which vendor
  authors items).
- Every test touching the old shape updated: `openai-client.test.ts`
  (replacing `anthropic-client.test.ts`, same coverage — request shape,
  system-message prepending, text/usage extraction, error status handling,
  retryable-error classification), `run-generation.integration.test.ts`'s
  fake HTTP fixtures (URL host check, response body shape, token-usage
  field names, the cost-apportionment test's hard-coded dollar amounts
  recomputed for `gpt-4.1`'s $2/M rate instead of Claude's $3/M),
  `voyage-client.test.ts`'s import path, and a stray `'claude-sonnet-5'`
  literal in `item-generation-repository.integration.test.ts`'s fixture.

**Verification:** `pnpm typecheck` (6/6 packages), `pnpm test` (925 tests,
zero failures, against a real local Postgres — not Docker, the first time
this repo's test suite has been run that way), `pnpm lint` — all clean.

**Decisions worth remembering:**

- **Domain logic (prompts, response parsing, gating) needed zero changes.**
  `authoring-prompt.ts`/`independent-solve-prompt.ts` were already plain
  text with no Claude-specific framing, and `parse-authoring-response.ts`
  already defensively strips markdown code fences before parsing JSON — a
  provider-agnostic pattern that happened to already cover GPT's own
  tendency to wrap JSON in fences. The entire change was confined to the
  HTTP client, the dependency-injection wiring, and the cost table — proof
  that injecting `fetchImpl`/`anthropicApiKey`/`anthropicModel` rather than
  reaching for an SDK (session 10's original design choice) paid for itself
  the first time a provider swap was actually needed.
- **Voyage was evaluated and deliberately kept, not assumed.** Only
  Anthropic had a payment-method problem; Voyage is a separate vendor with
  its own billing relationship. Consolidating embeddings onto OpenAI too
  was asked about explicitly and declined — scope stayed to exactly the
  constraint that motivated the change.

**Open at close:** the real batch run itself (English objective 1, Biology
objective 33, 10 items each — the pair agreed on before this switch, per
plan §7.4's low-risk starting point) had not yet been executed against the
new OpenAI client as of this entry; that's the very next step once
`OPENAI_API_KEY` is in the shell that runs `tools/item-gen`.

**Next:** the deferred real batch run, now against OpenAI.

## Incident: local dev database wiped by running `pnpm test` against it (2026-08-16)

Between this entry and the previous one, the real batch run got delayed by
a real mistake, worth recording so it isn't repeated. Immediately after the
provider switch above, `pnpm test` was run to verify it, with `DATABASE_URL`
pointed at `postgres://jamb:jamb@localhost:5432/jamb_prep` — the user's one
local Postgres database, already carrying manually-seeded content, a
hand-created reviewer account, and two items flipped to `pending_review`
for testing the reviewer workspace. This repo's integration tests clean up
with `TRUNCATE ... CASCADE` on shared tables (`subjects, users CASCADE`,
documented in `CLAUDE.md`) — a deliberate, correct pattern, but one that
assumes the database it runs against is disposable. In CI it is: the
`postgres` service (`.github/workflows/ci.yml`) is thrown away after every
run. **Locally there is no separate test database — `docker-compose.yml`
and every documented `DATABASE_URL` example point at the single `jamb_prep`
database, for both running the app and running the tests.** `pnpm test`
truncated every table; schema/migrations survived untouched, but `users`,
`reviewers`, `items` — everything — went to zero rows.

**Recovery (nothing here was irreplaceable — all synthetic setup, not real
user data):** re-ran `pnpm --filter @jamb/db run seed`; recreated the
reviewer (`reviewer@example.com` / `devpassword123`, role `reviewer`,
status `active`, assigned to Biology via `reviewer_subjects`) by hand again,
identically to the first time; re-flipped two Biology items to
`pending_review`. **IDs are not stable across this incident** — Postgres's
plain `TRUNCATE` does not reset identity sequences, so every recreated row
got a new, higher ID than before (`users`/`reviewers` continued from
whatever the many test runs during this session had already advanced the
sequences to). The English/Biology objective IDs picked before the incident
(1 and 33) no longer existed afterward — 281 and 313 replaced them. Anyone
reading an ID out of an earlier part of this log or out of memory should
re-query rather than trust it, for the remainder of this local database's
lifetime.

**Root cause, plainly:** running the test suite against a database also
used for hand-seeded local development data, with no separate test
database configured anywhere in this repo for local (non-CI) use. This
gap existed silently through sessions 01–10 because nobody had previously
run `pnpm test` locally against a database that also held content worth
keeping — CI's ephemeral database made the gap invisible.

**Fix — a genuinely separate local test database**, so `pnpm test` can
never again truncate real local dev data:

- A second local database, `jamb_prep_test`, created once
  (`createdb -U jamb jamb_prep_test` or equivalent), migrated the same way
  as `jamb_prep`.
- Local test runs use `DATABASE_URL=postgres://jamb:jamb@localhost:5432/jamb_prep_test`
  — never the dev database's connection string — when running `pnpm test`
  outside CI.
- `docker-compose.yml` and `.env.example` are unchanged (`jamb_prep` stays
  the dev database's name, matching CI); the test database is local-only
  setup, not part of the checked-in stack, since CI's own database is
  already disposable and doesn't need this distinction.

**Next:** the deferred real batch run — now actually executed (see below) —
plus setting up `jamb_prep_test` so this incident's root cause is closed,
not just patched around once.

## Real batch run against OpenAI, English + Biology (2026-08-16)

Executed after the incident above was recovered from, against the
recreated objective IDs (English 281, Biology 313), `--count 10` each, real
`OPENAI_API_KEY`, real database.

**Results:**

- **English (objective 281):** 2 auto-gated, 7 to human review (5 of those
  because the independent solve disagreed with the proposed key — a much
  higher disagreement rate than session 10's fake-HTTP tests exercised, and
  a real, useful first data point on gpt-4.1's independent-solve behavior
  on this objective), 1 gate-failed (`option_length_outlier`), 0 discarded.
  Cost: $0.0333 authoring+solve, $0.0395 total recorded on inserted items.
- **Biology (objective 313):** 5 auto-gated, 5 to human review (all via the
  sampling draw, zero disagreements this time), 0 gate-failed, 0 discarded.
  Cost: $0.0338 authoring+solve, $0.0420 total recorded on inserted items.
- **Combined: 20 items requested, 20 inserted, ~$0.08 total spend across
  both objectives** — confirms the per-item cost is a fraction of a cent to
  low single-digit cents, matching the pre-run estimate given before asking
  for the go-ahead.

**Notable finding, worth carrying into any future batch:** *(correction —
the first version of this entry mislabeled which subject exhibited the
skew; superseded below with the corrected, now much better-evidenced
account after 14 more batches)*. Biology objective 313's own batch was the
one with `A:10 B:0 C:0 D:0` before rebalancing, not English's — English
281 was mildly skewed (`A:3 B:2 C:2 D:3`), not extreme. See the entry below
for the accurate, multi-batch picture.

**Open at close:** `jamb_prep_test` (the fix from the incident above) has
not actually been created yet — the real run above was executed by being
careful with `DATABASE_URL` by hand, not by the safeguard existing. Human
review of the 12 `pending_review` items this run produced hasn't happened.

**Next:** create `jamb_prep_test` before running `pnpm test` locally again;
review the 12 pending items through the reviewer workspace; whatever the
user prioritises after that (canonical session 11, or the candidate-facing
track).

## Closing the incident: `jamb_prep_test` created, guard added and proven (2026-08-16)

The `jamb` role had no `CREATEDB` privilege — granted by the user via
`psql -U postgres -c "ALTER ROLE jamb CREATEDB;"` (their local Postgres 18
install has no `psql` on `PATH`; found at
`C:\Program Files\PostgreSQL\18\bin\psql.exe`). `jamb_prep_test` created
(`CREATE DATABASE jamb_prep_test OWNER jamb`, via `pg` directly since
`createdb`/`psql` weren't reachable from the shell running this session
either) and migrated with all 20 migrations, cleanly.

**A code-level guard was added, not just a documented convention** — a
name-only rule ("remember to use jamb_prep_test") is exactly the kind of
thing that already failed once. `assertSafeToTruncate`
(`packages/db/src/review-queue.fixtures.ts`) checks `current_database()`
before any test-cleanup `TRUNCATE` and throws unless the name contains
`test` or `CI` is set — the `CI` exemption matters because CI's own
disposable Postgres service is literally also named `jamb_prep`, so the
name alone can never distinguish safe from unsafe; only "is this a
throwaway container" can, and `CI` is the closest proxy available. Wired
into all three TRUNCATE call sites: the shared fixture's own
`truncateQueueWorld`, and the two files that TRUNCATE directly
(`reviewer-auth-repository.integration.test.ts`,
`apps/api/src/login-end-to-end.integration.test.ts`).

**Proven, not just asserted:** ran `packages/db`'s test suite with
`DATABASE_URL` deliberately pointed back at `jamb_prep` — every test that
reached a TRUNCATE failed loudly with the guard's own error message,
confirming it actually fires rather than being a no-op. Then verified
`jamb_prep`'s data survived that probe untouched (`users:1, reviewers:1,
items:60` — unchanged), since the guard throws before the TRUNCATE runs.
Then ran the full suite for real against `jamb_prep_test`
(`DATABASE_URL=postgres://jamb:jamb@localhost:5432/jamb_prep_test`):
`pnpm typecheck` (6/6 clean), `pnpm test` (925 tests, zero failures),
matching the same numbers as the last clean run before the incident.

CLAUDE.md gained the standing convention: local integration test runs use
`jamb_prep_test`, never the dev database's connection string.

**Next:** review the 12 `pending_review` items from the real batch run
through the reviewer workspace; whatever the user prioritises after that.

## Real batch run, remaining English + Biology objectives (2026-08-16)

Ran the 14 objectives left untouched in both low-risk subjects (every
English/Biology objective besides 281/313, which each already had a real
run) — `--count 10` each, sequentially, in the background:
Biology 314–320 (cell organelles, monohybrid inheritance, decomposers,
liver function, plant hormones, xylem/phloem, natural selection) and
English 282–288 (synonyms, idiomatic interpretation, diphthongs, word
stress, subject-verb agreement, prepositions, collocation).

**Results, verified against the database (not just CLI output):** 140/140
items requested were inserted — `approved_uncalibrated: 79, pending_review:
51, gate_failed: 11` for these 14 objectives, reconciling exactly against
the per-objective gate reports plus one pre-existing item whose status
predates this run. Total items in the database: 200 (60 before this run:
40 seed + 20 from the first English/Biology run, plus these 140). Combined
authoring+solve spend across all 14: **≈$0.47**, consistent with the
established ~$0.03–0.04 per 10-item batch.

**The key-skew finding from the first run is now well-evidenced, and more
precise than first written (see the correction above).** Across these 14
batches:

- **Biology skewed to a single letter, almost every time.** 6 of 7 Biology
  batches (314, 315, 316, 317, 318, 319) authored `A:10 B:0 C:0 D:0` before
  rebalancing — every one of that batch's 10 items had gpt-4.1 place the
  correct answer on option A. Only objective 320 came out closer to even
  (`A:3 B:3 C:3 D:1`).
- **English did the same thing, but not always onto letter A.** 3 of 7
  English batches (282, 283, 284) were `A:10/9 B:0 C:0 D:0/1`-shaped, but
  285 skewed onto **D** (`A:0 B:1 C:3 D:6`) and 286 skewed onto **B**
  (`A:1 B:9 C:0 D:0`). 287 and 288 were more mixed.
- **The real pattern: gpt-4.1 tends to cluster most or all of one
  authoring call's 10 items onto the *same* option letter, not
  specifically onto "A."** Something about generating 10 items in one
  response correlates their key placement — plausibly an artifact of how
  the model orders/writes each item's options internally, consistent
  across items produced in the same call. This is a materially stronger
  and different claim than "gpt-4.1 defaults to A," and only became clear
  with 14 more data points; a single batch (the first run) wasn't enough
  to tell "always A" apart from "always the same single letter."
  `permuteToRebalance` corrected every one of these to a roughly even
  split as designed — no defect ever reached the live bank — but this is
  a real, now well-supported operating characteristic of this model worth
  knowing before authoring larger batches.

**Open at close:** 51 more items landed in `pending_review` from this run
(101 total now pending across all objectives run so far), none reviewed
yet. No batch has been run yet for a calculation-bearing subject
(Mathematics, Physics, Chemistry) — plan §7.4's low-risk-first guidance has
been followed to the letter so far, but every subject besides English and
Biology remains fully unexercised against the OpenAI pipeline.

**Next:** review the growing `pending_review` backlog through the reviewer
workspace; decide whether to extend generation into a calculation subject
next or hold there; whatever the user prioritises.

## Staffing note: one reviewer per subject is not enough wherever second review triggers (2026-08-17)

Surfaced while the user was scoping a contracting plan (one subject-matter
teacher hired per subject) against how review assignment actually works.
`reviewer_subjects` + `isEligibleForReviewer`'s subject check
(`packages/shared/src/review-queue-policy.ts`) do exactly match a
one-reviewer-per-subject model for *ordinary* review. But
`isEligibleForReviewer` also excludes a reviewer from any item they've
already decided — "7.10's second opinion comes from a second *independent*
reviewer," per its own comment — and this exclusion has no override. Any
item that reaches `needs_second_review` (every `high` risk_tier item after
a first approval, and every item where the independent AI solve
disagreed, after a first approval) can only ever be finished by a
*different* reviewer already assigned to that same subject. A moderator's
escalation-resolution path is a separate mechanism (session 04's guard 5)
and does not substitute for this.

**Consequence: Mathematics, Physics, and Chemistry need at least two
reviewers each, not one.** `deriveRiskTier` (`packages/db/src/risk-tier.ts`)
tiers these three subjects `high` as whole categories regardless of
content, so *every* approved item in them will route to
`needs_second_review` and need a second person to clear it. English and
Biology can run on one primary reviewer each, but will still accumulate
disagreement-driven second-review items no one can clear without an
occasional backup — real in practice, not theoretical: one 10-item English
batch already produced 5 disagreement-flagged items in this session's own
runs.

Not yet a problem in the data (no item has had even a first decision made
yet, so nothing has reached `needs_second_review` in this database today)
but will become one the moment review actually starts on Math/Physics/
Chemistry content with only one reviewer assigned.

## Session 11 — the contributor brief board, Phase 1: text items (2026-08-17)

Plan 7.12: gap detection, brief creation, the open board, claiming,
structured authoring, submission into the ordinary review queue, and
contributor payment. **Scope split, agreed before starting:** the
diagram-request/illustration-ticket/illustrator-queue sub-flow is deferred
to a follow-up session — it needs file upload and object storage, both
completely greenfield in this codebase (confirmed by exploration: zero
existing upload code anywhere, no storage credentials in any `.env`), and
a new dependency for that needs its own sign-off separately from this
session's scope.

**Built:**

- `packages/shared`: `gap-detection-policy.ts` (`detectCoverageGaps`, tests
  first), `brief-policy.ts` (`isBriefClaimable`, `apportionBriefFeeKobo` —
  tests first, shown before implementing per this repo's standing rule),
  `brief-lifecycle.ts` (`BRIEF_STATUSES`, mirroring `item-lifecycle.ts`'s
  single-source-of-truth pattern), `brief-board-policy.ts` (`BriefSummary`,
  `CreateBriefInput`, `ContributedItemInput`, `BriefBoardService` — the wire
  contract `apps/api`'s brief routes need). `content-lead-policy.ts` gains
  `getGaps`/`createBrief` on `ContentLeadService`.
- Migration `0021_contributor_briefs`: `objectives.target_item_count`/
  `requires_human_authorship`; `briefs` table (`open`/`claimed`/`completed`,
  claim-consistency CHECK); `items.brief_id`; `reviewer_earnings.review_decision_id`
  relaxed to nullable with a new `brief_item_id` and a `num_nonnulls(...) = 1`
  consistency CHECK — a contributor fee has no `review_decisions` row to
  reference, so it's keyed to the approved item instead. Reversible; proven
  up/down/up on `jamb_prep_test`. `brief-lifecycle-vocabulary.test.ts`
  (sibling to `lifecycle-vocabulary.test.ts`) guards the new CHECK against
  drift from `BRIEF_STATUSES`.
- `packages/db/src/brief-repository.ts`: `loadObjectiveCoverage`/`getCoverageGaps`
  (pool-managed, optional client, matching `loadActiveQueueConfig`'s
  existing shape), `createBrief`/`claimBrief`/`submitContributedItem`
  (each takes a `reviewers.id` and resolves `users.id` via `loadReviewer`
  — see the new CLAUDE.md convention), `recordContributorFeeOnApproval`.
  `claimBrief` reuses `review-queue-repository.ts`'s `FOR UPDATE SKIP LOCKED`
  inside `withTransaction` pattern for the same reason: two contributors
  racing to claim one brief is the identical concurrency problem as two
  reviewers racing for one queue item. `insertGeneratedItem` (renamed
  nothing, but now genuinely shared) gained `contributorId`/`briefId` and
  a nullable `inferenceCostUsd` to serve both callers.
- `review-decision-repository.ts`'s `decideOnItem` gained the one hook this
  feature needed in existing code: when a decision lands a brief-linked
  item in an approved status, `recordContributorFeeOnApproval` runs in the
  same transaction as the reviewer's own earnings.
- `apps/api`: `GET /content-lead/gaps`, `POST /content-lead/briefs`
  (both `requireContentLead`); new `apps/api/src/routes/briefs.ts` —
  `GET /briefs`, `POST /briefs/:id/claim`, `POST /briefs/:id/submit`, all
  gated only on an active session, no role middleware (see the confirmed
  access decision below).
- `apps/admin`: `/briefs` (the open board, any session), `/briefs/[id]/author`
  (`ContributionForm.tsx` — the full item field set: stem, four options,
  distractor rationale per wrong option, explanation, method steps —
  wider than `InlineEditForm.tsx`, which doesn't cover rationale/method
  steps at all), `/content-lead/briefs` (gaps list + `CreateBriefForm.tsx`,
  gated exactly like `/content-lead`, including the same `enabled`-flag
  fix for the hooks-run-before-redirect bug). `difficultySpread`/
  `cognitiveLevels` are free-form JSON text inputs, matching the database's
  own JSONB flexibility rather than a bespoke structured picker not asked
  for. No new devDependencies.
- Verified against the real running stack, not just fakes: seeded a real
  coverage gap (Biology objective, `target_item_count` set), a real
  content-lead/contributor/second-reviewer account, and drove the actual
  HTTP round trip — login, `GET /content-lead/gaps`, `POST
  /content-lead/briefs`, `GET /briefs`, `POST /briefs/:id/claim`, `POST
  /briefs/:id/submit` — against the real `apps/api` dev server and real
  database. Separately confirmed the contributor's own `/review/next`
  serves them a *different* pending item, never their own submission.

**Decisions confirmed with the user before building:**

1. Brief-board access is any active reviewer-pool account, not gated to
   `role = 'contributor'` — matches how `isEligibleForReviewer` already
   ignores role everywhere else.
2. Contributor fee pays per item, at that item's approval, apportioned
   across `item_count` — not held until the whole brief completes.
3. Diagram/illustration sub-flow deferred to a follow-up session.

**A real bug caught by the tests, not assumed away:** the first version of
`brief-payment.integration.test.ts` assumed a contributed item needs only
one reviewer decision to reach `approved_uncalibrated`, and failed with
`needs_second_review` instead. The actual guard in `item-state-machine.ts`
is `item.riskTier !== 'low' || independentSolveVerdict === 'disagreed'` —
not `riskTier === 'high'` as a narrower reading would suggest — so
`not_generated` also always requires a second opinion. Fixed the test (and
a wrong code comment that had made the same assumption) rather than
loosening the assertion. This directly confirms and strengthens the
staffing note above: contributed items need the same two-reviewer coverage
as a high-risk generated item, not one.

**Verification:** `pnpm typecheck` (6/6), `pnpm lint` (clean), `pnpm test`
(993 tests, zero failures, run against `jamb_prep_test`) — plus the real
HTTP round trip above against `jamb_prep`.

**Open at close:**

- The diagram-request/illustration-ticket/illustrator-queue sub-flow (the
  rest of plan 7.12) is not built. Needs its own session: an upload
  mechanism, an object-storage decision (or a deliberate choice to defer
  real storage further), and a new dependency approved for whichever of
  those is chosen.
- No content-lead UI surfaces the `payment_batches`/`payment_batch_lines`
  a contributor's fee eventually lands in beyond what session 09 already
  built (`/content-lead/payment-runs` triggers a run; nothing new here
  reads a contributor's own earnings statement specifically).
- `apps/admin`'s new pages have no dedicated page-level redirect test
  (matching `app/content-lead/page.test.tsx`'s pattern) — component-level
  tests for `CreateBriefForm`/`ContributionForm` exist and pass, but the
  page-level "wrong role redirects away" behavior for `/content-lead/briefs`
  is asserted only by inspection of the identical, already-tested pattern
  it copies from `/content-lead`, not by its own test.

**Next:** the diagram/illustration follow-up session; or review the
growing `pending_review` backlog; or whatever the user prioritises.

## Session 12 — Mock CBT engine, Phase 1: timer, navigation, and persistence logic (2026-08-17)

`docs/claude-code-prompt-playbook.md`'s "Session 4" (this repo's canonical
12; see the session-order table) — the first work on the candidate-facing
track, after eleven sessions on the content machine. The playbook calls
this "the highest-risk component... the component that must never fail"
and asks for a proposed timer-persistence approach before coding; that
proposal, confirmed with the user, is now in CLAUDE.md's own "Mock CBT
engine" section rather than repeated here.

**Scope split, agreed before starting:** the playbook's prompt describes
building this directly in the mobile app (timer UI, palette, keyboard
shortcuts). `apps/mobile` is a genuinely empty Expo scaffold today — no
SQLite library, no navigation library, nothing past a placeholder screen
and a hand-rolled react-native stub its one existing test runs against —
and CLAUDE.md rule 7 already means almost none of this should be mobile-side
logic regardless. **This session builds and fully tests the logic and
persistence layer only.** The mobile-UI phase (new dependencies: a local
SQLite library, a navigation library) is a deliberate follow-up.

**Built:**

- `packages/shared`: `exam-timer.ts` (`computeSessionEndAt`,
  `computeEffectiveNow` — the monotonic clock-rollback ratchet,
  `computeRemainingSeconds`, `hasExpired`) and `mock-session-reducer.ts`
  (free navigation, independent `answered`/`flagged` booleans, idempotent
  `expire`) — both tests-first, shown before implementing.
- `packages/db`: `exam-config-repository.ts` (`loadExamConfigForUser` —
  the first code ever to read `exam_configs`/`exam_config_subject_rules`,
  written in migration 0006 and seeded since session 01 but never queried
  until now; resolves a real candidate's compulsory-plus-three-elective
  subjects by joining the config's rules against their
  `subject_combination_subjects`) and `session-repository.ts`
  (`startSession`/`recordAttempt` — both idempotent on the same
  conflict-then-lookup pattern `decideOnItem` established,
  `loadSessionForResume`, `scoreSession` composing the above with the
  existing, untouched `scoreExam`).
- **The release-gating scenario proven at the logic level**: a real
  Postgres integration test starts a session, records two answers,
  computes `endAt`/`lastObservedAt` "as of minute 70," discards all
  in-memory state, reloads purely from `loadSessionForResume`, and asserts
  both the recomputed remaining time and every prior answer survive
  intact — including a clock-rolled-back-after-relaunch case proving the
  ratchet holds. The mobile app doesn't exist yet to run this scenario for
  real, but the logic it will depend on is already proven against it.

**Two real, pre-existing gaps found and fixed while building this, neither
about this session's own new code:**

1. `packages/shared/src/scoring.ts` (session 03) had never been added to
   `packages/shared/src/index.ts`'s barrel export — nothing outside the
   package had ever needed it directly until `session-repository.ts` did.
   Fixed by adding `export * from './scoring'`.
2. `exam_configs`/`subject_combinations` are the same "referenced from,
   never pointed at" shape as the `payment_batches` gap from session 11 —
   `TRUNCATE subjects, users CASCADE` alone can't reach either, so a
   leftover row from one test file's run would collide with the next
   file's hardcoded unique value (`exam_year`+`version`, `course_name`).
   Fixed the same way: named explicitly in `review-queue.fixtures.ts`'s
   `TRUNCATED_TABLES`, verified by re-running the full existing suite
   before adding any new tests that depend on it.

**A real design decision made and recorded, not left implicit:**
`recordAttempt` has no field anywhere for a caller to supply `isCorrect` —
correctness is looked up from the item's actual key server-side on every
call, matching CLAUDE.md rule 5 exactly and closing off the possibility of
a client claiming a wrong answer was right.

**Verification:** `pnpm typecheck` (6/6), `pnpm lint` (clean), `pnpm test`
(1036 tests, zero failures, run against `jamb_prep_test`). No new
migration — every table this session reads or writes already existed.

**Open at close:**

- The mobile-UI phase itself: real Expo screens (timer display, question
  palette, keyboard shortcuts A–D and navigation keys, auto-submit),
  local SQLite persistence, and the sync layer that uploads queued
  attempts with their idempotency keys. Needs a local-storage library and
  a navigation library chosen deliberately, not defaulted into.
- `scoring.ts`'s rounding rule is still explicitly flagged (in its own
  README section, unchanged by this session) as "pending verification
  against a real UTME result slip" — worth resolving before this ever
  scores something a real candidate sees.
- No route/API layer yet for starting a session or submitting an attempt
  from outside `packages/db` directly — `apps/api` has no session/attempt
  endpoints, deliberately deferred until the mobile client actually needs
  to call them (adding routes with no real caller yet would be exactly the
  kind of unrequested surface this repo avoids building ahead of need).

**Next:** the mobile-UI follow-up session; or the diagram/illustration
follow-up from session 11; or review the growing `pending_review`
backlog; or whatever the user prioritises.

## Mobile-UI phase — wiring the Mock CBT engine into real Expo screens (2026-08-18)

Session 12's Phase 2, following its own recommendation: wire the already-built
and fully-tested timer/reducer/persistence logic into real Expo screens.
**Scope decision, agreed before starting:** a fully offline demo using a
small bundled fixture item set (4 subjects × 5 items, 10-minute timer),
not a synced one — `apps/api` still has no session/attempt endpoints
(deliberately deferred in session 12), and a real sync layer is a
substantial undertaking of its own. New dependencies approved:
`expo-sqlite` (local storage, over WatermelonDB — plan §8.2's "WatermelonDB
or Drift" is itself questionable, since Drift is a Flutter library,
inapplicable to this React Native stack) and `expo-router` (navigation,
Expo's current default for new projects).

**Built:** `src/lib/database.ts` (the only file touching SQL — an
append-only local table mirroring `attempts`' shape even locally, so it's
a natural fit for the eventual sync layer; correctness recomputed from
the fixture's own key, never trusted from a caller, the same discipline
`session-repository.ts` established server-side), `src/lib/demo-fixture.ts`
(the placeholder item set), `src/hooks/useMockSession.ts` (the
orchestrator, styled after `apps/admin`'s `useReviewFlow.ts` — owns
`applyMockSessionEvent`'s state, awaits each SQLite write before
dispatching, per rule 3), and four screens (`_layout`, `index`,
`mock-session`, `results`).

**A real architecture bug caught before it shipped, not after:**
`results.tsx` was originally going to call `useMockSession()` again to
read the computed score — but each screen calling a hook gets its own
independent instance (no shared provider exists in `apps/mobile` the way
`AuthProvider` is one in `apps/admin`), so the score computed on the exam
screen would never have been visible there. Fixed by passing only the
session id across navigation and having `results.tsx` re-derive the score
from the database directly — the one thing both screens actually share.

**The real finding this session: `pnpm typecheck` and the stub-based test
suite were both green throughout, yet the app could not bundle for Android
at all.** The original scaffold's `App.tsx` only ever imported three named
exports from `react-native` — nothing before this session ever exercised
`react-native`'s own barrel `index.js`, `expo`'s real entry chain, or what
`expo-router` pulls in, so none of this was ever caught. Verifying this
phase required actually running `npx expo export --platform android` (no
Android emulator/device was available in this environment to interact
with the UI directly — this bundling check is the ceiling of what could be
automated here; a real on-device force-close/resume walkthrough is still
owed and noted below). That command surfaced, in order:

1. **A Metro/pnpm resolution bug**, not a missing dependency: resolving
   `@jamb/shared`'s full barrel export (this phase's first real use of it)
   made Metro try to bundle `vite`'s own `module-runner.js` — nothing this
   app depends on. Generic "Expo monorepo" `metro.config.js` advice
   (`disableHierarchicalLookup` + explicit `nodeModulesPaths`) is written
   for npm/yarn's flat hoisting and doesn't, by itself, work for pnpm's
   symlinked `.pnpm` structure. Fixed by adding
   `resolver.unstable_enableSymlinks = true` alongside it.
2. **20+ individually "missing" packages** (`invariant`, `nullthrows`,
   `color`, `query-string`'s own transitive chain, and more) that were
   never actually missing — confirmed by reading `react-native`'s own
   `package.json` directly, which genuinely declares every one of them.
   `disableHierarchicalLookup` (needed for finding #1) meant Metro could
   only find them if hoisted somewhere its explicit `nodeModulesPaths`
   actually looked. A narrowly-scoped `publicHoistPattern` was tried first
   and worked, one round at a time, until the chain reached into an
   entirely unrelated feature surface (`@expo-google-fonts/material-symbols`,
   a font asset for `expo-router`'s native-tabs icon feature, which this
   app doesn't use at all) with no bounded end visible. **Escalated, with
   the user's explicit go-ahead, to `shamefullyHoist: true`** in
   `pnpm-workspace.yaml` — resolved the entire remaining chain in one
   pass. This setting lives in `pnpm-workspace.yaml` as camelCase in this
   pnpm major version, not `.npmrc`'s `shamefully-hoist` (confirmed: `pnpm
   config get shamefully-hoist` returned `undefined` until moved there).
3. **Expo Router treats every file under its routes directory as a route
   candidate, including test files.** The first version of
   `screens.test.ts` lived inside `src/app/` (colocated with source, this
   repo's normal convention) and got swept into the bundle, failing on a
   devDependency (`vitest`'s own `expect-type`) never meant to ship.
   Fixed by moving tests to `src/__tests__/` — the one deliberate
   exception to "tests colocated with source" in this repo, forced by
   Expo Router's own file-based routing.

**Verification:** `pnpm typecheck` (6/6), `pnpm lint` (clean, after adding
a `**/*.config.js` override for `@typescript-eslint/no-require-imports` —
Metro loads its config via CJS `require()` directly, not an ESM-aware
bundler), `pnpm test` (1042 tests, zero failures). **`npx expo export
--platform android` succeeds for real** — 1284 modules resolved, a genuine
2.8MB Hermes bytecode bundle produced. This is real evidence beyond `tsc`
that the app's entire dependency graph — including everything this phase
added — actually bundles for Android.

**Open at close:**

- **A real on-device walkthrough is still owed**, not performed by this
  session: launch in Expo Go on an emulator/device, start a demo mock
  session, answer a few items, flag one, force-close mid-session,
  relaunch, and confirm it resumes with correct remaining time and every
  answer intact. The Metro bundle-export check proves the app *builds*;
  it does not prove the UI renders correctly or that SQLite reads/writes
  behave as designed on a real device. This is the actual point of the
  whole phase and remains unverified in the sense CLAUDE.md's release-gating
  test demands.
- The sync layer (real subject packs, uploaded attempts, authoritative
  server rescoring, `apps/api` session/attempt routes) remains a
  deliberate, separate follow-up — unchanged from session 12's own framing.
- `shamefullyHoist: true` is a real, repo-wide change to how every
  package's dependencies resolve, not scoped to `apps/mobile` alone —
  worth knowing if a future session hits a surprising resolution result
  anywhere else in the monorepo; this is the likely cause to check first.

**Next:** a real on-device verification session; then the sync layer, or
the diagram/illustration follow-up from session 11, or review the growing
`pending_review` backlog — whatever the user prioritises.

## Diagram request / illustration ticket / illustrator queue (2026-08-18)

The sub-flow deferred at the top of session 11: plan 7.12 steps 4-5,
closing the brief board's own "DONE WHEN" — a brief created from a gap,
claimed, authored, **illustrated**, **reviewed** and paid, end to end.

**Storage decision, confirmed with the user before writing code:** no new
external service. The contributor's reference photo of a hand sketch is
`bytea`; the illustrator's finished asset is an SVG — plain text/XML, not
binary at all — so `TEXT`. `multer` (memory storage) is the one new
dependency, added to `apps/api` only, for parsing the one multipart route.
Real S3-compatible storage stays available as a later migration if volume
ever demands it.

**A real finding from research, not an assumption, that shaped the whole
design:** whether a specific item needs a diagram is not knowable in
advance from the objective or the brief. `objectives.requires_human_authorship`
is one undifferentiated boolean covering three different reasons
(diagram-dependent, reading-text, policy/current-affairs) — confirmed by
reading the 0021 migration and every consumer of that column. A
contributor only discovers "this item needs a diagram" while authoring
that specific item. So the diagram-request branch lives inside the
per-item authoring step (`ContributionForm.tsx`), never as a brief-level
property, and a ticket is created per item, not per brief.

**Illustrators are not a new role.** Matching session 11's "one pool, no
role wall" decision, `claimTicket`/`completeTicket` accept any active
reviewer-pool account — no `illustrator` value was added to `PANEL_ROLES`.

**Built:**

- `packages/db/migrations/0022_illustration_tickets`: one new table,
  `open`/`claimed`/`completed` status mirroring `brief-lifecycle.ts`'s
  pattern exactly, a claim-consistency CHECK and a completion-consistency
  CHECK (`num_nulls(svg_asset, alt_text, completed_at) IN (0, 3)` — all
  three arrive together or not at all). `item_id UNIQUE` — one ticket per
  item, matching "the illustrator produces THE asset," singular. Proven
  reversible (up/down/up) against `jamb_prep_test`.
- `packages/shared`: `illustration-lifecycle.ts`
  (`ILLUSTRATION_TICKET_STATUSES`, drift-tested against the migration the
  same way `brief-lifecycle-vocabulary.test.ts` already does),
  `illustration-ticket-policy.ts` (`isIllustrationTicketClaimable`, tests
  first, mirroring `isBriefClaimable`). `brief-board-policy.ts` gains
  `RequestDiagramInput`, `IllustrationTicketSummary`,
  `CompleteIllustrationInput`, `SketchPhotoUpload` (bytes typed as
  `Uint8Array`, not Node's `Buffer` — this package is imported by
  `apps/mobile`'s React Native runtime too, so no Node-only global belongs
  in it) and `IllustrationBoardService`. `ContributedItemInput` gains
  `diagramRequest: RequestDiagramInput | null`. `ReviewQueueItem` gains
  `diagram: { svgMarkup; altText } | null` — required, not optional, so
  every existing construction site had to be touched explicitly rather
  than silently defaulting, the same "column existing is not a column
  being written" discipline session 06 already learned the hard way.
- `packages/db`: new `illustration-repository.ts` — `requestDiagram`
  (called from inside `submitContributedItem`'s own transaction),
  `listOpenTickets`, `claimTicket` (`FOR UPDATE SKIP LOCKED`, identical
  concurrency shape to `claimBrief`), `completeTicket` (calls the
  **existing, unmodified** `promoteGeneratedItem` — the same
  `gates_passed` transition a non-diagram item already gets, just fired
  later), `loadSketchPhoto`. `submitContributedItem` gains a branch: a
  `diagramRequest`-bearing draft is inserted but left in `generated`
  status instead of being promoted immediately — brief-completion
  counting still fires regardless, since the contributor's authoring work
  is done either way. `review-queue-repository.ts`'s item-serving query
  gains a `LEFT JOIN illustration_tickets ... AND status = 'completed'`.
- `apps/api`: `routes/briefs.ts` gains `POST /:id/submit-with-diagram`
  (multer, memory storage, 10MB limit) — the client sends the whole item
  as one `itemJson` form field (JSON-serialized) alongside the file, so
  the existing `parseContributedItemInput` validates it unchanged rather
  than forking validation logic against flattened form fields. The
  existing JSON `/submit` route now 400s if `diagramRequest` is set
  (nowhere for a photo to travel in JSON). New `routes/illustration-tickets.ts`:
  list/claim/complete plus a `GET /:id/sketch-photo` that streams the
  stored bytes back with the stored content type. `app.ts`'s error
  middleware gains a `MulterError` → 400 mapping, the same one-place
  treatment `ReviewerNotActiveError` already gets.
- `apps/admin`: `ContributionForm.tsx` gains a "this item needs a diagram"
  checkbox revealing a figure-description field and a photo file input;
  branches its submit call between the existing JSON path and a new
  multipart path. New `/illustration-tickets` (list + claim, mirroring
  `/briefs` closely) and `/illustration-tickets/[id]` (the sketch photo,
  fetched as an authenticated blob and shown via `URL.createObjectURL` —
  a bearer-token route can't be a plain `<img src>`; an SVG/alt-text form
  accepting either pasted markup or an uploaded `.svg` file read via
  `File.text()`). `SolveStep.tsx`/`DecideStep.tsx` render a completed
  diagram via `svg-data-uri.ts`'s `svgToImageSrc` — an `<img src="data:image/svg+xml,...">`,
  deliberately never an inline `<svg>`/`dangerouslySetInnerHTML`, since a
  browser never executes a `<script>` embedded in an `<img>`-loaded SVG
  the way it can in an inline one. Percent-encoding (`encodeURIComponent`),
  not base64/`btoa` — `btoa` only handles Latin-1 and throws on a
  non-Latin-1 character that could appear in a label or alt text.

**Verification:** tests written first for both new `packages/shared` pure
logic modules. Migration proven reversible (up/down/up). A full
integration test in `illustration-repository.integration.test.ts` walks
the plan's own "DONE WHEN" end to end against a real database: brief
created, claimed, authored with a diagram request (item stays `generated`,
not servable), illustrated (ticket claimed and completed, item promoted to
`pending_review`, diagram now present on the served `ReviewQueueItem`),
reviewed by two independent reviewers (`not_generated` risk_tier still
always triggers `requiresSecondOpinion`, same as any contributed item) to
`approved_uncalibrated`, and the contributor's fee recorded exactly as it
already is for a text-only item — no new code needed for that step, since
`decideOnItem` already keys the fee path on `item.brief_id`, not on
whether the item needed a diagram. `pnpm typecheck` (6/6), `pnpm lint`
(clean), `pnpm test` (1080 tests, zero failures, run against
`jamb_prep_test` — never the dev database).

**Open at close:** the illustrator-queue and ticket-detail admin pages are
untested against a running Next.js dev server (component tests only, per
this repo's existing `apps/admin` testing ceiling); a real illustrator
would need a vector editor to produce the SVG externally before pasting or
uploading it here, which is outside this session's scope to simulate. The
sync layer and a real on-device mobile walkthrough remain open from prior
sessions, unchanged.

**Next:** whatever the user prioritises — the sync layer, a real
on-device mobile walkthrough, or reviewing the growing `pending_review`
backlog.

## Progress sync: candidate auth + attempt/session upload (2026-08-19)

Plan §8.3's device-to-server half — closing the gap the Mobile-UI phase's
own entry named as still open. **Scope confirmed with the user up front,
across two real forks:** progress sync only, not full content-pack sync
(signed bundles, manifests, entitlements — its own later session); and
candidate auth as lightweight phone-based identity, not a hardened
password/OTP story (both explicitly proportionate for now, not a public
launch — see CLAUDE.md's new "Progress sync" section for the full
reasoning behind each).

**The load-bearing finding research surfaced before any code was
written:** candidates could not authenticate at all. `users` has no
password column, and `session-tokens.ts`'s payload is hard-typed to a
reviewer's role. `session-repository.ts`'s `startSession`/`recordAttempt`/
`endSession`/`loadSessionForResume`/`scoreSession` were already fully
built, idempotent and exported since session 12 — this session is almost
entirely a thin, correctly-authenticated route layer around functions
that already existed, plus the mobile-side queue that had never been
written.

**Built:**

- `packages/db`: `candidate-tokens.ts` (HMAC-SHA256, mirroring
  `session-tokens.ts` exactly with a `{ userId }` payload — own
  `@jamb/db/candidate-tokens` export subpath, dependency-free), tests
  first. `candidate-repository.ts`'s `findOrCreateCandidate`, idempotent
  on `phone` via the same conflict-then-lookup pattern `startSession`/
  `recordAttempt` already use.
- `packages/shared`: `sync-ids.ts`'s `generateSyncId` (injected-random
  v4-shaped UUID, tests first), `candidate-sync-policy.ts` (wire types,
  `CandidateSyncService`, and `buildAttemptUploadPayloads` — the pure
  mapper deriving `secondsTaken` from event timestamps since the mobile
  app has no per-question stopwatch, tests first).
- `apps/api`: `candidate-identity.ts` mirrors `reviewer-identity.ts`
  (`resolveCandidateId`, its own `CANDIDATE_SESSION_SECRET`). New
  `routes/candidate.ts`: `/register` (no auth — the entry point itself,
  signs its own token like `auth.ts`'s `/login` does), `/sessions`,
  `/sessions/:id/attempts`, `/sessions/:id/end` (bundles `endSession`+
  `scoreSession` into one response), `/sessions/:clientSessionId/resume`.
  `index.ts`'s wiring adds an explicit ownership check on resume
  (`resumed.userId !== candidateUserId` → 404) since
  `loadSessionForResume` itself has no notion of "whose session" to check
  against — the one place a mismatched token could otherwise read another
  candidate's session.
- `apps/mobile`: `database.ts` gains `local_candidate` (singleton:
  userId/token/deviceId), `local_sessions` gains `client_session_id`/
  `exam_config_id`/`mode`/`server_session_id`/`sync_state`,
  `local_attempts` gains `idempotency_key` — added directly to the
  `CREATE TABLE IF NOT EXISTS` statements rather than an `ALTER TABLE`
  migration, since no real installed user's data exists yet to preserve
  across an upgrade. New `candidate-api-client.ts` (fetch,
  `EXPO_PUBLIC_API_BASE_URL`), `sync.ts` (`ensureRegistered`,
  `syncPendingSessions` — retries a session's whole upload sequence from
  the top on every call, relying on server-side idempotency rather than
  tracking partial progress), a new optional `register.tsx` screen. Real
  behavioural tests for `sync.ts` (register-once, full upload, and
  fails-without-throwing paths) via `vi.mock` — the first real behavioural
  test this app has had; every prior mobile test only checked "imports
  cleanly."

**Verification:** tests first for every new `packages/shared`/
`packages/db` pure/token module. `candidate-repository.integration.test.ts`
proves registration idempotency and a full register→start→record→end→score
path against a real database, seeded the same way session 12's own
`exam-session.fixtures.ts` already does. `apps/api` route tests cover
auth-missing/malformed-input/happy-path for all five routes plus the
register→token→authenticated-request round trip. `pnpm typecheck` (6/6),
`pnpm lint` (clean), `pnpm test` (1098 tests, zero failures, against
`jamb_prep_test`). `npx expo export --platform android` succeeds (1289
modules, a real 2.8MB Hermes bundle) — this app has needed that real
check before to catch what `tsc`/Vitest couldn't see.

**Open at close:** syncing today's demo mock session will fail cleanly
server-side (fictional item ids, `DEMO_EXAM_CONFIG_ID = 0`) — a disclosed,
deliberate limitation, not a bug; real content sync is what closes it.
Registration UI is minimal (one form, no validation beyond non-empty
fields) since it's optional and never gates the exam itself. A real
on-device walkthrough (including registering, syncing, and confirming a
score actually reaches the server) remains unperformed, same as every
prior mobile phase — no emulator/device in this environment.

**Next:** real content sync (the other half of plan §8.3), a real
on-device walkthrough, the diagram/illustration follow-up from session 11
(PR #19, still open as of this entry), or reviewing the growing
`pending_review` backlog — whatever the user prioritises.

## Real content sync: subject packs, server to device (2026-08-19)

Plan §8.3's other half — closing the gap progress sync's own entry named
as still open. Both PR #19 (illustration tickets) and PR #20 (progress
sync) merged to `main` first; this branch was cut from the resulting
`main`.

**Scoped down from the plan's own vision on purpose, and said so up
front:** §8.2/§8.3/§11 describe Redis, S3+CDN, OTP auth, a payments
gateway, and device-bound DRM encryption — none of which this session
builds. Confirmed with the user as its own scope fork (build the sync
mechanism only, vs. also build a real Practice screen that uses it) — the
user chose to build the screen too, matching every prior session's
pattern of shipping something end-to-end rather than plumbing alone.

**Two real findings from direct database inspection, before any code was
written, that reshaped the plan:**
1. A live count of the dev database found only 94 approved items total —
   52 Biology, 42 English, **zero** in Chemistry/Mathematics/Physics
   (every row there is still `generated`, never reviewed). A full
   4-subject Mock blueprint cannot be assembled from real content yet.
2. `subject_combinations` has zero rows, and every `users` row is a
   reviewer/contributor identity — no real candidate exists, and
   `loadExamConfigForUser` would throw for one today regardless of content.

Given both, this session targets **Practice mode** (plan §6.1: one
subject, immediate feedback, no timer/blueprint), not Mock — the existing
Mock CBT demo stays exactly as it was, untouched.

**A real security flaw caught and removed during implementation, not
shipped.** The original design signed each pack with HMAC for the mobile
client to verify — realized mid-build that HMAC is symmetric, so a
client-side verifier needs the same secret embedded in the app bundle,
which is not an integrity check at all (anyone can extract it and forge a
pack as easily as the server signs one). Deleted the signing module
entirely rather than ship it; the honest integrity story is HTTPS
transport plus an authenticated download, stated as what it is. See
CLAUDE.md's "Content sync" section for the full reasoning.

**A second real gap, found while wiring Practice's own sync path:**
`scoreSession` unconditionally required the same missing
`subject_combination_id`, so a real Practice session would hit the
identical wall the Mock demo already does. Fixed by making `endSession`
return the session's own `mode` and only scoring `mock` sessions —
`practice` sessions have no aggregate score to compute server-side for a
single subject, and get `null` back instead.

**Built:**

- `packages/shared`: `content-pack-policy.ts` — wire types,
  `ContentPackService`, and `computePackVersion` (tests first): a
  deterministic fingerprint over sorted `itemId:version` pairs, not a
  cryptographic hash (Hermes has no `node:crypto`) and not a manually
  incremented counter (changes automatically on any add/remove/edit, no
  call site has to remember to bump anything).
- `packages/db`: `content-pack-repository.ts` — `listAvailableSubjectPacks`
  (the manifest) and `loadSubjectPack` (full item content, key included —
  a practising candidate is not adversarial the way a reviewer being
  scored is), reusing `APPROVED_STATUSES` and the same
  `LEFT JOIN illustration_tickets ... AND status = 'completed'` pattern
  `review-queue-repository.ts` already established for a completed
  diagram. `exam-config-repository.ts` gains `loadActiveExamConfigId` — no
  candidate/blueprint resolution, just the active `exam_configs.id`, which
  is what lets a Practice session (no subject_combination) still satisfy
  `sessions.exam_config_id`'s `NOT NULL` foreign key.
  `session-repository.ts`'s `endSession` now `RETURNING mode`.
- `apps/api`: `routes/content-packs.ts`, mounted at `/candidate` alongside
  `routes/candidate.ts` (Express already stacks several routers on one
  prefix — `/review` has four) — `GET /content-packs` (manifest, now
  including `activeExamConfigId`) and `GET /content-packs/:subjectId`.
- `apps/mobile`: `database.ts` gains `local_items`/`local_item_options`/
  `local_content_versions`/`local_exam_config`, added directly to the
  `CREATE TABLE` statements as before. `recordLocalProgressEvent` no
  longer calls `findDemoItem` internally — the caller now supplies
  `subjectId`/`isCorrect`, so the same table serves both Mock
  (`useMockSession.ts`, still against `demo-fixture.ts`) and the new
  Practice mode (`usePractice.ts`, against real downloaded content)
  without the storage layer knowing which source is in play. New
  `content-pack-api-client.ts`, `content-sync.ts` (`downloadAvailablePacks`
  — per-subject best-effort, a version match skips the redownload, a
  version change replaces the subject's items wholesale, never a merge),
  `usePractice.ts` (no timer, no palette — genuinely simpler than the Mock
  engine, matching plan 6.1), and two new screens (`practice.tsx` subject
  picker, `practice-session.tsx` item-by-item practice).

**Verification:** tests first for `computePackVersion`.
`content-pack-repository.integration.test.ts` and
`exam-config-repository.integration.test.ts` against a real database
(reusing `review-queue.fixtures.ts`'s `seedQueueWorld`/`insertQueueItem`),
covering the manifest, item content, diagram inclusion, and that the
version changes on every add/edit/retire. `apps/api` route tests for both
new endpoints plus the practice-mode-returns-null case on `/end`.
`apps/mobile`: real behavioural tests for `content-sync.ts` via `vi.mock`
(download-if-changed, skip-if-unchanged, one-subject-failing-does-not-stop-others,
manifest-fetch-failure-does-not-throw) — the second real behavioural test
suite this app has had, after progress sync's `sync.test.ts`. `pnpm typecheck`
(6/6), `pnpm lint` (clean), `pnpm test` (1173 tests, zero failures, against
`jamb_prep_test`). `npx expo export --platform android` succeeds (1297
modules, a real 2.9MB Hermes bundle).

**Open at close:** a real Mock session for a real candidate still needs
`subject_combinations` seeded and a subject-selection/onboarding step —
neither exists, and neither is a sync problem. Chemistry, Mathematics and
Physics need real approved content before a real 4-subject Mock is
assemblable at all. Real client-verifiable pack signing (asymmetric keys)
and device-bound encryption-at-rest remain deliberately unbuilt. A real
on-device walkthrough (including a real Practice session and a real
content download) remains unperformed, same as every prior mobile phase —
no emulator/device in this environment.

**Next:** subject-combination seeding plus a real onboarding step (what
would actually unlock Mock mode for a real candidate), more content
generation for Chemistry/Mathematics/Physics, a real on-device
walkthrough, or reviewing the growing `pending_review` backlog — whatever
the user prioritises.

## Subject-combination seeding + a real onboarding step (2026-08-19)

Closes the structural gap content sync's own entry named as the actual
blocker to Mock mode — not more sync work, but the missing piece that
lets a real candidate have a real four-subject blueprint at all.
Recommended over generating more content for the empty subjects: content
generation would just grow an already-outpacing-review backlog without
unlocking anything sooner, while this is bounded, purely technical work
with no dependency on reviewer throughput.

**Seed data uses only the 5 subjects already seeded**, confirmed by a
live database read before writing any code — no subject invented to make
a combination "work." Six real, standard JAMB course names across two
real elective sets (Medicine/Pharmacy/Nursing on English+Biology+Chemistry+Physics;
Computer Science/Electrical Electronics Engineering/Mechanical Engineering
on English+Mathematics+Physics+Chemistry). **This does not make any
combination content-complete** — every one still needs at least one
elective subject with zero approved items today. That gap is unaffected
on purpose: this closes the structural prerequisite only, which is what
lets Mock mode start working automatically once enough subjects have
approved content, with no further onboarding/sync code needed then.

**Built:**

- `packages/db`: `seed.ts` gains `seedSubjectCombinations()` (idempotent
  upserts, the same `ON CONFLICT ... DO UPDATE` style every other seed
  function in that file already uses), called from `main()` alongside the
  existing `seed2026ExamConfig()`. New `subject-combination-repository.ts`:
  `listSubjectCombinations` (the picker's data) and
  `setCandidateSubjectCombination` (freely reassignable, no "already
  chosen" guard — a candidate changing their mind before ever sitting a
  real exam isn't a scenario worth defending against here).
- `packages/shared`: `subject-combination-policy.ts` — wire types and
  `SubjectCombinationService`, the same declared-here-for-both-sides
  pattern every other candidate feature already uses.
- `apps/api`: `routes/subject-combinations.ts`, mounted at `/candidate`
  alongside every other candidate route — `GET /subject-combinations`
  (the picker) and `POST /subject-combination`. An unknown combination id
  propagates as a plain 500 via `next(error)`, deliberately not given the
  one-place `app.ts` treatment `ReviewerNotActiveError`/`MulterError` get
  — those two are genuine cross-cutting concerns across every route of
  their kind; a single-route domain error doesn't earn that treatment
  just because a 400 would read nicer, matching how
  `BriefNotClaimableError`/`IllustrationTicketNotClaimableError` already
  behave identically.
- `apps/mobile`: `register.tsx`'s success path now continues straight to
  a new `choose-course.tsx` (plan 6.1: "intended course selection,
  automatic derivation of the four-subject combination") instead of
  returning home. `local_candidate` gains nullable
  `subject_combination_id`/`course_name`, denormalized locally purely for
  display ("your course: X" on Home) — the server's
  `users.subject_combination_id` stays the one authoritative copy.
  `index.tsx` now shows "Register" / "Choose your course" / "Your course:
  X" depending on what's actually known locally. New
  `subject-combination-api-client.ts`.

**Verification:** `subject-combination-repository.integration.test.ts`
against a real database (`review-queue.fixtures.ts`'s `seedQueueWorld`,
same as every other content-facing integration test in this package),
covering the manifest shape, a successful assignment, free reassignment,
and the not-found error. `apps/api` route tests for both endpoints,
including the not-found-propagates-as-500 case. Ran `seed.ts` for real
against `jamb_prep_test` and confirmed via direct query: 6 combinations,
correct subjects and roles, unchanged row count on a second run (proving
the upserts are genuinely idempotent, not just idempotent-looking).
`pnpm typecheck` (6/6), `pnpm lint` (clean), `pnpm test` (1187 tests,
zero failures, against `jamb_prep_test`). `npx expo export --platform
android` succeeds (1300 modules, a real Hermes bundle).

**Open at close:** every seeded combination is still missing at least one
elective subject's approved content — Mock mode remains unusable for a
real candidate until Chemistry, Mathematics and/or Physics get real
reviewed items, unchanged from content sync's own disclosed gap. A real
on-device walkthrough (including a real registration → course-selection →
practice flow) remains unperformed, same as every prior mobile phase.

**Next:** more content generation for Chemistry/Mathematics/Physics (now
that the structural blueprint exists to actually use it), a real
on-device walkthrough, or reviewing the growing `pending_review` backlog
— whatever the user prioritises.

## Real batch run: Chemistry, Mathematics, Physics (2026-08-19)

The first real `tools/item-gen` batches against the three subjects that
have had zero approved content since the project began — all 8 existing
objectives per subject (the same syllabus paths `docs/jamb-seed-items.json`
already seeded), 10 items each, 24 objectives total. ~$1.05 total spend.

| Subject | requested | → `pending_review` | `gate_failed` | other |
| --- | --- | --- | --- | --- |
| Chemistry | 80 | 63 | 17 | — |
| Mathematics | 80 | 56 | 14 | 10 (objective 295, see below) |
| Physics | 80 | 69 | 11 | — |

Every item landed at `risk_tier: 'high'` without exception — expected,
since `deriveRiskTier` (`packages/db/src/risk-tier.ts`) already treats
Mathematics/Physics/Chemistry as high risk as a category regardless of
whether a given item contains a calculation. None auto-gated; all 188
successful items need two independent reviewers each
(`requiresSecondOpinion`'s `risk_tier !== 'low'` guard) before they can
reach a candidate.

**Two real findings, not just a clean cost/count report:**

1. **`duplicate_option_text` was the dominant `gate_failed` reason across
   all three subjects** — a real, recurring tendency in gpt-4.1's option
   generation for these subjects specifically, distinct from the
   English/Biology batches' "clusters the key onto one letter" finding.
   One Chemistry objective (307) lost all 10/10 items to it in a single
   run. Worth watching across future batches; if this rate holds, the
   gate is doing real, load-bearing work here, not catching an edge case.
2. **Mathematics objective 295 (`mth-sta-0012`, "Determine an unknown
   value given the mean of a data set") produced zero items from a
   10-item request, and it's not accounted for as `gate_failed` either** —
   the run's own summary line shows `0 auto-gated, 0 to human review, 0
   gate-failed, 0 discarded before insert` despite a real $0.0356 charged
   for the authoring + solve calls. Every other objective's three
   counters summed cleanly to 10; this one didn't. Not yet root-caused —
   the raw gate-report JSON is on disk
   (`generated-items-raw/2026-08-18T22-39-25-371Z-objective-295-gate-report.json`)
   for whoever looks at it next. Flagged here rather than silently
   absorbed into "24 objectives ran fine."

Several objectives also had unusually high independent-solve disagreement
rates (Mathematics 289: 6/10, Physics 299: 6/10) — a real signal, not
noise, that calculation-heavy content from this model needs the scrutiny
the review queue already gives disagreed items priority for (plan 7.9).

**Open at close:** this is content, not code — nothing here needed a
migration, a route, or a test. The 188 new `pending_review` items now sit
on top of the pre-existing English/Biology backlog, still waiting on
reviewer staffing for these three subjects specifically, which remains
entirely the user's own task. Objective 295's silent zero-output run is
unexplained and could recur on a future batch.

**Next:** staff reviewers for Chemistry/Mathematics/Physics (the actual
throughput bottleneck now, not more generation or more code), investigate
objective 295's gate report, a real on-device walkthrough, or reviewing
the growing `pending_review` backlog — whatever the user prioritises.

## Real device testing, then a move to hosted Postgres (2026-08-20 to 2026-09-16)

On-device testing (Android, via a real EAS development build after the
public Expo Go app's Android/iOS SDK support diverged from this
project's — see below) surfaced a real bug and led to migrating the dev
database from local Postgres to a hosted Supabase project.

**A real concurrency bug, not an Expo Go/SDK issue.** "Force-close a mock
session mid-exam and resume" (this repo's own release-gating scenario)
produced a genuine `NativeDatabase.prepareAsync` /
`NullPointerException` on Android. Root cause: `apps/mobile/src/lib/database.ts`'s
`getDb()` cached the *resolved* connection behind a `let db = null; if
(!db) { ... }` guard — check-then-open, not atomic. A cold start fires
several `getDb()`-touching calls concurrently by design (`_layout.tsx`'s
`syncPendingSessions`/`downloadAvailablePacks`, plus whatever screen is
current), so multiple callers could all see "not open yet," each open
their own native connection, and stomp the shared variable. Fixed by
caching the in-flight *promise* instead (every concurrent caller now
awaits the same open+init), with a `catch` that clears the cached promise
on failure so a transient open error doesn't reject every future call
forever. `database.test.ts` is a real regression test — confirmed by
temporarily reverting the fix, which reproduces 2 opens against a
concurrent pair of calls instead of 1.

**Separately, `demo-fixture.ts`'s 20 placeholder items were replaced with
genuinely UTME-difficulty questions** (multi-step algebra, log/percentage-
profit/kinematics calculations, vocabulary-in-context and grammar-inversion
traps, application/discrimination biology questions) after on-device
testing flagged the originals as too simple — they were single-fact-recall
level, fine for proving the runtime mechanics work but not representative
of the real exam. Item ids, subject grouping and the 5-per-subject blueprint
are unchanged; only the content is.

**Local dev data moved to a hosted Supabase Postgres project** — motivated
by wanting real persisted data reachable beyond this one machine, not by
any problem with local Postgres itself. `packages/db/.env`'s `DATABASE_URL`
now points there; local Postgres is untouched and still serves as the
`jamb_prep_test` / CI database exclusively (nothing about the test suite
changed). Three real, non-obvious findings from actually doing this migration:

1. **Node's `--env-file` never overrides an already-set environment
   variable.** A stale Windows User-level `DATABASE_URL` (pointed at local
   Postgres, left over from earlier ad-hoc tooling use) silently shadowed
   `packages/db/.env` for every `node --env-file=... ` invocation this
   whole session — including, in hindsight, likely the very first
   Supabase connectivity attempts, which is why they failed with a
   confusing "server does not support SSL" error (local Postgres has no
   SSL listener) rather than a clean network-reachability error. It never
   surfaced before because the ambient value and `.env`'s value happened
   to be identical until this session. Removed the User-level variable;
   any command in this same already-running shell session still needed an
   explicit override, since removing a registry-level env var doesn't
   retroactively affect an already-running process's own inherited copy.
2. **Supabase's "Direct connection" host is IPv6-only without the paid
   IPv4 add-on**, and this network has no outbound IPv6 route at all
   (confirmed via `Get-NetRoute -AddressFamily IPv6`). The fix is the
   **Session pooler** connection string, not the Transaction pooler on
   port 6543 — this app holds one long-lived connection pool and uses
   `SELECT ... FOR UPDATE` in a few places (the review-claim flow), which
   doesn't mix well with PgBouncer transaction-mode pooling; the Session
   pooler stays session-like. `client.ts` gained an explicit `PGSSL=true`
   opt-in (never inferred from the connection string's host) since local
   Postgres has no SSL listener at all.
3. **Supabase's managed `postgres` role is not a true superuser.**
   `pg_restore --disable-triggers` (needed to bypass FK-enforcement
   triggers during a data-only restore) requires superuser to toggle
   system triggers, and every `ALTER TABLE ... DISABLE/ENABLE TRIGGER
   ALL` failed with "permission denied" — 74 errors, all ignorable in
   practice. The restore still succeeded completely (verified row-for-row
   against local counts across every table, including
   `item_state_transitions`: 415, `review_decisions`: 11,
   `reviewer_earnings`: 11) because the migrations already created tables
   in FK-dependency order, and `pg_dump`/`pg_restore` preserve that same
   order for a data-only dump by default — disabling the triggers was
   never actually load-bearing here.

Moving `users`/`reviewers` data (real names, phone numbers) to a
third-party host is a real decision, not a default — surfaced explicitly
and confirmed before the restore ran, rather than bundled silently into
"move the database."

## Objective 295's silent zero-output run, root-caused and fixed (2026-09-17)

The prior entry flagged objective 295's `0 auto-gated, 0 to human review,
0 gate-failed, 0 discarded` result — a real $0.0356 charged, nothing to
show for it — as unexplained. It also misdescribed the objective itself
("determine an unknown value given the mean of a data set"); the database
says otherwise, and that description should not have been trusted without
checking it — objective 295 is actually "Simplify expressions involving
the laws of indices," and the model's authored content was correctly
on-topic the whole time.

**Root cause:** the model wrote a LaTeX-style expression inside an
explanation field — `\(5^2 × 5^{10}\)`. `\(`/`\)` are not valid JSON
escape sequences, so `JSON.parse` failed for the *entire* ten-item
response. `parseAuthoringResponse`'s catch-all fallback
(`tools/item-gen/src/parse-authoring-response.ts`) returns `{ drafts: [],
discardedCount: 0 }` for any parse failure, whether the response was
genuine prose or, as here, ten well-formed items sunk by two stray
characters — indistinguishable from "nothing was there," and so nothing
downstream ever counted the loss. Reproduced directly against the actual
captured raw response before touching any code, confirming the exact
failure (`Bad escaped character in JSON at position 9816`) and that it
really was the sole defect — no other invalid escapes in the response,
and no other malformation.

**Fix:** `parseAuthoringResponse`/`parseSolveResponse` retry once with a
narrow repair (escape any backslash not already followed by a valid JSON
escape character) before giving up. Verified end to end: the real captured
response now parses to all 10 original items; a fresh re-run of objective
295 against Supabase (`--subject Mathematics --objective-id 295 --count
10`, ~$0.033) processed normally — 7 `pending_review`, 3 `gate_failed` for
real reasons (`duplicate_option_text`, `option_length_outlier`), 0
discarded, no repeat of the silent-loss signature. Confirmed landed on
Supabase directly (`objective_id = 295`: 7 pending_review + 3 gate_failed
+ the 1 pre-existing hand-authored seed item = 11 total).

**Not investigated further:** whether this same failure mode struck
silently in an earlier batch that never got flagged (only visible when
authoring cost is nonzero but every outcome counter reads zero — the
exact signature that caught this one). Worth a quick grep of
`generated-items-raw/*-gate-report.json` for `"items": []` alongside a
nonzero `totalAuthoringCostUsd` if this is ever worth checking
retroactively; not done here since only objective 295 was ever flagged.

## Mock-exam readiness by subject combination (2026-09-22)

With engineering caught up and the real bottleneck now reviewer
throughput on the ~195-item pending_review backlog, the highest-value
next step wasn't more code against that backlog — it was visibility.
The content-lead dashboard already showed queue depth and item counts
per subject, but nothing tied that back to the actual open product
question (only English/Biology have approved content; every seeded
subject combination needs an elective that doesn't yet): can a real
candidate in a given course sit a full Mock exam today?

Added `dashboard.subjectCombinationReadiness` — per subject combination,
whether every subject has enough *approved* items to fill the active
exam blueprint's role-level requirement (60 for compulsory, 40 per
elective), with a per-subject shortfall when not. Deliberately
subject-level, not objective-level — that finer-grained question is
`gap-detection-policy.ts`'s job for the brief board. This is a
prioritization aid, not a throughput fix; it doesn't move a single item
through review faster.

Three real findings from building it, all now documented in CLAUDE.md's
own new section:
1. `packages/shared`'s zero-dependency boundary would have been violated
   by the natural function signature — caught before writing any code by
   checking `packages/shared/package.json` directly, not assumed.
2. `exam-config-repository.ts`'s `loadExamConfigForUser` had an
   un-extracted, reusable "fetch the active config + its rules" step —
   extracted into `loadActiveExamConfigRules` rather than duplicating the
   query, with a new test closing a real pre-existing gap (its "throws
   when nothing is active" behavior was never actually tested before).
3. A composed dashboard metric that can throw needs to fail gracefully
   into "nothing to report," not take the whole dashboard down —
   `subjectCombinationReadiness` checks `loadActiveExamConfigId()` first
   and returns `[]` rather than calling the throwing function
   unconditionally.

Full verification: `packages/shared` tests written first (8 cases,
including validation and "two combinations sharing a subject computed
independently"), `packages/db` integration tests reusing
`exam-session.fixtures.ts`'s existing world (not-ready-by-default,
ready-once-threshold-lowered, empty-when-no-active-config, multiple
combinations independent), new `ContentLeadDashboard` component tests,
and the five-file ripple fix for `ContentDashboard` gaining a required
field. `pnpm typecheck && pnpm lint` clean; full suite 1,209 tests
passing against `jamb_prep_test` (never dev data).

**Next:** reviewer staffing for the pending_review backlog and the
on-device verification of the SQLite race-condition fix both remain
open, outside engineering's own critical path.

## On-device confirmation: the release-gating resume scenario (2026-10-10)

The SQLite race-condition fix (`database.ts`'s `getDb()`, fixed 2026-09-16)
was verified by a regression test at the time, but never against the real
scenario it was found in — CLAUDE.md's own "test that gates release":
force-close a mock session mid-exam, relaunch, resume with the correct
remaining time and every prior answer intact.

Confirmed for real on a physical Android device today, via a fresh EAS
development-client build (the original build from the Expo/EAS session
had expired) connected to a local dev server over LAN: started a mock
session, answered several items, flagged one, force-closed the app, and
relaunched. It resumed correctly — answers, flag, and remaining time all
intact. This closes the loop the regression test alone couldn't — a
passing unit test proves the fix is correct in isolation; this proves it
holds in the actual Android/Expo/SQLite runtime the bug was found in.

## Second item-gen batch: Chemistry, Mathematics, Physics (2026-10-10)

A fresh batch against the same 24 objectives (8 each, `--count 10`),
continuing generation deliberately ahead of review — the user's explicit
call, made with the reviewer-staffing gap already named as the real
bottleneck. Final per-subject outcome (time-scoped query, since one
objective id range overlapped with September's leftover work — see
below): Chemistry 56 pending_review / 24 gate_failed; Mathematics 63/17;
Physics 67/13. 186 items reached `pending_review`, 54 gate-failed for real
schema reasons (`duplicate_option_text`, `option_length_outlier`,
one real near-duplicate catch) — all properly accounted for, no silent
loss this time, confirmed by sweeping every gate report in
`generated-items-raw/` for the "`items: []` with nonzero cost" signature
objective 295 was originally found by.

**A second, distinct cause of that exact signature, found and fixed
immediately.** Mathematics objective 290 and Physics objective 304 both
hit `0 auto-gated, 0 to human review, 0 gate-failed, 0 discarded` with
real cost charged — the same symptom as objective 295's original
incident, but NOT the same root cause: this time the model left a
trailing comma before a closing brace (`"...= 2.",\n    },\n
"explanation":`), valid in a JS literal, invalid in strict JSON. The
September fix (repairing invalid backslash escapes) only patched that
one specific malformation — it couldn't have caught this. Fixed the same
way: `parseAuthoringResponse`/`parseSolveResponse`'s repair attempt now
also strips trailing commas before `}`/`]`, verified against both actual
captured raw responses (both recover all 10 items) and a new regression
test. Both objectives were then re-run for real and recovered cleanly —
see `fix(item-gen): recover authoring responses with a trailing comma`.

**A minor, harmless side effect of the recovery, not a new bug:**
objective 295's full 8-objective range (289–296) was included in this
batch, so it got a second, redundant 10-item pass on top of September's
already-recovered 10 — mildly wasteful (~$0.04) but not incorrect; that
objective now simply has more generated content than the others. Not
worth a special case to prevent given how rarely a single objective will
get re-targeted by two separate batches.

**Open at close, unchanged:** this is still content sitting on top of an
already-large `pending_review` backlog, now larger — 186 more items
across the three subjects that were already the whole bottleneck.
Readiness-dashboard numbers for these three subjects and English are
unaffected (still 0/40, 0/40, 0/40, 42/60 respectively) since nothing
here was approved — deliberately deferred, per the user's own call.

## First real deployment: apps/api + apps/admin on Railway (2026-10-11)

Reviewing the backlog had been stuck on one person working through
`apps/admin` on one local machine — getting other reviewers involved
needed the workspace reachable over the internet, which it never had
been. Confirmed directly before starting: no Dockerfile, no deploy
config of any kind, no deploy step in CI anywhere in this repo's
history. Both apps are now live on Railway (`apps/api` and
`apps/admin`, one project, `production` environment), pointed at the
same Supabase database everything else in this project already uses.

**Two real, non-obvious findings from actually doing this:**

1. **`apps/api`'s `build` script (`tsc -p tsconfig.json`) had never once
   been exercised in this repo's history, and Railway's own
   auto-detection (Railpack) found and ran it on the very first deploy
   attempt** — surfacing a pre-existing bug (`TS5011`: rootDir
   ambiguity) nothing had ever caught. Removed rather than fixed: even
   a working `tsc` build would produce a `dist/` that can't run, since
   `apps/api`'s workspace dependencies (`@jamb/db`, `@jamb/shared`)
   have no compiled output at all — `node dist/index.js` would fail
   importing `@jamb/db`'s raw `.ts` the moment it started. Added a
   `start` script using the same `node --import tsx` mechanism `dev`
   already relied on instead.
2. **Railway's per-service `build.buildCommand`/`deploy.startCommand`
   were explicit, persisted overrides from when the services were
   first created — not live auto-detection re-run on every
   deploy — and both services were pinned to their `dev` script, not
   `start`,** which is why the first deploy ran `pnpm --filter
   @jamb/api dev` / `pnpm --filter @jamb/admin dev` regardless of what
   `package.json` said. Fixed via `railway environment edit --json`
   (the dot-path form, `--service-config <svc> <path> <value>`,
   silently reported success/"no changes to apply" without actually
   persisting anything in this CLI version — the JSON-patch form via
   stdin is what actually committed). A separate trap on top of that:
   `railway redeploy` reuses the *existing build artifact*, so it
   redeployed a stale image built before any of these fixes existed,
   producing the exact same failure with a misleadingly fresh
   deployment ID. `railway up` (a real fresh build from current
   source) is what actually exercises new config.

**Verified for real, not just "the build succeeded":** a reviewer
account was provisioned directly against Supabase (`role:
'content_lead'` — confirmed this role has no restriction on the plain
review-queue routes, only the content-lead dashboard's own routes
check for it specifically, so one account gets both), and a real
login was completed against the deployed API both directly and through
`apps/admin`'s rewrite proxy (`/api/review/login` →
`${API_BASE_URL}/review/login`) — the actual path a browser takes,
not just a direct API call.

**Deliberately not done, since nothing here called for it:** a custom
domain (Railway's free `*.up.railway.app` subdomains are fine for an
internal tool), a Dockerfile (Railpack's auto-detection already works
once the right commands are set), any change to how migrations run
(Supabase's schema has been fully migrated since the earlier session
that moved dev data there — nothing new to run).

**Next:** reviewer accounts for anyone beyond the one provisioned here
are still a manual, direct-database action (no self-service signup
exists — see the build-log/CLAUDE.md note from when this was first
investigated). Merging the branch that made this deployment work is
still open — the live deployment currently works because it was built
from a local branch upload (`railway up`), not yet from `main` itself;
a future `git push`/auto-redeploy from `main` needs this merged first.

## Reviewer workspace visual redesign (2026-10-11)

A pure visual/aesthetics pass across all of `apps/admin`, confirmed
against `docs/reviewer-workspace-prompts.md`'s own guardrail table before
touching anything: those guardrails are about workflow/IA (no queue
browser, no bulk approve, no free-text rejection, no early key reveal,
no layout shift on reveal) — not color, shadows, or polish — so a pure
styling pass is explicitly clear of them. None were touched; the
single-item flow, the fixed rejection-reason enum, the four decide
actions, and the blind-solve-before-reveal sequencing are all unchanged.

Added `--color-muted`/`--color-surface`/`--color-surface-sunken`/
`--color-focus-ring` to the existing hand-rolled token set in
`globals.css` (still just a handful of tokens, not a real design
system — that gap remains, just slightly less bare). A real
`:focus-visible` state is a genuine functional fix, not just
aesthetics — zero interactive element anywhere had one before this,
for a tool driven entirely by keyboard shortcuts. A small hand-rolled
inline-SVG icon set (`icons.tsx`) covers everything needed — no new
dependency.

**A real RTL constraint worked through carefully, not guessed at:**
several tests do exact or anchored-regex `getByText`/`getByRole` name
matches directly on rendered text (`/^approve$/i`, `/subject #1: 12/i`).
A visual keyboard-shortcut hint or a decorative proportion bar placed
inside the *same* element as that matched text — even as a sibling —
can either break an exact accessible-name match (fixed with
`aria-hidden` on the hint) or create an ambiguous double-match when a
new wrapping element duplicates text an ancestor already has (fixed by
keeping matched text as bare children, decorative elements as
empty-text siblings, never wrappers). Confirmed empirically by running
the suite after each change, not just reasoned about — all 195 tests
pass unchanged.

Verified in a real browser against live Supabase data (not just
component tests): the login card and the fully redesigned content-lead
dashboard (metric cards, a real table, proportion bars for queue
depth/items-by-state/inter-rater agreement, color-coded readiness
pills) both render correctly end to end. One unrelated, pre-existing
finding surfaced during that check and left uninvestigated since it's
orthogonal to this pass: a `content_lead` session's post-login landing
page appears to be `/content-lead` rather than `/` in at least some
circumstances, and no redirect to `/content-lead` exists anywhere in
the app's own source (`app/page.tsx`, `LoginForm.tsx`, `useReviewFlow.ts`,
`AuthProvider.tsx`, `api-client.ts` were all checked directly) —
genuinely unexplained, not something this session's changes touched or
caused, and not blocking since `/content-lead` is itself a legitimate
screen for that role. Worth a look if it ever actually confuses a real
`content_lead` reviewer expecting the review queue.

Final gate: `pnpm typecheck` and `pnpm lint` both clean across the
monorepo. A full `pnpm test` run surfaced intermittent timeouts in
`packages/db`'s integration suite (different tests failing on each of
two consecutive runs, 11 then 1, always right at the default 5000ms
`testTimeout`) — this branch touches zero files in `packages/db`
(confirmed via `git diff main...HEAD --stat -- packages/db`, empty),
and the suite's own config has no timeout override, so this is
machine-load-driven flakiness on this run, not a regression from this
pass. `@jamb/admin`'s own suite — the package actually changed — is
the real gate here and passes clean: 195/195.

## Reviewer account management: content-lead provisioning (2026-10-11)

The deployment entry's own **Next** line named the gap: every reviewer
beyond the first was still a manual, direct-database action — no signup,
no password reset, no way for a contracted reviewer to get an account
without someone writing `users`/`reviewers`/`reviewer_subjects` rows by
hand and calling `setReviewerPassword`. This is plan 7.8's onboarding
split in two, by agreement: **Step 1 (this entry)** is content-lead
provisioning; **Step 2** — the public application form, the 30-item
calibration set, auto-scoring, and the first-50 shadow audit — needs a
decision on where calibration items come from and what the accuracy
threshold is, and is not started.

Two decisions confirmed with the user before building: the first login
**forces** a password change (hence migration `0023`), and a phone or
email already in use by any user is **rejected** rather than attached
to. Two more from reviewing the tests first: email is **required** for
a new account, and the minimum password length is **8**.

What was built:

- `packages/shared/src/reviewer-account-policy.ts` (tests written and
  approved first): boundary validators for create / change-password /
  status, `ASSIGNABLE_REVIEWER_ROLES` (no `content_lead`),
  `MANAGEABLE_REVIEWER_STATUSES` (`active`/`suspended` only),
  `isManageableAccount`, and the `ReviewerAccountService` contract.
  `AuthService` gained `changePassword`, and `AuthenticateOutcome`
  gained `mustChangePassword`.
- `packages/db`: migration `0023` (`reviewers.must_change_password`,
  default `false` so no existing account is retroactively forced),
  `temporary-password.ts`, `reviewer-account-repository.ts`, and
  `changeOwnPassword` in `reviewer-auth-repository.ts` (requires the
  current password even though the caller is authenticated, and goes
  through `loadReviewer` so a suspended reviewer's unexpired token
  can't change it).
- `apps/api`: `GET/POST /content-lead/reviewers`,
  `POST /content-lead/reviewers/:id/reset-password`,
  `POST /content-lead/reviewers/:id/status`, `GET /content-lead/subjects`
  (all `requireContentLead`), `POST /review/change-password`, and
  `mustChangePassword` on the login response.
- `apps/admin`: `/content-lead/reviewers` (create form, one-time
  password notice with copy button, account list with reset /
  suspend / reactivate), `/account/password`, `PasswordChangeGate` in
  the root layout, `homeRouteFor`, and navigation buttons on the
  content-lead dashboard and the review header.

**The "unexplained" `content_lead` landing from the visual redesign
entry is explained:** `app/login/page.tsx`'s own already-signed-in
effect redirected a content lead to `/content-lead`, racing
`LoginForm`'s unconditional `replace('/')`. Both now go through
`homeRouteFor`.

**Found, not fixed — out of scope, worth its own small change:**
`apps/admin/next.config.mjs` proxies `/api/review`, `/api/content-lead`
and `/api/briefs`, but `api-client.ts` also calls
`/api/illustration-tickets/...` (four call sites), which has no
rewrite. Through the deployed admin app the illustration-ticket board
should 404 — not verified against the live deployment.

**Not yet deployed.** Migration `0023` must be applied to the Supabase
database before the new `apps/api` code is deployed — the new login
query selects `must_change_password`, so the new code against the old
schema would break every login, not just the new screens.

**A test-load regression caught and fixed before it shipped.** The new
admin form tests first typed every field keystroke by keystroke. Each
passed alone, but under the full suite's default parallelism they pushed
enough jsdom load onto this machine that 15 tests crossed the 5000ms
timeout — including four pre-existing `LoginForm` tests nothing here
changed. Switching the new tests to click-then-`user.paste` (one input
event per field rather than one per character) brought `apps/admin`
back to 239/239 at default parallelism, with no config change.

Final gate: `pnpm typecheck` and `pnpm lint` clean across the monorepo;
`next build` of `apps/admin` succeeds with both new routes in the route
table. `pnpm test` against a local `jamb_prep_test`: `packages/shared`
562/562, `apps/admin` 239/239, `apps/mobile` 29/29, `apps/api`
162/162, `tools/item-gen` 49/49, `packages/db` 277/277 on its own run —
the one full-suite run had a single `packages/db` failure,
`review-queue.integration.test.ts`'s "serves the oldest item first
within a band", at 6.7s against the 5000ms timeout, which passed 34/34
when that file was rerun and in the package's own full run. That is the
same intermittent `packages/db` timeout the visual-redesign entry
recorded, in a file this work does not touch.

## Local-first generation pipeline: subscription CLIs, local embeddings, local-first database (2026-11-15)

`tools/item-gen` stops paying per-token entirely. Authoring moves from a
direct OpenAI HTTP call to headless `codex exec` (the user's ChatGPT
subscription); the independent solve moves to headless `claude -p` (the
user's Claude subscription); duplicate-detection embeddings move from
Voyage's API to a local ONNX model (`@huggingface/transformers`,
`Xenova/all-MiniLM-L6-v2`, no API key for any of the three). Generation
and review both move back to local Postgres; a new `tools/sync-to-production`
package does the one-way, idempotent push of already-approved items to
the production (Railway/Supabase) database. See `CLAUDE.md`'s own new
section for the full list of real findings this surfaced — the summary
here is what changed and how it was verified.

**Before writing any code**, both CLIs' real flags and output shapes were
checked against the actually-installed CLIs on this machine (`codex exec
--help`, `claude --help`, and several real throwaway calls with safe
flags — `--sandbox read-only --skip-git-repo-check`) rather than assumed.
This surfaced two things that materially changed the design from the
originally-approved plan: `codex exec --output-schema` gives real,
server-side JSON-Schema-enforced output (not just a provider swap —
genuinely more reliable than the old prose-instructed JSON), and both
CLIs report a dollar-cost figure that is a list-price *estimate*, not
what a subscription actually bills (`claude -p`'s `total_cost_usd` showed
$0.32 for a one-line trivial reply). A Windows-specific `spawn` gotcha
(`.cmd` shims need `shell: true`, which doesn't escape array args, which
corrupted this repo's own path containing a space) was also found and
fixed empirically, not from documentation, by writing a throwaway script
and watching it actually fail first.

**Three decisions confirmed with the user before finalizing the plan**,
each a real scope fork: Railway's admin app deliberately stops receiving
new `pending_review` items for now (sync only pushes approved ones) — the
other provisioned reviewer has nothing to review there until a later,
separate session; the embedding-dimension break (Voyage's existing
vectors are a different size than the new local model's) gets only the
required defensive skip-and-count fix, not a backfill, this session;
batching stays minimal — `--count` is already the configurable batch
size, and one CLI invocation is already atomic, so "resume after a usage
limit" just means rerunning the command later, no new orchestration
layer.

**What changed, file by file:**

- `tools/item-gen/src/openai-client.ts`, `voyage-client.ts`,
  `fetch-types.ts` deleted (and their tests). New: `cli-exec.ts` (the
  injectable process runner, Windows-safe quoting), `codex-cli-client.ts`,
  `claude-cli-client.ts`, `local-embedding-client.ts`, `authoring-schema.ts`.
- `run-generation.ts`'s authoring/solve call sites swap to
  `callCodexCli`/`callClaudeCli`; the embedding call swaps to an injected
  `LocalEmbedder`; the duplicate-check loop skips a mismatched-dimension
  candidate and counts it (`GateReport.legacyEmbeddingsSkipped`, new).
- `parse-authoring-response.ts`'s top-level contract changes from a bare
  array to `{"items": [...]}`, required by the schema's `type: "object"`
  root constraint — per-item parsing and the LaTeX-escape/trailing-comma
  repair logic are unchanged.
- `item-gen-cost.ts` gains two `MODEL_PRICING` entries (`'codex-cli'`,
  `'claude-code-cli'`), both `$0` — no change to its arithmetic functions,
  since they already only reject a *negative* cost, not a zero one.
- New package `tools/sync-to-production` + new
  `packages/db/src/sync-repository.ts` (the SQL lives in the repository
  layer, matching `item-generation-repository.ts`'s own precedent):
  `loadApprovedItemsForSync`, `resolveHierarchyIdsByNaturalKey` (by name
  path, never a raw id), `upsertSyncedItem` (keyed on the pre-existing
  `items.external_ref` column — no new migration needed), and
  `replaceSyncedItemOptions`.
- `CLAUDE.md`, root `.env.example` updated; `OPENAI_API_KEY`/`VOYAGE_API_KEY`
  removed.

**Verified end-to-end for real, twice, not just by the automated suite**:

1. A live run against the real local dev database (objective 281, Use of
   English, which already had 75 approved items with legacy Voyage
   embeddings) produced a correctly-formed item through the real
   Codex/Claude CLIs and the real local embedding model — auto-gated,
   exactly $0.0000 cost, 384-dim embedding, and the dimension-mismatch
   skip correctly fired 75 times rather than crashing.
2. That item (and 94 other real approved items) was synced for real to a
   second, genuinely independently-seeded local database (migrated and
   seeded fresh, confirmed to assign different ids for the same
   conceptual objective — English is subject 282/objective 281 on one,
   1/1 on the other) standing in for production — never against the real
   shared Railway/Supabase database, deliberately, to avoid touching a
   live system other reviewers and the deployed admin app depend on
   without being explicitly asked to. The synced row resolved its
   foreign keys correctly, carried no `reviewer_id`, and had the full
   audit trail in `provenance.syncedFrom`.

Final gate: `pnpm typecheck` and `pnpm lint` clean across the monorepo.
`pnpm test` against a local `jamb_prep_test`, full monorepo, one clean
run: `apps/admin` 246/246, `apps/mobile` 33/33, `packages/db` 284/284,
`apps/api` 162/162, `tools/item-gen` 62/62, `tools/sync-to-production`
3/3 (new package) — 790/790 total, no flakes this run.

## 2026-12-25 — T1 admin proxy and mock result label

The admin proxy now forwards the illustration ticket list and nested actions.
A regression test checks each literal API prefix in the client against the
rewrite source and destination. It failed on illustration tickets before the
fix and passed afterward. The mobile demo now says MOCK CBT RESULT.

Lint, typecheck, all 1,403 tests against a disposable jamb_prep_test database,
and the Android Expo export passed.

## T3: the real Mock exam (2026-12-25, `claude/T3-real-mock`)

The Mock exam no longer depends on the 20-question fixture. A candidate gets
a full paper for their own course, built offline from downloaded questions
to the active `exam_configs` blueprint. Approved by the owner before
building: the selection rules (tests shown first), locking the full mock
when any subject is short, and keeping the fixture as a labelled Demo.

- **Shared:** `mock-paper-policy.ts` (readiness and selection),
  `countMockProgress`, `topicId` on pack items.
- **Server:** `GET /candidate/mock-blueprint`; `scoreSession` now uses the
  session's own exam config. No migration.
- **Mobile:** saved papers, blueprint and server scores; a Submit button
  (before this, an exam could only end by running out of time); a briefing
  screen that shows what is missing; results marked provisional until the
  server confirms them. An older install's downloaded questions are dropped
  and fetched again, because they carry no topic. Answers are untouched.

The release-gating scenario now has an automated test: 180 questions, 100
answered, force-closed at minute 70, every local question replaced on
relaunch, resumed with the same paper, answers and time.

Final gate: typecheck and lint clean, 1,446 tests passing (with T1 merged), and `expo export
--platform android` succeeds. The new route was also called on a running
API against a seeded local database.

**Not done:** no run on a physical phone. No course can unlock the full mock
yet: at the last recorded count, Use of English was short and three electives
had no approved questions.
**Found, not fixed:** Practice shows a question that has a diagram without
drawing it.
