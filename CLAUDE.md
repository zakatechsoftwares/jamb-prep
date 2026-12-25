# CLAUDE.md — JAMB UTME Prep App

Persistent context for Claude Code. Read this before any task in this repo.

Codex (ChatGPT) also works on this repo. Follow `AGENTS.md` for how the two
agents share work, and check `docs/handoff.md` before starting any task.

## What we are building

An offline-first JAMB UTME preparation app: mobile client (React Native/Expo,
Android first), Node + TypeScript backend, PostgreSQL, plus an internal content
pipeline that generates and reviews exam items.

The full specification lives at `docs/implementation-plan.md`. **That
document is the source of truth.** If anything here conflicts with it, the
plan wins — raise the conflict rather than guessing.

`docs/implementation-plan.md` is the single source of truth for enums, state
names, orderings and thresholds. Other documents reference it by section
number and must not restate the values. If a value must be repeated, quote
it and cite the section.

## Exam blueprint (drives all scoring and timing logic)

- 4 subjects: Use of English (60 items) + 3 subjects (40 items each) = 180 items
- 120 minutes total, consolidated across all four subjects — NOT partitioned
- 4 options (A–D), one correct, no negative marking
- 400 marks total, 100 per subject
- Candidates navigate freely between subjects and items

**This blueprint must live in the `exam_configs` table, versioned by exam year.
Never hard-code these numbers in application logic.** JAMB changes the format
between cycles and we absorb that as a data update, not a release.

## Non-negotiable architectural rules

1. **Offline-first, not offline-tolerant.** The client runs against a local
   SQLite database. The network is a sync channel, never a prerequisite for
   practising, sitting a mock, scoring, or reviewing.
2. **Attempts are append-only and immutable.** Never update or delete an
   attempt row. This eliminates most sync conflicts by construction.
3. **Local write-ahead persistence.** Every answer is committed to local
   storage before any network call. No submitted attempt may ever be lost.
4. **Idempotent sync.** Every upload carries an idempotency key. Retries must
   never double-count an attempt.
5. **Server is the scoring authority.** The client may compute a provisional
   score for instant feedback; the server recomputes and its result wins.
6. **Syllabus hierarchy is the backbone.** Subject → Topic → Subtopic →
   Objective. Every item maps to exactly one Objective. All diagnostics roll up
   this tree. Never store a topic as a free-text string.
7. **No business logic in `apps/mobile`.** Scoring, timing, item selection,
   spaced repetition and sync logic live in `packages/shared`. Mobile tests
   run against a react-native stub, so anything testable must sit in shared,
   not in the mobile package.

## The test that gates release

A candidate starts a 180-question mock offline, force-closes the app at minute
70, relaunches, and resumes with the correct remaining time and every prior
answer intact. Write tests for this scenario early and keep them green.

## Performance budget (entry-level Android, 2GB RAM)

- Cold start < 3s
- Question transition < 200ms
- Installed app < 30MB excluding content packs
- Subject content pack < 25MB
- API p95 < 400ms

## Code conventions

- TypeScript strict mode, no `any`
- Shared types between client and server live in `packages/shared`
- Database access through the repository layer only — no raw SQL in route
  handlers
- Every migration is reversible and checked in
- Tests colocated with source as `*.test.ts`
- Conventional commits
- Pure logic modules in `packages/shared` (scoring, timing, item selection,
  spaced repetition) validate their inputs and throw on inconsistency —
  an attempt referencing something outside the config, or a config that
  doesn't add up internally — rather than silently tolerating it and
  producing a quietly wrong result. See `packages/shared/src/scoring.ts`
  for the pattern and `packages/shared/README.md` for the specific
  decisions (rounding rule, append-only attempt resolution) it documents.
- Enums shared between the database and the application — item states,
  approval routes, risk tiers, review actions, rejection reasons — are
  declared once in `packages/shared/src/item-lifecycle.ts` and nowhere
  else. No package retypes them locally. The migrations hold the same
  values in CHECK constraints, and
  `packages/db/src/lifecycle-vocabulary.test.ts` fails the build if the
  two ever drift apart.
- **When a rule must exist in both TypeScript and SQL, write a drift
  test.** Some rules genuinely cannot live in one place — concurrency
  safety needs SQL, and CHECK constraints cannot import TypeScript. Where
  that happens, the pure version in `packages/shared` is the statement of
  the rule, the SQL mirrors it, and a test drives every combination of
  inputs through both and asserts they agree. See
  `lifecycle-vocabulary.test.ts` and
  `review-queue-ranking.integration.test.ts`. A duplicated rule with no
  drift test is a defect waiting to happen silently.
- **Rates are fractions in `[0, 1]`, never percentages.** The plan writes
  them as percentages ("30-50%"); code stores 0.3-0.5, names them
  `...Rate`, and throws on anything outside the range. Record the mapping
  next to the field so nobody "corrects" the units back.
- **Inject randomness and the clock; never reach for `Math.random()` or
  `new Date()` inside a decision.** A rule that samples or draws takes a
  `random: () => number`; a transition takes its `occurredAt`. Otherwise
  the behaviour cannot be pinned in a test.
- **A silent failure needs a counter.** If something can stop working
  while every request still succeeds — a stock-out, a queue draining, a
  measurement that quietly stops — record it durably at the point it
  happens. Nothing else will ever surface it. See
  `review_queue_gold_stockouts`.
- Integration tests that need committed data (anything testing real
  concurrency) clean up with `TRUNCATE ... CASCADE`, which is also the
  only way to clear the append-only tables, whose `DELETE` triggers
  reject a `DELETE`. Packages whose tests do this set
  `fileParallelism: false` in their vitest config.
- **Never run `pnpm test` locally with `DATABASE_URL` pointed at a database
  that also holds real local dev data.** This happened for real: running
  the suite against a hand-seeded `jamb_prep` wiped every row in it via the
  `TRUNCATE ... CASCADE` cleanup above — schema survived, all data didn't.
  CI is fine because its `postgres` service is a fresh, disposable container
  per run, even though it's named `jamb_prep` too — the database *name*
  alone can't distinguish "disposable" from "real," so `assertSafeToTruncate`
  (`packages/db/src/review-queue.fixtures.ts`) checks `current_database()`
  and throws unless it contains `test`, or `CI` is set. Every TRUNCATE-based
  test cleanup call site (the shared fixture, plus the two files that
  TRUNCATE directly: `reviewer-auth-repository.integration.test.ts`,
  `apps/api/src/login-end-to-end.integration.test.ts`) calls it first. Run
  local integration tests against a separate `jamb_prep_test` database
  (`DATABASE_URL=postgres://jamb:jamb@localhost:5432/jamb_prep_test`),
  never the dev database's connection string.
- **A column existing is not a column being written.** Two separate bugs
  across three sessions were exactly this shape: `pg` silently returning
  `int8` as a string (session 05), and `item_state_transitions.approval_route`
  going unpopulated from 0012 through 0013 (session 06) because every
  caller up to that point happened to produce the benign value (`null`),
  so nothing looked wrong. Neither was caught by a migration test, a type
  check, or a passing suite — only by a later caller that finally exercised
  the case the gap was hiding. When a migration adds a column that
  application code is meant to write, add a test asserting the column is
  actually populated with the expected value on the relevant code path —
  not merely that the migration applies or that the column exists.
- **`@jamb/db`'s index opens a connection pool the instant it's imported**
  (`client.ts` throws if `DATABASE_URL` is unset, and even when it's set,
  every import shares that one pool). `apps/api`'s `app.ts` and its route
  modules must stay importable with no database — that's what lets
  `createApp` be unit-tested with a fake service — so none of them may
  import `@jamb/db` directly; a service is always injected instead. A pure,
  dependency-free module that both sides genuinely need (`session-tokens.ts`,
  `reviewer-errors.ts`) is exposed as its own `exports` subpath in
  `packages/db/package.json` (e.g. `@jamb/db/session-tokens`) rather than
  re-exported from the index, so consuming it never drags the pool in. Only
  the real entrypoint, `apps/api/src/index.ts`, imports the index itself.
- **Session tokens and password hashes use Node's built-in `crypto`, not a
  dependency.** HMAC-SHA256 bearer tokens (`signSessionToken` /
  `parseSessionToken`) and `scrypt` password hashing
  (`hashPassword` / `verifyPassword`) live in `packages/db` — see
  `session-tokens.ts` and `password-hashing.ts` — precisely so a minimal
  session mechanism never needed a `jsonwebtoken` or `bcrypt` dependency
  approved. Extend these rather than reaching for a new package.
- **A browser-facing app talking to `apps/api` proxies through Next.js
  `rewrites()`, never a `cors` dependency on the API.** See
  `apps/admin/next.config.mjs`: the browser only ever calls same-origin
  `/api/review/...`, and Next.js forwards it server-side to
  `API_BASE_URL`. This is why `apps/admin`'s dev server runs on a
  non-default port (3001) — the API keeps its own default (3000), and
  the two must never collide when both run locally at once.
