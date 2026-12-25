import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  applyMockSessionEvent,
  computeEffectiveNow,
  computeRemainingSeconds,
  generateSyncId,
  hasExpired,
  type MockSessionState,
  type OptionLabel,
} from '@jamb/shared';
import {
  endLocalSession,
  recordLocalProgressEvent,
  updateLastObservedAt,
  type MockPaper,
  type MockPaperQuestion,
} from '../lib/database';
import {
  resumeMockExam,
  startMockExam,
  type MockKind,
  type RunningMock,
} from '../lib/mock-exam';
import { syncPendingSessions } from '../lib/sync';

/**
 * The mock-session orchestrator, styled after
 * apps/admin/src/hooks/useReviewFlow.ts: owns applyMockSessionEvent's state
 * via a plain useState (there is nothing here `useReducer` gains over it,
 * since every dispatch is preceded by an async SQLite write this hook must
 * await first), performs the I/O (SQLite, not fetch), and dispatches an
 * event only once that write has actually completed -- rule 3 ("every
 * answer is committed to local storage before any state update"),
 * literally in that order, not fire-and-forget.
 */

const TICK_MS = 1000;
const PERSIST_LAST_OBSERVED_EVERY_MS = 10_000;

function isCorrectChoice(question: MockPaperQuestion, option: OptionLabel): boolean {
  return question.options.some((candidate) => candidate.isCorrect && candidate.label === option);
}

export type MockSessionPhase = 'loading' | 'not_started' | 'in_progress' | 'finished';

export interface UseMockSessionResult {
  phase: MockSessionPhase;
  session: MockSessionState | null;
  /** The questions and exam format of the exam under way; null until one has started. */
  paper: MockPaper | null;
  remainingSeconds: number;
  /**
   * Set once `phase` becomes 'finished' -- the results screen navigates to
   * by this id and reloads the score itself from the database, rather than
   * this hook passing `score` across screens. Each screen that calls
   * `useMockSession()` gets its own independent hook instance (there is no
   * shared provider), so any state produced here would not otherwise be
   * visible on a different screen -- the database is the one thing both
   * screens genuinely share.
   */
  sessionId: number | null;
  /** Set when an exam could not be started or reopened, in words for the candidate. */
  error: string | null;
  startSession: (kind: MockKind) => Promise<void>;
  /** Ends the exam early, at the candidate's own request. */
  submit: () => Promise<void>;
  selectOption: (itemId: number, option: OptionLabel) => Promise<void>;
  toggleFlag: (itemId: number) => Promise<void>;
  navigate: (itemId: number) => void;
}

