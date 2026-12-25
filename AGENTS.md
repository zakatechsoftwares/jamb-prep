# AGENTS.md: working agreement for every coding agent

Two agents work on this repo: **Claude Code** and **Codex (ChatGPT)**. They
cannot see each other's chats. This repo is the only thing they share, so
anything the other agent needs to know must be committed here.

## Before any task

1. Read `docs/handoff.md`: who owns what, and what is next.
2. Read the sections of `CLAUDE.md` for the area you will touch. It is about
   77 KB, too long to load whole as instructions. List its headings with
   `git grep -n "^## " CLAUDE.md`, then read the relevant ones. Always read
   "Non-negotiable architectural rules", "Code conventions" and "How I want
   you to work". They bind Codex exactly as they bind Claude Code.
3. Read the plan section the task cites in `docs/implementation-plan.md`.
   The plan is the source of truth. If something conflicts with it, stop and ask.
4. In `apps/admin`, also follow `apps/admin/AGENTS.md`.

## Rules most easily broken

- Attempts are append-only. Never update or delete an attempt row.
- Practice, mocks, scoring and review must work with no network.
- The server is the scoring authority. Never trust a client's `isCorrect`.
- No business logic in `apps/mobile`. It belongs in `packages/shared`.
- No raw SQL in route handlers. Use the repositories in `packages/db`.
- Exam numbers (items, minutes, marks) come from `exam_configs`, never code.
- TypeScript strict, no `any`. Inject the clock and randomness.
- Every migration has an `up` and a `down`.
- Ask before adding a dependency, and propose a plan before any task that
  touches more than 3 files.
- This repo is public. Never commit keys, passwords, real user data or
  generated question banks.

## Working at the same time

- **One task, one owner, one branch, one PR.** Claim the task in
  `docs/handoff.md` as the first commit on your branch.
- Branch from the latest `origin/main`. Name it `claude/<task>` or
  `codex/<task>`, for example `codex/T1-admin-fixes`.
- Never push to `main` and never commit to the other agent's branch.
- **Only one open branch at a time may add a migration** or edit
  `packages/shared/src/index.ts`. Hold that lock in `docs/handoff.md`.
- Show the owner the diff before opening a PR. The agent that did not write
  it reviews it, and the owner merges.
- Do not reformat or refactor files outside your task.

## Checks before saying "done"

```
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm test
```

**Danger:** `pnpm test` erases the database it points at. `DATABASE_URL` must
name a separate test database (`jamb_prep_test`), never `jamb_prep`, and that
database needs `pnpm --filter @jamb/db migrate:up` first. If you have no
database, run the packages that need none and say which tests you skipped.

For mobile changes, also run `npx expo export --platform android` in
`apps/mobile`. Typecheck and tests alone do not prove that the app bundles.

## When you finish or stop

Update your task in `docs/handoff.md`, on your own branch: status, what
changed, what you tested, what is unfinished, and any decision needed. Add an
entry to `docs/build-log.md` for completed work. Put lasting conventions in
`CLAUDE.md`, not here.