- **`apps/admin` has real component-testing set up: `jsdom` +
  `@testing-library/react` + `@testing-library/user-event`
  (devDependencies), configured in `vitest.config.mts` and
  `vitest.setup.ts`.** RTL's own auto-cleanup does not register under
  vitest without `test.globals: true` (which this repo deliberately
  doesn't set — explicit imports over implicit globals), so
  `vitest.setup.ts` calls `cleanup()` in an `afterEach` itself; a new
  admin test file doesn't need to re-solve this. `@testing-library/jest-dom`
  was deliberately not added — use plain DOM assertions
  (`element.hasAttribute('disabled')`, not `toBeDisabled()`) rather than
  pulling in another dependency for a handful of matchers.
- **No design-tokens source exists in this repo.** `docs/reviewer-workspace-prompts.md`
  references "the frontend-design skill," which does not exist — not as
  a Claude Code skill, not as a file anywhere in this repo. `apps/admin`'s
  tokens (48px touch targets, a 360px-first type scale, the color
  palette) in `app/globals.css`'s `@theme` block are hand-picked for this
  session, not drawn from a canonical source. If a real design system
  shows up later, reconcile against it rather than assuming
  `app/globals.css` is authoritative.
- **The reviewer workspace's offline layer (`apps/admin/src/lib/offline-store.ts`)
  is IndexedDB, tested against `fake-indexeddb/auto`** (installed once,
  globally, in `apps/admin/vitest.setup.ts` — jsdom has no IndexedDB of its
  own). A test that touches it opens its own uniquely-named database
  (`createOfflineStore('some-test-name')`) rather than relying on any
  cross-test reset, since fake-indexeddb persists per name for the life of
  the process. `AuthProvider` opens the app's one real store
  (`jamb-reviewer-offline`) lazily and asynchronously on mount, exposed as
  `offlineStore: OfflineStore | null` — `null` until that resolves —
  and accepts an already-open store as a prop for tests, exactly like
  `apiClient`.
- **A high-tier item's reveal payload is never prefetched for offline use,
  on purpose.** `canReveal`'s own asymmetry (`packages/shared/review-decision-policy.ts`)
  is the guide: a low or `not_generated` risk_tier item can be fully
  cached including the key, since nothing gates its reveal on an answer;
  a high-tier item's blind answer can be queued and submitted offline, but
  its reveal call stays online-only, deferred until reconnection. This is
  what keeps the answer-before-key guarantee (7.10) resting on the server
  never having released the key, rather than on the client remembering not
  to render data it already has — the stronger, correct place for that
  control to live. `review-flow-reducer.ts`'s `solving` state carries a
  `queued: boolean` for exactly this resting state: a blind answer
  recorded offline with nowhere to advance to until reconnection reveals
  it. There is no "skip this stuck item" affordance, deliberately — see
  the "DO NOT BUILD" guard rails in `docs/reviewer-workspace-prompts.md`;
  the same anti-cherry-picking principle extends to a high-tier item
  queued offline.
- **A DOM event listener that reads component state must not be
  re-subscribed on every render.** `useReviewFlowKeyboard` originally
  keyed its `window.addEventListener('keydown', ...)` effect on `[flow]` —
  and `useReviewFlow` returns a fresh object literal every render, so that
  effect tore down and re-attached the listener on every single render,
  including ones triggered by something unrelated (the offline counts
  refreshing in the background). That churn is a real race: a keydown can
  land in the window between the old listener's removal and the new one's
  attachment. Fixed with the standard "latest ref" pattern — a ref updated
  via **`useLayoutEffect`, not `useEffect`** (the listener effect itself
  now has empty deps and attaches exactly once). `useLayoutEffect` matters
  specifically here: it runs synchronously with the DOM commit, whereas a
  passive `useEffect` is scheduled afterwards — late enough that a
  `waitFor`'s `MutationObserver` (or a synchronous `fireEvent` right after
  it) can observe the new DOM while a plain-`useEffect`-updated ref still
  pointed at the previous render's data. See `useReviewFlowKeyboard.ts`.
- **Widening an existing `useCallback`'s dependency array can silently
  break an effect's documented firing invariant.** `useReviewFlow`'s
  bootstrap effect was `[session, requestNextItem]` with a comment
  asserting `requestNextItem`'s identity "only changes when session does."
  Adding `isOnline`/`offlineStore`/`refreshOfflineCounts` to
  `requestNextItem`'s own deps (for the offline layer, session 08) made
  that comment false without touching the effect itself — `offlineStore`
  resolving from `null` to a real value shortly after mount now also
  changed `requestNextItem`'s identity, re-firing the "run once per
  session" effect mid-flight and clobbering in-progress state. The fix
  was keying that effect on `[session]` directly rather than through a
  callback's identity as a proxy for it. When adding a dependency to a
  `useCallback`, grep for every effect that lists it in a dependency array
  and re-check whether that effect's own "when does this fire" comment
  still holds — the callback's growing dependency list is invisible to
  that effect's own deps array.
- **A data-fetching hook used by a role-gated page needs an explicit
  `enabled` flag — the page's own early return does not stop the hook's
  effect from firing first.** React calls every hook in a component
  unconditionally, before any `if (...) return null` in that component's
  body runs — so `ContentLeadPage`'s redirect-away effect for a
  non-`content_lead` session does not prevent `useContentLeadDashboard`'s
  fetch effect from firing once on the very same mount, hitting a route
  that session has no business calling. Fixed by adding an `enabled:
  boolean` parameter the hook's effect checks before fetching, passed as
  `session?.role === 'content_lead'` from the page. Caught by a test that
  rendered the page with a non-`content_lead` session and asserted the
  mocked `apiClient` method was never called — asserting only on the
  redirect, as `app/page.test.tsx`'s existing pattern does, would have
  missed it.