export function useMockSession(): UseMockSessionResult {
  const [phase, setPhase] = useState<MockSessionPhase>('loading');
  const [session, setSession] = useState<MockSessionState | null>(null);
  const [paper, setPaper] = useState<MockPaper | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [sessionId, setSessionId] = useState<number | null>(null);

  // Mutable, non-rendered session bookkeeping the tick interval and the
  // I/O callbacks below need, but which shouldn't itself trigger a render.
  const sessionIdRef = useRef<number | null>(null);
  const endAtRef = useRef<Date | null>(null);
  const lastObservedAtRef = useRef<Date | null>(null);
  const lastPersistedAtMsRef = useRef(0);
  const questionsRef = useRef<ReadonlyMap<number, MockPaperQuestion>>(new Map());
  const startingRef = useRef(false);
  // The timer and the Submit button can both end the exam; only the first
  // may, so the recorded end time is never overwritten.
  const finishedRef = useRef(false);

  // The "latest ref" pattern from useReviewFlowKeyboard.ts: selectOption/
  // toggleFlag are async and need the *current* session state to read
  // existing flag/answer state before writing, without depending on
  // `session` in their own useCallback deps (which would change their
  // identity every render `session` changes, exactly the churn CLAUDE.md's
  // "widening a useCallback's deps" entry warns about).
  const sessionStateRef = useRef(session);
  useLayoutEffect(() => {
    sessionStateRef.current = session;
  });

  const finishSession = useCallback(async (occurredAt: Date) => {
    const id = sessionIdRef.current;
    if (id === null || finishedRef.current) {
      return;
    }
    finishedRef.current = true;
    try {
      await endLocalSession(id, occurredAt);
    } catch (cause) {
      finishedRef.current = false;
      throw cause;
    }
    setPhase('finished');
    // Best-effort, fire-and-forget: rule 1 means the exam itself never
    // depends on this succeeding. A failed attempt just leaves the
    // session's sync_state unchanged for the next trigger (app launch, or
    // this same call next time) to retry -- see sync.ts.
    void syncPendingSessions();
  }, []);

  const adopt = useCallback((running: RunningMock) => {
    sessionIdRef.current = running.sessionId;
    endAtRef.current = running.endAt;
    lastObservedAtRef.current = running.lastObservedAt;
    lastPersistedAtMsRef.current = running.lastObservedAt.getTime();
    questionsRef.current = new Map(
      running.paper.questions.map((question) => [question.itemId, question]),
    );
    setSessionId(running.sessionId);
    setPaper(running.paper);
    setSession(running.state);
    setRemainingSeconds(computeRemainingSeconds(running.endAt, running.lastObservedAt));
  }, []);

  // Mount: resume an in-progress session if one exists, purely from what's
  // persisted -- no separate "resume" code path, the same design already
  // proven at the logic level in session-repository.integration.test.ts.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      let running: RunningMock | null;
      try {
        running = await resumeMockExam(new Date());
      } catch {
        if (!cancelled) {
          setError('Your exam could not be opened. Close the app and try again.');
          setPhase('not_started');
        }
        return;
      }
      if (cancelled) {
        return;
      }
      if (!running) {
        setPhase('not_started');
        return;
      }

      adopt(running);
      if (running.expired) {
        await finishSession(running.lastObservedAt);
        return;
      }
      setPhase('in_progress');
    })();
    return () => {
      cancelled = true;
    };
  }, [adopt, finishSession]);

  // The ticking display, and the periodic lastObservedAt ratchet write that
  // makes a force-close mid-exam resumable without losing spent time.
  useEffect(() => {
    if (phase !== 'in_progress') {
      return;
    }

    const interval = setInterval(() => {
      const endAt = endAtRef.current;
      const lastObservedAt = lastObservedAtRef.current;
      const sessionId = sessionIdRef.current;
      if (!endAt || !lastObservedAt || sessionId === null) {
        return;
      }

      const actualNow = new Date();
      const effectiveNow = computeEffectiveNow(actualNow, lastObservedAt);
      lastObservedAtRef.current = effectiveNow;
      setRemainingSeconds(computeRemainingSeconds(endAt, effectiveNow));

      if (actualNow.getTime() - lastPersistedAtMsRef.current > PERSIST_LAST_OBSERVED_EVERY_MS) {
        lastPersistedAtMsRef.current = actualNow.getTime();
        void updateLastObservedAt(sessionId, effectiveNow);
      }

      if (hasExpired(endAt, effectiveNow)) {
        clearInterval(interval);
        setSession((current) =>
          current ? applyMockSessionEvent(current, { type: 'expire' }) : current,
        );
        void finishSession(effectiveNow);
      }
    }, TICK_MS);

    return () => clearInterval(interval);
  }, [phase, finishSession]);

  const startSession = useCallback(
    async (kind: MockKind) => {
      // A second tap while the first is still preparing must not open two exams.
      if (startingRef.current || sessionIdRef.current !== null) {
        return;
      }
      startingRef.current = true;
      setError(null);
      try {
        adopt(await startMockExam(kind, () => new Date(), Math.random));
        setPhase('in_progress');
      } catch {
        setError('The exam could not be started. Please try again.');
      } finally {
        startingRef.current = false;
      }
    },
    [adopt],
  );

  const submit = useCallback(async () => {
    const lastObservedAt = lastObservedAtRef.current;
    if (!lastObservedAt) {
      return;
    }
    await finishSession(computeEffectiveNow(new Date(), lastObservedAt));
  }, [finishSession]);

  const selectOption = useCallback(async (itemId: number, option: OptionLabel) => {
    const sessionId = sessionIdRef.current;
    const current = sessionStateRef.current;
    const question = questionsRef.current.get(itemId);
    if (sessionId === null || !current || !question || finishedRef.current) {
      return;
    }
    const flagged = current.progress[itemId]?.flagged ?? false;
    // Committed to local storage first; the reducer only advances once that
    // write has actually resolved.
    await recordLocalProgressEvent(
      sessionId,
      itemId,
      question.subjectId,
      option,
      isCorrectChoice(question, option),
      flagged,
      new Date(),
      generateSyncId(Math.random),
    );
    setSession((latest) =>
      latest && !latest.expired
        ? applyMockSessionEvent(latest, { type: 'select_option', itemId, option }) : latest,
    );
  }, []);

  const toggleFlag = useCallback(async (itemId: number) => {
    const sessionId = sessionIdRef.current;
    const current = sessionStateRef.current;
    const question = questionsRef.current.get(itemId);
    if (sessionId === null || !current || !question || finishedRef.current) {
      return;
    }
    const chosenOption = current.progress[itemId]?.selectedOption ?? null;
    const nextFlagged = !(current.progress[itemId]?.flagged ?? false);
    await recordLocalProgressEvent(
      sessionId,
      itemId,
      question.subjectId,
      chosenOption,
      chosenOption === null ? null : isCorrectChoice(question, chosenOption),
      nextFlagged,
      new Date(),
      generateSyncId(Math.random),
    );
    setSession((latest) =>
      latest && !latest.expired
        ? applyMockSessionEvent(latest, { type: 'toggle_flag', itemId }) : latest,
    );
  }, []);

  const navigate = useCallback((itemId: number) => {
    setSession((current) =>
      current && !current.expired
        ? applyMockSessionEvent(current, { type: 'navigate', itemId }) : current,
    );
  }, []);

  return {
    phase,
    session,
    paper,
    remainingSeconds,
    sessionId,
    error,
    startSession,
    submit,
    selectOption,
    toggleFlag,
    navigate,
  };
}
