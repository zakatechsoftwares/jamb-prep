import {
  applyMockSessionEvent,
  checkMockReadiness,
  computeEffectiveNow,
  computeSessionEndAt,
  generateSyncId,
  hasExpired,
  initMockSession,
  selectMockPaper,
  type MockBlueprint,
  type MockReadiness,
  type MockSessionState,
} from '@jamb/shared';
import {
  findLocalItem,
  loadLocalCandidate,
  loadLocalMockBlueprint,
  loadLocalSessionForResume,
  loadMockPaper,
  loadMockPool,
  loadSessionKeys,
  saveMockPaper,
  startLocalSession,
  type MockPaper,
  type MockPaperQuestion,
} from './database';
import {
  DEMO_DURATION_MINUTES,
  DEMO_EXAM_CONFIG,
  DEMO_EXAM_CONFIG_ID,
  DEMO_ITEMS,
  DEMO_SUBJECTS,
} from './demo-fixture';

/**
 * Starting and resuming a Mock exam: the I/O around @jamb/shared's rules
 * (rule 7), kept out of the hook so it can be tested against a real SQLite
 * database (see mock-exam.test.ts).
 */

export type MockKind = 'full' | 'demo';

/** The built-in demo in the same shape as a real paper, so one exam screen serves both. */
export const DEMO_PAPER: MockPaper = {
  blueprint: {
    examConfigId: DEMO_EXAM_CONFIG_ID,
    totalDurationMinutes: DEMO_DURATION_MINUTES,
    totalMarks: DEMO_EXAM_CONFIG.totalMarks,
    subjects: DEMO_EXAM_CONFIG.subjects.map((subject, index) => ({
      ...subject,
      subjectName: DEMO_SUBJECTS[index]!.name,
    })),
  },
  questions: DEMO_ITEMS.map((item) => ({
    itemId: item.itemId,
    subjectId: item.subjectId,
    stem: item.stem,
    explanation: '',
    methodSteps: [],
    options: item.options,
  })),
};

export function isDemoPaper(paper: MockPaper): boolean {
  return paper.blueprint.examConfigId === DEMO_EXAM_CONFIG_ID;
}

/** Whether this candidate can sit a full mock on this device right now, and if not, why. */
export type FullMockAvailability =
  | { kind: 'not_registered' }
  | { kind: 'no_course' }
  | { kind: 'not_downloaded' }
  | { kind: 'checked'; blueprint: MockBlueprint; readiness: MockReadiness };

export async function loadFullMockAvailability(): Promise<FullMockAvailability> {
  const candidate = await loadLocalCandidate();
  if (!candidate) {
    return { kind: 'not_registered' };
  }
  if (candidate.subjectCombinationId === null) {
    return { kind: 'no_course' };
  }

  const saved = await loadLocalMockBlueprint();
  // A blueprint saved for a previous course is the wrong exam, not a stale one.
  if (!saved || saved.subjectCombinationId !== candidate.subjectCombinationId) {
    return { kind: 'not_downloaded' };
  }
  return {
    kind: 'checked',
    blueprint: saved.blueprint,
    readiness: checkMockReadiness(saved.blueprint, await loadMockPool()),
  };
}

async function buildFullPaper(random: () => number): Promise<MockPaper> {
  const availability = await loadFullMockAvailability();
  if (availability.kind !== 'checked') {
    throw new Error(`buildFullPaper: a full mock is not available (${availability.kind})`);
  }

  const { blueprint } = availability;
  const selected = selectMockPaper(blueprint, await loadMockPool(), random);
  const questions: MockPaperQuestion[] = [];
  for (const { itemId } of selected) {
    const item = await findLocalItem(itemId);
    // A pack redownload landed between choosing and copying. Fail the start;
    // the candidate simply tries again, and no exam has begun.
    if (!item) {
      throw new Error(`buildFullPaper: item ${itemId} is no longer on this device`);
    }
    questions.push({
      itemId: item.itemId,
      subjectId: item.subjectId,
      stem: item.stem,
      explanation: item.explanation,
      methodSteps: item.methodSteps,
      options: item.options,
    });
  }
  return { blueprint, questions };
}

export interface RunningMock {
  sessionId: number;
  paper: MockPaper;
  state: MockSessionState;
  endAt: Date;
  /** The latest time this exam is known to have reached; the clock never goes behind it. */
  lastObservedAt: Date;
  expired: boolean;
}

export async function startMockExam(
  kind: MockKind,
  now: () => Date,
  random: () => number,
): Promise<RunningMock> {
  const paper = kind === 'demo' ? DEMO_PAPER : await buildFullPaper(random);
  const clientSessionId = generateSyncId(random);
  if (kind === 'full') {
    await saveMockPaper(clientSessionId, paper);
  }

  // Read only now: preparing the paper must not use up exam time.
  const startedAt = now();
  const endAt = computeSessionEndAt(startedAt, paper.blueprint.totalDurationMinutes);
  const sessionId = await startLocalSession(
    startedAt,
    endAt,
    clientSessionId,
    paper.blueprint.examConfigId,
    'mock',
  );
  return {
    sessionId,
    paper,
    state: initMockSession(paper.questions.map((question) => question.itemId)),
    endAt,
    lastObservedAt: startedAt,
    expired: false,
  };
}

async function loadPaper(clientSessionId: string, examConfigId: number): Promise<MockPaper> {
  if (examConfigId === DEMO_EXAM_CONFIG_ID) {
    return DEMO_PAPER;
  }
  const paper = await loadMockPaper(clientSessionId);
  if (!paper) {
    throw new Error(`loadPaper: no saved paper for session ${clientSessionId}`);
  }
  return paper;
}

export async function loadPaperForSession(
  sessionId: number,
): Promise<{ clientSessionId: string; paper: MockPaper } | null> {
  const keys = await loadSessionKeys(sessionId);
  if (!keys) {
    return null;
  }
  return {
    clientSessionId: keys.clientSessionId,
    paper: await loadPaper(keys.clientSessionId, keys.examConfigId),
  };
}

/** Rebuilds an exam in progress purely from what was saved, or null if there is none. */
export async function resumeMockExam(actualNow: Date): Promise<RunningMock | null> {
  const resumed = await loadLocalSessionForResume();
  if (!resumed) {
    return null;
  }

  const paper = await loadPaper(resumed.clientSessionId, resumed.examConfigId);
  let state = initMockSession(paper.questions.map((question) => question.itemId));
  for (const progress of resumed.progress) {
    if (progress.chosenOption !== null) {
      state = applyMockSessionEvent(state, {
        type: 'select_option',
        itemId: progress.itemId,
        option: progress.chosenOption,
      });
    }
    if (progress.flagged) {
      state = applyMockSessionEvent(state, { type: 'toggle_flag', itemId: progress.itemId });
    }
  }

  const effectiveNow = computeEffectiveNow(actualNow, resumed.lastObservedAt);
  const expired = hasExpired(resumed.endAt, effectiveNow);
  return {
    sessionId: resumed.sessionId,
    paper,
    state: expired ? applyMockSessionEvent(state, { type: 'expire' }) : state,
    endAt: resumed.endAt,
    lastObservedAt: effectiveNow,
    expired,
  };
}