- **The server-side idempotent-retry pattern for a queued/offline write:**
  `decideOnItem` (`packages/db/src/review-decision-repository.ts`) inserts
  with `ON CONFLICT (idempotency_key) DO NOTHING RETURNING id`; when that
  returns zero rows, a helper (`outcomeForIdempotencyKey`) looks up the
  already-recorded row and returns the same outcome the original request
  would have — never a raw unique-violation, never a silent double-apply.
  The client-side half of the contract: `apps/admin`'s offline queue
  (`offline-store.ts`'s `PendingDecision.idempotencyKey`) generates the key
  once, at queue time, and keeps reusing that same stored key across every
  retry until the store confirms success — never a fresh key per attempt.
  Both halves are required; either alone is not idempotent.
- **A write that cannot be applied as the authoritative outcome is still
  recorded, never dropped — with a positive flag, not an inference.**
  When a queued offline decision reaches the server after its claim
  expired and was reassigned, `decideOnItem` records it as an audit-only
  second opinion (`review_decisions.decision_context = 'late_arrival'`,
  migration `0016`) rather than either rejecting it or letting it
  overwrite the item's real outcome. The reviewer who legitimately once
  held the item (proved via `item_state_transitions`, not by trusting the
  claim) always gets this outcome — a forged or never-held claim still
  gets `not_claimed_by_you`. `decision_context` is a real column, not
  derived from "no state transition happened," specifically so a later
  query (7.11's inter-rater agreement) can select on it directly. See
  `packages/shared/review-decision-policy.ts`'s `DecisionContext` doc
  comment for the full reasoning.
- **A money table gets a *partial* immutability guard, not the full
  append-only one.** `reviewer_earnings.amount_kobo`/`rate_basis` are
  immutable forever, exactly like `review_decisions`/`item_state_transitions`
  — but `paid_at`/`payment_batch_id` legitimately need to move, exactly
  once, from `NULL` to a real value when the weekly payment run pays the
  row. The guard trigger (`forbid_reviewer_earnings_rewrite`, migration
  `0018`) allows that one NULL→value transition on those two columns and
  rejects every other change, including a second attempt to set them.
  Money rows that can be silently rewritten are worse than none. (When
  writing a test for a guard like this: Postgres's `now()` is constant for
  the whole transaction, not per-statement — a test that calls
  `SET paid_at = now()` twice in one transaction is setting the *same*
  value twice, which a correct guard allows as a no-op. Use
  `now() + interval '1 minute'` to force a genuinely different value.)
- **A "never leaks" requirement covers status codes, response shape,
  *and* timing.** Gold-item scoring (7.11) must be undetectable by the
  reviewer being scored — same reasoning as collapsing the two 403 cases
  in session 06, extended to timing. `decideOnItem`'s return type
  (`DecideResult`, four fixed fields) makes shape/status leakage a
  compile-time impossibility, not just a runtime discipline. Timing is
  easier to get wrong silently: `scoreGoldDecision` originally ran one
  query for a non-gold decision but four for a gold one, which a reviewer
  measuring response latency across many decisions could in principle use
  to infer which of their own past items were gold. Fixed by running the
  accuracy recompute-and-write unconditionally — for a non-gold decision
  it just rewrites the same value, since no new `gold_item_scores` row
  exists to change it. When a value is computed conditionally on a fact
  that must stay hidden, ask whether the *query count*, not just the
  returned value, still varies with that fact.
- **A deactivated reviewer keeps the earnings for the decisions that got
  them deactivated.** When `sweepReviewerAccuracy` (accuracy-threshold-sweep.ts)
  deactivates a reviewer and requeues their recent approvals for
  re-review, `reviewer_earnings` rows for those decisions are left
  untouched — never clawed back. The work was genuinely done at the time;
  removal from the panel is the remedy, not retroactively unpaid work.
  This is a deliberate product decision, not an oversight — stated here
  and in `sweepReviewerAccuracy`'s own doc comment specifically so it
  isn't rediscovered as an open question by a later session.
- **Reuse an existing actor-free state transition instead of inventing a
  new lifecycle event, when the existing one already fits.** Requeuing a
  deactivated reviewer's approvals for re-review needed no new
  `LifecycleEvent` — `item-state-machine.ts`'s existing
  `approved_uncalibrated` → `quarantined` → `reworked` transitions were
  already actor-free (neither guard dereferences `context.item`), so
  `accuracy-threshold-sweep.ts` drives an item through both rather than
  adding a fifth thing to `ITEM_STATUSES`. Check whether the state machine
  already has a path that means what you need before adding a new event
  or status to it.
- **`item.status` cannot tell you whether a decision is the first or
  second review, at decide time.** Claiming an item already transitions
  it from `needs_second_review` to `in_review` *before* `decideOnItem`'s
  own `SELECT status ... FOR UPDATE` runs, so `item.status ===
  'needs_second_review'` can never be true when a live decision is being
  recorded — regardless of whether it's the first or second reviewer. Use
  `priorDecisions.length > 0` instead (already loaded for the
  state-machine transition call at that point). This was a real bug,
  found by an end-to-end wiring test asserting the actual earnings amount,
  not a narrower unit test — a reminder that "the state machine transition
  succeeded" and "the field I read to decide *how* to score it was
  correct" are different claims, and only an end-to-end assertion catches
  the second one.
- **Two currencies in one dashboard number is a red flag, not a
  convenience.** `items.inference_cost_usd` (USD) and
  `reviewer_earnings.amount_kobo` (NGN kobo) are never summed —
  `costPerApprovedItem` reports `avgInferenceCostUsd` and
  `avgReviewerFeesKobo` as two separate fields. Blending them without a
  real exchange rate would fabricate a precision that doesn't exist.
- **`TRUNCATE subjects, users CASCADE` cannot reach a table that's only
  ever referenced *from*, never *pointed at by*, that graph.**
  `payment_batches` has no FK into subjects/users, only tables
  (`reviewer_earnings`, `payment_batch_lines`) that point *at* it — so
  `review-queue.fixtures.ts`'s existing truncate helper silently missed it
  until a test that ran a real payment left a stray row polluting a later
  file's row-count assertions. `TRUNCATED_TABLES` now names
  `payment_batches` explicitly. When a new table is money- or
  batch-shaped (something other tables reference rather than the reverse),
  check whether the shared truncate fixture actually reaches it before
  assuming it does.

- **A comparison that must stay blind needs symmetric work — but only
  where something is actually hidden.** Session 09's timing-side-channel
  convention (gold-item scoring) generalizes, but it is not "make every
  branch do identical work no matter what." The item-generation pipeline's
  sampling draw (7.3) only runs for a low-risk item — a high-risk item is
  already excluded from the automated route by `risk_tier` alone, and
  `risk_tier` is visible in the item's own content (a calculation item
  looks like one); nobody is trying to keep that hidden. Before applying
  the symmetric-work discipline, ask what fact is actually secret. If
  nothing is, skipping work on the branch that doesn't need it reveals
  nothing.
- **A heuristic that backstops a self-report may only raise the flag,
  never lower it.** `resolveContainsCalculation`
  (`packages/shared/item-gen-gates.ts`) is `modelSelfReport OR
  heuristicMatch` — the model's own `contains_calculation` field is never
  overridden down to `false`. The asymmetry matches the cost of being
  wrong in each direction: a false positive costs one extra human review;
  a false negative risks an unreviewed wrong key reaching a candidate.
  Apply this pattern anywhere a cheap heuristic backstops a more expensive
  or authoritative signal rather than replacing it.
- **When a batch's total cost must be apportioned across its outputs,
  decide explicitly whether failed outputs' share is written off or
  redistributed — and say which, in the code, because it changes what a
  downstream metric means.** `apportionAuthoringCost`
  (`packages/shared/item-gen-cost.ts`) divides one authoring call's cost
  by the items that actually became rows (including a `gate_failed`
  item), not the items requested — a malformed draft's share is
  redistributed onto the items that did survive, never excluded. Silently
  excluding it would make a batch with heavy waste report exactly the
  same average `inference_cost_usd` as a clean one, hiding the signal a
  content lead most needs.
- **`pnpm -r run test` runs every package's script concurrently by
  default, and CI's `pnpm test` does exactly that against one shared
  Postgres service.** Each package's own `fileParallelism: false` (see
  above) only prevents a race *within* that package's own test files — it
  does nothing about two different packages' integration tests truncating
  and inserting into the same shared tables at the same time. Session 10
  hit this for real: `apps/api`'s `login-end-to-end.integration.test.ts`
  inserts a `users` row and then a `reviewers` row in two separate,
  unguarded queries, and a `tools/item-gen` integration test truncating
  `users` mid-way produced an intermittent FK-violation failure — confirmed
  by running `apps/api`'s suite alone (always passes) against the full
  `pnpm test` (flaked). Fixed at the root, not by patching the one test
  that happened to lose the race: the root `test` script now runs with
  `--workspace-concurrency=1`, so no two packages' DB-touching test suites
  ever overlap. Any new package with its own truncate-based integration
  tests inherits this protection automatically; nothing per-package to
  remember.
- **When a batch operation needs to rewrite a reference embedded in
  free-form prose the model wrote, control the prompt so the reference is
  a stable placeholder, not a literal value to regex-guess after the
  fact.** `permuteToRebalance` needs to rewrite which option letter an
  item's `explanation`/`method_steps` refers to after rebalancing changes
  the labels. Guessing which literal capital letter in the model's prose
  means "option A" — versus the article "a," or an unrelated capital
  letter — is exactly the kind of fragile heuristic this repo avoids
  elsewhere. The authoring prompt instead asks the model to write
  `{{OPTION:A}}`, and rebalancing becomes a deterministic string
  substitution. When you control the producer of a value you'll need to
  transform later, make the value easy to transform instead of writing a
  parser to cope with what a free-text producer might have written.

## Content pipeline rules

- Generated items enter with `status: 'generated'`
- Every calculation item requires human review — no exceptions
- Literature, reading-text and diagram items are human-authored, not generated
- Run the independent-solve check (a second model call solving the item blind,
  without sight of the proposed key) before any item reaches a human reviewer
- Rebalance the A/B/C/D key distribution across each batch — generated banks
  skew heavily and this is a real defect, not cosmetic
- Implemented in `tools/item-gen` (session 10) — `run-generation.ts` is the
  orchestration core, tested against fake HTTP and a real database with no
  API key required; `cli.ts` is the thin real-dependency entry point. The
  independent-solve prompt's input type (`IndependentSolveInput`) carries
  no `isCorrect`/`distractorRationale` field at all, so leaking the key
  into that call is a compile-time impossibility, the same discipline
  `RevealResult`/`DecideResult` already established for the reviewer
  workspace.
- **The contributor brief board** (`packages/db/src/brief-repository.ts`,
  canonical session 11, Phase 1 — text items; the diagram/illustration
  sub-flow followed as its own session, see below) reuses `insertGeneratedItem`/
  `promoteGeneratedItem` unchanged for a contributor-authored item —
  `contributor_id`/`brief_id` set, `risk_tier: 'not_generated'`, entry event
  `gates_passed`. The self-review exclusion
  (`assertNotOwnContribution`/`isEligibleForReviewer`) needed zero code
  changes to cover it, since both were already keyed on `contributor_id`
  since session 04. **`risk_tier !== 'low'` — not just `'high'` — triggers
  `transition()`'s `requiresSecondOpinion` guard**, so a `not_generated`
  item always needs two independent reviewers before approval, exactly like
  a high-risk generated item; a contributor's fee is gated on
  `APPROVED_STATUSES`, not on "this is the item's only decision," precisely
  because of this.
- **Every identity parameter into a decision-recording function is a
  `reviewers.id`, never a `users.id`.** `decideOnItem`, `resolveEscalation`,
  and now `createBrief`/`claimBrief`/`submitContributedItem` all take a
  reviewer id and call `loadReviewer` internally to resolve the underlying
  `users.id` — never accept a `users.id` directly from a route, even though
  the DB columns being written (`briefs.created_by`, `items.contributor_id`)
  are themselves `users.id` foreign keys. This also gets the active-reviewer
  check for free, since `loadReviewer` throws `ReviewerNotActiveError`.
- **Splitting one lump sum across several items paid one at a time, with no
  lost or overpaid remainder, needs an explicit "how many have been paid
  already" parameter — not just the total and the count.**
  `apportionBriefFeeKobo(feeKobo, itemCount, alreadyPaidCount)` floors every
  share except the last one paid, which gets the true remainder
  (`feeKobo - perItem * (itemCount - 1)`), guaranteeing the sum across every
  item exactly equals the fee regardless of payment order. `itemCount`
  alone (mirroring `apportionAuthoringCost`'s shape) is not enough once
  payments happen individually rather than all at once.
- **The diagram-request / illustration-ticket / illustrator queue sub-flow**
  (`packages/db/src/illustration-repository.ts`) is discovered per item, not
  known from the brief or objective — `objectives.requires_human_authorship`
  is one undifferentiated boolean covering three different reasons
  (diagram-dependent, reading-text, policy/current-affairs), so a
  contributor only learns "this item needs a diagram" while authoring that
  specific item. `submitContributedItem` branches on
  `draft.diagramRequest`: a diagram-needing item is inserted but left in
  `generated` status, never promoted, until `completeTicket` calls the same
  unmodified `promoteGeneratedItem`/`gates_passed` a non-diagram item
  already gets — a later trigger for an identical transition, not a new
  one. Illustrators are not a new role: `claimTicket`/`completeTicket`
  accept any active reviewer-pool account, matching the brief board's own
  "one pool, no role wall" decision — nothing was added to `PANEL_ROLES`.
  Storage is Postgres `bytea` for the contributor's sketch photo and `TEXT`
  for the illustrator's finished SVG (plain XML, not binary at all) —
  `multer` (memory storage) is the only new dependency, confined to
  `apps/api`. A completed diagram renders via `svg-data-uri.ts`'s
  `svgToImageSrc` as an `<img src="data:image/svg+xml,...">`, never an
  inline `<svg>`/`dangerouslySetInnerHTML` — a browser does not execute a
  `<script>` embedded in an `<img>`-loaded SVG the way it can in an inline
  render, worth the one extra step even for internally-vetted content.
- **An authoring response that fails strict `JSON.parse` is not
  automatically garbage — it has specific, recurring, repairable
  malformations, and `parseAuthoringResponse`'s catch-all fallback
  (`{ drafts: [], discardedCount: 0 }`) cannot tell "nothing was there"
  apart from "ten good items were there and all got silently dropped."**
  Two real incidents, same signature (a gate report with `items: []` and
  nonzero `totalAuthoringCostUsd`), two different causes: a LaTeX-style
  backslash escape (`\(...\)`, 2026-09-16) and a trailing comma before a
  closing brace/bracket (2026-10-10, hit twice in one batch). Both are
  invalid JSON but valid-looking artifacts of how an LLM writes math/JS-
  style text, not evidence of a genuinely malformed response — truly
  broken text (prose, truncation) has neither pattern to repair and still
  falls through to the same empty result. `parseAuthoringResponse`/
  `parseSolveResponse` (`tools/item-gen/src/parse-authoring-response.ts`)
  retry once with both repairs applied together before giving up; sweep
  `generated-items-raw/*-gate-report.json` for `"items": []` alongside a
  nonzero cost after any batch to catch the next one of these before it's
  forgotten.

### Approval routes

Automated gates alone may promote an item to `approved_uncalibrated` without
human review only when all three conditions hold: `risk_tier` is `low`, the
item was not selected by the sampling draw, and `independent_solve_verdict`
is `'agreed'`. Every other item requires a human decision before it can
serve to candidates: every `high` risk_tier item, any item whose
`independent_solve_verdict` is `'disagreed'`, any item selected by sampling,
and any human-authored contribution.

Every item records `approval_route` as one of `'auto_gated'`,
`'human_reviewed'`, or `'moderator_ruled'`, so the share of the live bank no
human has ever seen can be queried directly, at any time, by anyone who asks.

The quarantine rule — error reports above threshold, or discrimination below
the quality floor — applies to `auto_gated` items exactly as it applies to
every other item. Reaching the bank without a human review is not exemption
from being pulled; if anything, an auto_gated item's live performance is the
only check it has ever had, which makes that check non-negotiable.

See `docs/implementation-plan.md` section 7.14 for the full rationale.

## Mock CBT engine (candidate track, canonical session 12)

The candidate-facing exam runtime — timer, navigation, session/attempt
persistence — starts here. **Phase 1: the logic and persistence layer in
`packages/shared` and `packages/db`, fully tested.** `apps/mobile` was a
bare Expo scaffold with no SQLite or navigation library at that point, and
rule 7 already means almost none of this should be mobile-side logic
anyway. **Phase 2 (mobile-UI phase) wired this into real Expo screens** —
`expo-sqlite` (local storage) and `expo-router` (navigation), both
approved dependencies — proven by a real Metro bundle export for Android,
not just `tsc`. A synced version (real subject packs, uploaded attempts,
authoritative server rescoring) remains a deliberate, separate follow-up;
Phase 2 runs a small bundled fixture item set entirely offline.

- **Remaining time is derived, never stored as a countdown.** A session
  persists one absolute `endAt` timestamp (`packages/shared/src/exam-timer.ts`'s
  `computeSessionEndAt`); nothing about a countdown value is ever written
  to roll back, which is what makes "kill the app to pause the clock"
  impossible by construction.
- **Guarding against a backward device clock is a monotonic ratchet, not
  prevention.** `computeEffectiveNow(actualNow, lastObservedAt)` is
  `max(actualNow, lastObservedAt)` — a clock wound back can never produce
  an effective-now earlier than one already observed, so time can only
  ever appear to move forward. A legitimate forward clock correction just
  costs the candidate a little perceived time, the safe direction to err.
- **`answered` and `flagged` are independent booleans in the session
  reducer** (`mock-session-reducer.ts`), not one exclusive palette status.
  A candidate answering an already-flagged item, or flagging one they've
  already answered, is ordinary exam behaviour the palette must represent.
- **`recordAttempt` never accepts `isCorrect` from the caller.** Rule 5
  ("the server recomputes and its result wins") means correctness is
  looked up from the item's actual key server-side, on every call —
  `RecordAttemptInput` has no field for a client to claim otherwise, the
  same compile-time discipline `IndependentSolveInput`/`RevealResult`
  already established elsewhere for keeping a key out of the wrong call.
- **`exam_configs`/`subject_combinations` are the same "referenced from,
  never pointed at" shape `payment_batches` already taught this repo.**
  Both are now named explicitly in `review-queue.fixtures.ts`'s
  `TRUNCATED_TABLES` — `TRUNCATE subjects, users CASCADE` alone could never
  reach either, which would have left a stray row to collide with a later
  test's hardcoded unique value (`exam_year`+`version`, `course_name`).
- **`packages/shared/src/scoring.ts` (session 03) was never added to
  `packages/shared/src/index.ts`'s barrel export until this session** —
  nothing outside the package had needed it directly before `packages/db`'s
  new session/exam-config repositories did. A reminder that "it compiles
  inside the package" and "it's actually part of the public surface" are
  different claims; check the barrel export when a module that's existed
  for a while turns out to be needed from outside for the first time.
- **Each screen calling a hook gets its own independent instance — there
  is no shared provider in `apps/mobile` the way `AuthProvider` is one in
  `apps/admin`.** `results.tsx` calling `useMockSession()` a second time
  would get blank state, not the score `mock-session.tsx`'s own instance
  computed. The fix: pass only the session id across navigation (a route
  param) and have the results screen re-derive its score from the
  database — the one thing every screen actually shares — rather than
  attempting to carry React state across a navigation boundary.
- **`apps/mobile`'s dependency tree was never actually exercised for real
  before this session** — the original scaffold's `App.tsx` imported only
  three named exports from `react-native`, so nothing before this session
  ever bundled `react-native`'s own barrel `index.js`, `expo`'s real entry
  chain, or anything expo-router pulls in. The result: `pnpm typecheck`
  and the stub-based vitest suite were both green throughout, yet the app
  could not actually bundle for Android at all. **`tsc` and stub-level
  tests prove the code is well-typed and importable; they do not prove it
  bundles or runs.** Verifying this phase required actually running
  `npx expo export --platform android`, which is what surfaced every
  finding below — treat a real bundler/build check as part of "done" for
  any mobile change with real dependency-graph depth, not just
  `pnpm typecheck`.
- **React Native's own ecosystem under-declares a large share of its real
  runtime dependencies** (`invariant`, `nullthrows`, `color`,
  `query-string`'s own transitive chain, and many more) — a long-standing,
  well-known pain point specific to pairing React Native with pnpm's
  strict per-package isolation, not particular to this repo. A narrowly
  scoped `publicHoistPattern` was tried first and resolved 20+ individual
  packages before the chain reached entire unrelated feature surfaces
  (font assets for an `expo-router` navigation feature never used here)
  with no bounded end in sight. **Fixed with `shamefullyHoist: true` in
  `pnpm-workspace.yaml`** — keeps pnpm's real node_modules/symlink
  structure, just makes every package ambiently resolvable the way
  npm/yarn classic already does, matching what most real-world Expo+pnpm
  setups use for exactly this reason. Note this setting lives in
  `pnpm-workspace.yaml` as camelCase, not `.npmrc`'s `shamefully-hoist`,
  in this pnpm major version — confirmed by `pnpm config get
  shamefully-hoist` returning `undefined` until moved there.
- **`apps/mobile/metro.config.js` needs `unstable_enableSymlinks: true`
  for a pnpm monorepo — generic "Expo monorepo" advice
  (`disableHierarchicalLookup` alone) is written for npm/yarn's flat
  hoisting and is actively wrong for pnpm's symlinked `.pnpm` structure.**
  Without it, Metro cannot follow the symlinks pnpm's structure is built
  on, at all, regardless of hoisting. Both settings are needed together in
  the end: `unstable_enableSymlinks` lets Metro follow pnpm's real
  structure, and `disableHierarchicalLookup` (plus an explicit
  `resolver.nodeModulesPaths` naming this package's own `node_modules`
  then the workspace root's) stops Metro's hierarchical walk from
  wandering into an unrelated sibling package's `.pnpm` entry entirely —
  confirmed for real: resolving `@jamb/shared`'s full barrel export (this
  phase's first real use of it) made Metro try to bundle `vite`'s own
  `module-runner.js`, nothing this app depends on.
- **Expo Router treats every file under its routes directory as a route
  candidate, including test files.** A `.test.ts` file placed inside
  `src/app/` got swept into the bundle and failed on a devDependency
  (`vitest`'s own `expect-type`) that's never meant to ship. Test files
  live outside the routes directory entirely (`src/__tests__/`), never
  colocated with `src/app/*.tsx` the way this repo's other packages
  colocate tests with source — the one deliberate exception to that
  convention, and only because Expo Router's own file-based routing makes
  colocation actively break the build here.

## Progress sync (candidate track, follow-up to canonical session 12)

Device-to-server upload of a candidate's sessions/attempts (plan §8.3's
"progress sync" half), with the server as scoring authority (rule 5).
**Real content sync — versioned subject packs, signed/encrypted bundles,
manifest/delta downloads, entitlement revalidation (plan §8.3's other
half) — stays out of scope, its own later session;** the mobile app keeps
running on `demo-fixture.ts`'s hardcoded 20-item set.

- **Candidates cannot authenticate the way reviewers do, and were never
  meant to.** `session-tokens.ts`'s `SessionTokenPayload` is hard-typed to
  a `reviewers.id` and a `PanelRole` — a candidate is a `users` row
  directly, with no role and no separate active/suspended status to
  recheck. `candidate-tokens.ts` mirrors the same HMAC-SHA256 scheme
  (`node:crypto`, injected clock, constant-time compare) with a
  structurally different `{ userId }` payload, under its own
  `CANDIDATE_SESSION_SECRET` — deliberately not a shared secret or a
  reused payload shape, since these are different actors, not one actor
  wearing two hats.
- **Registration is lightweight phone-based identity, confirmed with the
  user, not a security-hardened auth story.** `findOrCreateCandidate`
  finds-or-creates a `users` row from `{fullName, phone, examYear}` and
  hands back a long-lived token — no password, no OTP. Anyone who learns a
  candidate's phone number could mint a token for that account; acceptable
  for an internal/beta phase, not for a public launch. Real signup,
  payments and entitlements remain their own later canonical session.
  Mirrors `auth.ts`'s own pattern for *where* a token gets signed: the
  `/candidate/register` route signs it itself (via `signCandidateToken`),
  not `apps/api/src/index.ts`'s service-wiring layer — `register`'s own
  service method returns only `{ userId }`.
- **No new Postgres migration was needed.** `sessions.sync_state`,
  `sessions.client_session_id`, and `attempts.idempotency_key` have
  existed, unused, since session 12. Candidate registration only reads and
  writes `users`' existing columns. This mattered for real: this branch
  was cut from `main` while PR #19 (the illustration-ticket sub-flow) was
  still open, and needing no new migration number meant no collision to
  reconcile when both eventually merge.
- **A disclosed limitation, not silently patched around:**
  `attempts.item_id REFERENCES items(id)` and `scoreSession`'s
  `loadExamConfigForUser` both require real rows. `demo-fixture.ts`'s item
  ids (1–20) and `DEMO_EXAM_CONFIG` match nothing in the database —
  `DEMO_EXAM_CONFIG_ID = 0` is a sentinel that will never resolve, on
  purpose. Uploading a demo session fails cleanly (a 400 from the route's
  own `examConfigId` validation, or a server-side FK violation) rather
  than corrupting anything. The sync *mechanism* is proven correct against
  realistically seeded data instead — see
  `candidate-repository.integration.test.ts`'s end-to-end test, built the
  same way `exam-session.fixtures.ts` already seeds a real exam world for
  session 12's own tests. Real content sync is what will eventually close
  this gap, not a fix folded into this session.
- **`secondsTaken` is derived, not measured, and says so.** The mobile app
  has no per-question stopwatch. `buildAttemptUploadPayloads`
  (`packages/shared/src/candidate-sync-policy.ts`) approximates it as the
  elapsed time since the previous local progress event (or since the
  session started, for the first one) — a flag-only event still advances
  this clock, since time passed either way, but only an event with a real
  `chosenOption` produces an upload payload, matching what
  `recordAttempt` accepts. Chosen deliberately as an honest proxy rather
  than a fabricated-precision measurement, since nothing downstream reads
  `attempts.seconds_taken` back for scoring today (`ScoringAttempt` omits
  it entirely) — if that ever changes, this approximation is the first
  thing to revisit.
- **Every step of an upload retry is idempotent, so a failed sync retries
  the *whole* sequence from the top rather than tracking partial
  progress.** `sync.ts`'s `syncPendingSessions` calls
  `startSession`→`recordAttempt` (per answer)→`endSession`+`scoreSession`
  in order for every not-yet-`synced` local session, on every call,
  relying entirely on `startSession`'s (`client_session_id`) and
  `recordAttempt`'s (`idempotency_key`) own conflict-then-lookup
  idempotency — already proven server-side since session 12 — rather than
  inventing a new "resume from step 3" bookkeeping scheme. A local
  attempt's `idempotency_key` is generated once, at write time
  (`recordLocalProgressEvent`), and never regenerated on retry, the same
  discipline `apps/admin`'s `PendingDecision.idempotencyKey` already
  established.
- **No connectivity-detection library was added.** No `NetInfo` package
  exists anywhere in this repo. Rule 1 already means the exam itself never
  depends on connectivity; sync is triggered opportunistically (after a
  session ends, and again on every app launch) and a failed fetch simply
  leaves `sync_state` unchanged for the next trigger to retry. A live
  "sync now" indicator can be added later without changing this mechanism.
- **`generateSyncId`** (`packages/shared/src/sync-ids.ts`) builds a
  v4-shaped UUID from an injected `random: () => number` rather than
  `crypto.randomUUID()` — Hermes (this app's JS engine) is not a safe
  assumption for that global, and the injected-randomness rule applies
  here exactly as it does to `permuteToRebalance`'s shuffle: the point is
  reproducibility in a test, not cryptographic unguessability, since a
  sync id only needs to avoid colliding within one device's own usage.

## Content sync (candidate track, follow-up to progress sync)

Plan §8.3's server-to-device half — subject packs delivered from the
approved item bank to the mobile app. **The plan's own vision for this
(§8.2, §8.3, §11) describes infrastructure this repo doesn't have and
shouldn't build in one session:** Redis, S3-compatible storage with a CDN,
OTP auth, a payments gateway, device-bound DRM encryption. Every session
touching plan §8 has scaled that ambition down to something proportionate
and said so explicitly; this one does the same.

- **Two real findings from direct database inspection, not assumption,
  that shaped the whole scope.** (1) Only English and Biology have any
  approved content — a live count found 94 approved items total, zero in
  Chemistry, Mathematics or Physics (every row there is still `generated`,
  never reviewed). A full 4-subject Mock blueprint cannot be assembled
  from real content yet, regardless of what sync delivers. (2)
  `subject_combinations` has zero rows in the dev database, and every
  `users` row is a reviewer/contributor identity, not a real candidate —
  so `loadExamConfigForUser` (session 12) would throw for any real
  candidate today; there is no assignable blueprint at all, separate from
  the content gap. **Given both, this work targets Practice mode
  (plan §6.1: one subject, immediate feedback, no timer/blueprint), not
  Mock mode** — the existing Mock CBT demo (`useMockSession.ts`,
  `mock-session.tsx`) is untouched and still runs on `demo-fixture.ts`.
- **A security flaw caught during implementation, not shipped:** the
  original design signed each pack with HMAC (mirroring
  `session-tokens.ts`) for the mobile client to verify. HMAC is symmetric
  — a client-side verifier needs the same secret the server signs with,
  which means embedding it in the app bundle, which anyone can extract
  and use to forge a pack exactly as easily as the server signs one. That
  is not an integrity check, it is the appearance of one. Removed
  entirely rather than shipped as security theater — see
  `content-pack-policy.ts`'s `SubjectPack` doc comment for the full
  reasoning and what real client-verifiable signing would actually need
  (asymmetric keys, a Hermes-compatible verify path). The honest integrity
  story for now is HTTPS transport plus an authenticated download, stated
  as what it is rather than dressed up as more.
- **`scoreSession` unconditionally required a `subject_combination_id`
  that no real candidate has — a second real gap, found while wiring
  Practice mode's own sync path, not specific to Mock.** Bundling
  `endSession`+`scoreSession` on every `/candidate/sessions/:id/end` call
  (progress sync's own design) meant a Practice session would hit the
  identical wall the Mock demo already does. Fixed by making `endSession`
  return the session's own `mode` (`RETURNING mode`), so
  `apps/api/src/index.ts`'s wiring only calls `scoreSession` for `mock`;
  a `practice` session's `/end` returns `null` — there is no aggregate
  score to compute server-side for a single subject the way there is for
  a full blueprint, and Practice's "immediate feedback" (plan 6.1) is
  already local and per-item. `CandidateSyncService.endSession`'s return
  type is `ScoreResult | null` accordingly.
- **A subject pack's version is a deterministic fingerprint, not a
  manually-incremented counter, and deliberately not a cryptographic
  hash either.** `computePackVersion` (`packages/shared/src/content-pack-policy.ts`)
  joins `itemId:version` pairs (sorted, so query order never matters) —
  changes automatically whenever an item is added, removed, or edited
  (`items.version` already bumps on `edit_and_approve`), so no call site
  anywhere has to remember to bump a separate counter, the same class of
  bug the "column existing is not a column being written" entry above
  already warns about. Not a hash: `packages/shared` is imported by
  `apps/mobile`'s Hermes runtime, where `node:crypto` isn't available —
  the same constraint `sync-ids.ts`'s `generateSyncId` already works
  around.
- **A redownload is always a full replace, never a merge or a diff** —
  `saveSubjectPack` (`apps/mobile/src/lib/database.ts`) deletes a
  subject's entire local item set and reinserts it whenever the version
  changes. A deliberate simplification of plan 8.3's "requests deltas"
  language, proportionate at today's item counts (under 100 total); worth
  revisiting only if the bank grows enough for it to matter.
- **`recordLocalProgressEvent` no longer looks up correctness itself** —
  it used to call `findDemoItem` internally, which only knows
  `demo-fixture.ts`'s fictional items. Now the caller supplies
  `subjectId`/`isCorrect` directly, so the same append-only local-attempts
  table serves both Mock mode (`useMockSession.ts`, still resolving
  against `demo-fixture.ts`) and Practice mode (`usePractice.ts`,
  resolving against the newly downloaded `local_items`/`local_item_options`)
  without the storage layer needing to know which content source is in
  play.
- **Deferred, explicitly, same as the signature above:** real
  gzip/brotli compression (today's total payload is under 100KB, nowhere
  near the 25MB/subject budget the plan worries about at real scale),
  encryption-at-rest/device-bound keys, and entitlement gating
  (`users.entitlement_status` stays completely unused, exactly as before).
  A real Mock session for a real candidate still needs
  `subject_combinations` seeded and a subject-selection/onboarding step —
  neither exists, and neither is a sync problem to fix here.

## Subject-combination onboarding (candidate track, follow-up to content sync)

The structural prerequisite content sync's own build-log entry named as
the real blocker to Mock mode for a real candidate — `subject_combinations`
had zero rows, and `loadExamConfigForUser` throws without a
`users.subject_combination_id` that nothing before this ever set.

- **Seed data uses only the 5 subjects already seeded** (`Use of English`,
  `Mathematics`, `Physics`, `Chemistry`, `Biology`, confirmed by a live
  database read) — no subject invented to make a combination "work."
  `seed.ts`'s `seedSubjectCombinations()` (idempotent upserts, the same
  `ON CONFLICT ... DO UPDATE` style every other seed function in that file
  already uses) seeds six real, standard JAMB course names across two real
  elective sets. **This does not make any combination content-complete**:
  every one still needs at least one elective subject with zero approved
  items today (content sync's own finding). That gap is unaffected by
  this work on purpose — this session fixes the structural prerequisite
  only, which is what lets Mock mode start working automatically the
  moment enough subjects have approved content, with no further
  onboarding/sync code needed then.
- **Freely reassignable, deliberately.** `setCandidateSubjectCombination`
  has no "already chosen" guard — a candidate changing their mind about
  their course before ever sitting a real exam isn't a scenario worth
  defending against, matching how every other candidate-facing write in
  this app stays simple rather than guarding against a problem that
  doesn't exist here.
- **An unknown combination id is a domain error like any other in this
  codebase, not a specially-mapped status code.** `SubjectCombinationNotFoundError`
  propagates through `next(error)` to Express's default 500, the same as
  `BriefNotClaimableError`/`IllustrationTicketNotClaimableError` already
  do — only `ReviewerNotActiveError` and `MulterError` get the one-place
  treatment in `app.ts`'s error middleware, because those two are genuine
  cross-cutting concerns touching every route of their kind. A
  single-route domain error doesn't earn that treatment just because it
  would be nicer as a 400.
- **`local_candidate.subject_combination_id`/`course_name` are
  denormalized locally purely for display** ("your course: X" on Home,
  without a round trip) — the server's `users.subject_combination_id`
  stays the one authoritative copy that `loadExamConfigForUser` actually
  reads; nothing client-side is ever trusted to decide what a candidate
  may do.

## Mock-exam readiness by subject combination (content-lead dashboard, follow-up to subject-combination onboarding)

The content-lead dashboard showed queue depth and item counts *per subject*,
but nothing answered the actual open product question ("can a real
candidate in this course sit a full Mock exam today?"). `content-readiness-policy.ts`
(`packages/shared`) + `content-readiness-repository.ts` (`packages/db`) add
that, composed into `ContentDashboard.subjectCombinationReadiness`.

- **Deliberately subject-level, not objective-level.** `gap-detection-policy.ts`
  already answers the finer-grained "which objectives need a brief"
  question for the brief board. This is a coarser, faster "is this course
  ready" signal — comparing each subject's total approved-item count
  against the active exam blueprint's role-level requirement, not
  per-objective coverage. It's a prioritization aid, not a fix for
  reviewer throughput — it doesn't move any item through review faster.
- **`packages/shared` has zero runtime dependencies** — confirmed via its
  own `package.json` before writing anything, because the natural
  signature for the new pure function would have imported `packages/db`'s
  `SubjectCombinationSummary` type, which is backwards. Fixed by declaring
  a structurally-identical input type independently in `packages/shared`;
  `packages/db`'s real `listSubjectCombinations()` result passes through
  with no conversion code, by structural typing — the same shape
  `gap-detection-policy.ts`'s `ObjectiveCoverage` already established.
- **`exam-config-repository.ts`'s `loadExamConfigForUser` had an
  un-extracted, non-candidate-specific first step** (fetch the active
  `exam_configs` row + its `exam_config_subject_rules`) that the readiness
  feature also needed, for every combination at once rather than one
  candidate's. Extracted into `loadActiveExamConfigRules`, called by both;
  `loadExamConfigForUser`'s own signature, return shape, and behavior
  (including its throw when nothing is active) are unchanged — its 3
  existing integration tests exercise it end-to-end and catch any
  regression, and a new test now explicitly locks in the "throws when
  nothing is active" behavior it always implicitly depended on but never
  had a test of its own.
- **A composed metric that can throw must not take down the whole
  dashboard over a case that isn't actually an error.** `loadActiveExamConfigRules`
  throws when no `exam_configs` row is active (correct for
  `loadExamConfigForUser`, where a candidate genuinely cannot get a
  blueprint). `subjectCombinationReadiness` (`content-readiness-repository.ts`)
  is a dashboard metric among several, so it checks
  `loadActiveExamConfigId()` first (already returns `null` gracefully,
  exactly for this) and short-circuits to `[]` rather than calling the
  throwing function unconditionally — "nothing to report yet" is not the
  same failure mode as "the whole dashboard is broken."
- **Adding a required field to `ContentDashboard` breaks every existing
  object literal built against that type, not just the one component
  being extended.** Five test files construct one directly
  (`apps/admin/app/content-lead/page.test.tsx`, `apps/admin/src/lib/api-client.test.ts`
  ×2, `apps/api/src/routes/content-lead.test.ts` ×2,
  `apps/admin/src/hooks/useContentLeadDashboard.test.tsx`) — all five
  needed `subjectCombinationReadiness: []` added to compile, a pure ripple
  with no behavior change, since the route/hook/client are confirmed
  generic pass-throughs of the whole object.

## Real Mock exam (candidate track, T3)

The full Mock runs on downloaded questions. This supersedes every earlier
line here saying Mock mode runs only on `demo-fixture.ts`; that fixture is
now the labelled Demo and nothing else.

- **A short paper is never built.** `mock-paper-policy.ts`
  (`packages/shared`) locks the full mock until every subject meets the
  blueprint, and reports what each one lacks.
- **Questions are spread evenly across topics** because no official topic
  weights are available. If the syllabus supplies them, change
  `selectForSubject`, not its callers.
- **A paper is a full copy of its questions, not a list of ids.** A pack
  redownload replaces `local_items` wholesale, even on the relaunch that
  resumes an exam. The paper is saved *before* its session row, so a crash
  between the two leaves an unused paper, never an exam with no questions.
- **A saved blueprint carries its `subjectCombinationId`** and is ignored if
  the candidate's course differs.
- **A session is scored under its own `exam_config_id`**, not whichever is
  active at upload: an exam sat offline can arrive after the format changes.
- **Questions with a diagram are left out of mocks** until the app can draw
  one. They do not count towards readiness on the device, so the content-lead
  dashboard (which counts them) can say "ready" slightly before a phone does.
- **Exam start and resume live in `apps/mobile/src/lib/mock-exam.ts`, not the
  hook,** so `mock-exam.test.ts` can run the release-gating scenario through
  the real storage code, with `node:sqlite` standing in for `expo-sqlite`.
  Use the same approach for new local-storage behaviour.

## Deployment (Railway, first real deploy — follow-up to mock-exam readiness)

`apps/api` and `apps/admin` are live on Railway (one project, `production`
environment), pointed at the same Supabase database the rest of this
project already uses. Never deployed anywhere before this — no Dockerfile,
no deploy config, no deploy step in CI existed in this repo's history.

- **A workspace package with no compiled output cannot be run from a
  `tsc` build's output, even if a `build` script exists and nominally
  "works."** `apps/api`'s `build` script was removed, not fixed, when
  Railway's auto-detection surfaced a real `rootDir` bug in it
  (`TS5011`) that had simply never been exercised before — fixing that
  error would still produce a `dist/index.js` that fails at runtime,
  since `@jamb/db`/`@jamb/shared` are raw TypeScript everywhere with no
  compiled output of their own. `apps/api`'s `start` script runs `node
  --import tsx src/index.ts`, the same mechanism `dev` already used.
- **Railway's per-service `build.buildCommand`/`deploy.startCommand`
  are explicit, persisted overrides set once at service creation — not
  live re-detection on every deploy.** Both services here were pinned
  to their `dev` script from whenever they were first created, and
  stayed pinned there regardless of what `package.json` said
  afterward. Check `railway environment config --json` before assuming
  a `package.json` script change alone will change what actually runs.
- **`railway environment edit --service-config <svc> <path> <value>`
  (the dot-path form) can report success — even an explicit `"no
  changes to apply"` — without actually persisting anything**, in the
  CLI version used here. The JSON-patch form (`railway environment edit
  --json` with a heredoc) is what actually committed the same change.
  Always verify with a fresh `railway environment config --json` read
  after any edit — a clean exit code is not confirmation.
- **`railway redeploy` reuses the existing build artifact.** If the
  most recent deployment never produced a working build (as here — the
  first attempt failed before producing anything usable), `redeploy`
  just reproduces that same failure under a new deployment ID, which
  reads as progress but isn't. `railway up` (a real fresh build from
  current source) is what actually exercises new config or source
  changes — use it, not `redeploy`, after a config or code fix.
- **A reviewer account with `role: 'content_lead'` has full reviewer
  access, not reduced access** — confirmed directly before provisioning
  one: `requireContentLead`/`requireModerator` gate only the
  content-lead/moderator-specific routes (`/content-lead/*`), and the
  plain `/review/*` claim-and-decide routes have no role check at all,
  matching the brief board's own "one pool, no role wall" precedent.
  One account can review items and see the content-lead dashboard.
- **Verification for a deployment means a real request through the
  real path, not "the build succeeded."** `apps/admin` proxies through
  `next.config.mjs`'s rewrites, so the thing actually worth confirming
  is a login through `${ADMIN_URL}/api/review/login`, not just a direct
  call to `${API_URL}/review/login` — the two can differ if `API_BASE_URL`
  is wrong, stale, or the rewrite itself is misconfigured.

## Reviewer account management (review panel, follow-up to deployment)

Content leads create, reset and suspend panel accounts at
`/content-lead/reviewers` — the replacement for provisioning reviewers by
hand in the database. Plan 7.8's self-service application form and
calibration set are still not built; every account created here starts
`active`.

- **A content lead can manage every panel role except their own.**
  `ASSIGNABLE_REVIEWER_ROLES` (`packages/shared/src/reviewer-account-policy.ts`)
  excludes `content_lead`, and `isManageableAccount` refuses both a
  `content_lead` target and a `removed` one — otherwise any content-lead
  session could take over any other by resetting its password, and a
  status button could undo `sweepReviewerAccuracy`'s removal for
  sustained accuracy failure. Content-lead accounts stay a direct
  database action, on purpose.
- **A temporary password is returned exactly once and never stored in
  plain text.** Generated in `packages/db` (`temporary-password.ts`,
  `node:crypto`'s `randomInt` as the default of an injected picker — this
  value *is* a credential, unlike `generateSyncId`), hashed before
  storage, sent with `Cache-Control: no-store`, and flagged
  `reviewers.must_change_password` (migration `0023`).
- **The forced first-login change is a client-side gate, deliberately.**
  `PasswordChangeGate` (root layout) renders nothing but
  `/account/password` for a must-change session — nothing in place of the
  page, so no page's data-fetching effect fires first. The API does not
  refuse a must-change session: whoever holds the temporary password
  could change it themselves anyway, so server enforcement would protect
  nothing; the point is only that the content lead never learns the
  password the reviewer settles on.
- **A phone or email already belonging to *any* user — a candidate
  included — is rejected, never attached to.** A mistyped number must not
  hand reviewer access to a stranger's account. Detected from the
  database's own constraint names (`users_phone_key`, `users_email_key`,
  `reviewer_subjects_subject_id_fkey`), not a check-then-insert, so two
  content leads racing on one number still get a clean `phone_taken`.
  Email is required for a new account; phone is matched exactly at login
  and not normalised (`0803…` ≠ `+234803…`) — normalising it is a change
  to candidate registration too, not one to make here alone.
- **A wrong current password on `/review/change-password` is a 400, not
  a 401** — the session is still valid, and the admin client treats any
  401 as "log me out".
- **`homeRouteFor` (`apps/admin/src/lib/home-route.ts`) is the one rule
  for where a signed-in session lands.** It also explains the
  "unexplained" `content_lead` → `/content-lead` landing the visual
  redesign's build-log entry recorded: `app/login/page.tsx`'s own
  already-signed-in effect did it, racing `LoginForm`'s `replace('/')`.
  Both now route through `homeRouteFor`, so they agree.
- **In-app navigation is `router.push`, never `<a href>`.** The session
  lives only in memory (`AuthProvider`), so a full page load signs the
  user out — which is also why the content-lead dashboard and review
  header carry buttons to these screens rather than expecting anyone to
  type a URL.
- **`signOut()` and `logout()` are different on purpose.** `logout()`
  runs on a 401 — the same reviewer's expired session — and must leave
  the device's offline cache and upload queue intact for when they sign
  back in. `signOut()` (the `SignOutButton`) is a deliberate hand-over: it
  clears the device's `OfflineStore` first, because queued work carries no
  reviewer id and uploads under whoever is signed in — the next person's
  session would have it refused as `not_claimed_by_you` and dropped, and
  they'd be served the previous reviewer's claimed items. With work still
  queued, `SignOutButton` warns and lets the reviewer choose (confirmed
  with the user: warn, not block). Bearer tokens are stateless, so signing
  out cannot revoke a token server-side; it only discards it from memory.

## Local-first generation pipeline (follow-up to reviewer account management)

`tools/item-gen` moved off metered per-token APIs entirely — authoring and
the independent solve now run through the user's own ChatGPT/Claude
subscriptions via headless `codex exec`/`claude -p`, embeddings run
locally (no API key for either), and generation + review both moved back
to local Postgres, with a new one-way sync tool publishing only approved
items to the production (Railway/Supabase) database.

- **Deliberate tradeoff, confirmed with the user before starting**: the
  Railway-hosted admin app (where another reviewer's `content_lead`
  account was provisioned in the deployment session) stops receiving new
  `pending_review` items, since the sync script only ever pushes
  already-approved ones. Railway becomes a read mirror of approved
  content for now; reviving multi-reviewer remote review is a separate,
  later session, not something this one tried to half-solve.
- **Every real CLI flag/output shape here was verified against the actual
  installed CLIs before writing a single parser against it** — not
  assumed from training-data memory, which would have been meaningfully
  wrong in at least two places (see the next two bullets). `codex login
  status`/`claude auth status` confirmed both were signed in via
  subscription (ChatGPT, Claude Pro respectively) before any of this was
  built.
- **`codex exec --output-schema <file>` gives real, server-side
  JSON-Schema-enforced output** (OpenAI's structured-outputs feature) —
  a genuine reliability upgrade over the old prose-instructed "Return
  ONLY valid JSON," not just a provider swap. Two hard constraints
  confirmed by real failing calls, not docs: the schema root must be
  `type: "object"` (a bare top-level array gets a real 400, "schema must
  be a JSON Schema of 'type: \"object\"'"), and every key in `properties`
  must also appear in `required` (a non-required key gets its own real
  400) — a field that's genuinely optional in content (the correct
  option's own `distractor_rationale` entry) is expressed as
  `type: ["string", "null"]` and required-but-nullable instead, confirmed
  to work. See `authoring-schema.ts`'s own doc comment.
  `parseAuthoringResponse`'s top-level contract changed from a bare array
  to `{"items": [...]}` to match — its per-item parsing (`tryParseDraft`)
  is otherwise unchanged, and so is its LaTeX-escape/trailing-comma repair
  logic (still needed: the schema constrains *shape*, not whether the
  model writes a raw invalid backslash inside a string value).
- **Both CLIs report a dollar cost that is not what gets billed under a
  subscription, confirmed by real calls, not assumed.** `claude -p
  --output-format json` reported `total_cost_usd: 0.32` and a per-model
  `costUSD` breakdown for a one-line trivial reply — a list-price
  *estimate* driven by ~40K tokens of this CLI's own fixed tool/
  system-prompt overhead, never what a Pro-subscription call actually
  costs. `codex-cli-client.ts`/`claude-cli-client.ts` never read either
  figure. `item-gen-cost.ts`'s `MODEL_PRICING` gets two new keys
  (`'codex-cli'`, `'claude-code-cli'`), both pinned to exactly `$0` —
  required no change to `computeCallCostUsd`/`apportionAuthoringCost`'s
  own logic at all, since both already only guard against a *negative*
  cost, not a zero one.
- **`--bare` mode on `claude` must never be used here** — its own
  `--help` text states it forces `ANTHROPIC_API_KEY`/`apiKeyHelper` auth
  and never reads OAuth/subscription credentials, which would silently
  reintroduce metered billing, exactly what this migration exists to
  remove.
- **The prompt always travels over stdin, never as a CLI argument** —
  confirmed necessary, not just cleaner: this pipeline's prompts contain
  backslashes, `{{OPTION:A}}`-style braces, currency symbols and
  newlines, none of which survive a shell command line intact.
- **Windows-specific, confirmed by a real `ENOENT` and a real corrupted
  path, not assumed:** `codex`/`claude` resolve to npm-installed `.cmd`
  shims, which `child_process.spawn` cannot execute without `shell:
  true` — but Node does not escape array arguments under `shell: true`
  (its own `DEP0190` deprecation warning says so), and this repo's own
  path (`...\Saka Shittu Adeyemi\...`) contains a space, which silently
  split into multiple argv entries on the far side without manual
  quoting. `cli-exec.ts`'s `quoteForWindowsShell`, applied only on
  `win32`, is the fix — POSIX never needs `shell: true` at all, so it
  stays as simple as `shell: false` already was there. Verified for
  real through the actual Node `child_process.spawn` path (not a shell
  pipe) that Unicode (minus signs, superscripts) decodes correctly with
  no mojibake — an earlier mojibake sighting turned out to be an
  artifact of a bash/python test pipeline, not a real bug in the actual
  implementation path.
- **The embedding-dimension break this migration causes is real, not
  hypothetical, and only gets the required defensive fix, by the user's
  own choice — a backfill is a deliberate, separate follow-up.** Voyage's
  existing live-bank embeddings are a different size than the new local
  model's (`Xenova/all-MiniLM-L6-v2`, 384-dim); `cosineSimilarity` already
  throws on a length mismatch, which would otherwise crash the very first
  duplicate check against any pre-existing item in a subject with real
  content. `processOneItem`'s duplicate loop now skips (never compares
  against) a mismatched-dimension candidate and counts it —
  `GateReport.legacyEmbeddingsSkipped`, the "a silent failure needs a
  counter" rule applied here. Confirmed for real: a live run against
  objective 281 (Use of English, which already has real approved
  content) correctly skipped 75 legacy-dimension embeddings rather than
  crashing.
- **`local-embedding-client.ts` splits the untestable real model load
  (`loadLocalEmbedder`, downloads/loads the ONNX model once per process)
  from the testable post-processing (`createLocalEmbedder`, injected with
  the loaded extractor function)** — the same split `cli-exec.ts`'s
  `realRunCli`/`RunCliImpl` and `openai-client.ts`'s own `fetch`
  dependency already established. The integration test suite never loads
  a real model and so never needs network access to a model host.
- **`tools/sync-to-production` is a new package, not a mode of
  `tools/item-gen`** — a genuinely different operational concern (publish
  already-settled rows once in a while, not part of the generation loop),
  with its own two-pool CLI entrypoint. Its database access
  (`sync-repository.ts`) lives in `packages/db`, not in the tool itself,
  matching `item-generation-repository.ts`'s own precedent — "database
  access through the repository layer only" applies here too, even though
  no route handler is involved.
- **Two independently-seeded databases cannot be trusted to share numeric
  ids for the same conceptual objective — confirmed for real, not just in
  theory**, by actually creating a second local database, running the
  *same* `seed.ts`, and finding English's subject id is `282`/objective
  `281` on one and `1`/`1` on the other. `resolveHierarchyIdsByNaturalKey`
  resolves by `subject.name > topic.name > subtopic.name >
  objective.description` instead of ever copying a raw foreign-key value
  across, and throws loudly (naming the missing path) on a miss rather
  than guessing.
- **The sync upsert's `DO UPDATE SET` column list is deliberately split,
  and this is the design's single most important correctness property:**
  content columns (`stem`, `explanation`, `options`, `provenance`,
  `version`, …) are always overwritten; `status`, `approval_route`,
  `reviewer_id` and `reviewed_at` are never referenced in it at all — not
  even via `COALESCE`. Once an item is live on the target, its own real
  traffic can legitimately move `status` (the accuracy-threshold sweep's
  quarantine rule, for instance) — a naive upsert that reset `status`
  back to the source's "approved" on every re-sync would silently
  un-quarantine a live item the target's own quality gates correctly
  pulled. `reviewer_id` is never written on *either* path (absent from
  the INSERT column list too) — the source's local reviewer id has no
  meaning as a foreign key into the target's own `users` table; the local
  reviewer identity and timestamp are instead folded into
  `provenance.syncedFrom` (JSONB, no FK constraint) for audit only.
- **Idempotent by construction, reusing an existing column rather than
  adding one**: `items.external_ref TEXT UNIQUE` already existed exactly
  for this ("stable external key... so imports and the seed script can
  upsert idempotently," `migrations/0005_items.up.sql`) and `seed.ts`
  already uses it this way. The sync sets `external_ref = 'local:' +
  localItemId` and upserts on it — no new migration needed.
- **Disclosed limitation, not silently patched around**: the sync is
  additive/updating only, never retractive. An item approved, synced, and
  later rejected/quarantined *locally* stays live on the target
  indefinitely until a future session adds retraction logic.
- **Verified end-to-end for real, twice** — once against the real local
  dev database alone (a genuine Codex/Claude/local-embedding-model run
  produced a correctly-formed, auto-gated item at exactly $0.0000 cost),
  and once again by syncing 95 real approved items, including that one,
  to a second, genuinely independently-seeded local database standing in
  for production — never against the real shared Railway/Supabase
  database, to avoid touching a live system other reviewers and the
  deployed admin app depend on without the user explicitly asking for
  that specific step.

## How I want you to work

- Ask before installing a new dependency
- Propose a plan before writing code for any task touching more than 3 files
- When a decision isn't covered here or in the plan, stop and ask — don't
  invent a convention
- Update this file when we agree a new convention
- Run the test suite before saying a task is done
- Never push to main. Never open a PR without showing me the diff first.
  Pushing a feature branch is fine.
- For a new pure logic module in `packages/shared`, write the tests first
  and show them before implementing.
- Before starting any session's work, confirm the working branch descends
  from the current merged `main` — session 07 was built on a `main` that
  didn't yet have session 06b's auth work, forcing a same-session merge to
  reconcile the two before the PR could land. Check `git merge-base` (or
  equivalent) against `origin/main` first, not after hitting a conflict.
