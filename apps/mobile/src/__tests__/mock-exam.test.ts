/// <reference types="node" />
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { computeRemainingSeconds, scoreExam, type OptionLabel } from '@jamb/shared';

/**
 * The release-gating scenario (CLAUDE.md: "The test that gates release"),
 * run through this app's real storage code against a real SQLite engine.
 * `node:sqlite` stands in for expo-sqlite; `vi.resetModules()` stands in for
 * a force-close, since it discards every bit of in-memory state while the
 * database itself survives.
 */

let sqlite: DatabaseSync;

vi.mock('expo-sqlite', () => ({
  openDatabaseAsync: async () => ({
    execAsync: async (sql: string) => sqlite.exec(sql),
    runAsync: async (sql: string, params: SQLInputValue[] = []) => {
      const result = sqlite.prepare(sql).run(...params);
      return { lastInsertRowId: Number(result.lastInsertRowid), changes: Number(result.changes) };
    },
    getFirstAsync: async (sql: string, params: SQLInputValue[] = []) =>
      sqlite.prepare(sql).get(...params) ?? null,
    getAllAsync: async (sql: string, params: SQLInputValue[] = []) =>
      sqlite.prepare(sql).all(...params),
    withExclusiveTransactionAsync: async (task: () => Promise<void>) => task(),
  }),
}));

const COMBINATION_ID = 4;
const SUBJECTS = [
  { subjectId: 1, subjectName: 'Use of English', itemsPerSubject: 60, marksPerSubject: 100 },
  { subjectId: 2, subjectName: 'Biology', itemsPerSubject: 40, marksPerSubject: 100 },
  { subjectId: 3, subjectName: 'Chemistry', itemsPerSubject: 40, marksPerSubject: 100 },
  { subjectId: 4, subjectName: 'Physics', itemsPerSubject: 40, marksPerSubject: 100 },
];
const START = new Date('2027-01-10T08:00:00.000Z');

function minutesIn(minutes: number): Date {
  return new Date(START.getTime() + minutes * 60_000);
}

function pack(subjectId: number, count: number, version = 'v1') {
  return {
    subjectId,
    subjectName: SUBJECTS.find((subject) => subject.subjectId === subjectId)!.subjectName,
    version,
    items: Array.from({ length: count }, (_, index) => ({
      itemId: subjectId * 1000 + index,
      topicId: subjectId * 10 + (index % 5),
      stem: `${version} question ${index}`,
      explanation: 'because',
      methodSteps: [],
      cognitiveLevel: 'recall',
      expectedTimeSeconds: 40,
      options: (['A', 'B', 'C', 'D'] as OptionLabel[]).map((label) => ({
        label,
        text: `option ${label}`,
        isCorrect: label === 'A',
        distractorRationale: null,
      })),
      diagram: null as { svgMarkup: string; altText: string } | null,
    })),
  };
}

async function openApp() {
  vi.resetModules();
  return { database: await import('../lib/database'), exam: await import('../lib/mock-exam') };
}

type App = Awaited<ReturnType<typeof openApp>>;

async function setUpCandidate({ database }: App, itemsPerSubject = 70) {
  await database.saveLocalCandidate(1, 'tok', 'device-1');
  await database.saveLocalSubjectCombination(COMBINATION_ID, 'Medicine and Surgery');
  await database.saveLocalMockBlueprint({
    subjectCombinationId: COMBINATION_ID,
    blueprint: { examConfigId: 7, totalDurationMinutes: 120, totalMarks: 400, subjects: SUBJECTS },
  });
  for (const { subjectId } of SUBJECTS) {
    await database.saveSubjectPack(pack(subjectId, itemsPerSubject));
  }
}

async function answer(app: App, sessionId: number, itemId: number, option: OptionLabel, at: Date) {
  await app.database.recordLocalProgressEvent(
    sessionId,
    itemId,
    Math.floor(itemId / 1000),
    option,
    option === 'A',
    false,
    at,
    `key-${itemId}-${at.getTime()}-${option}`,
  );
}

beforeEach(() => {
  sqlite = new DatabaseSync(':memory:');
});

describe('the full mock', () => {
  it('RELEASE GATE: a 180-question exam force-closed at minute 70 resumes with its paper, answers and time intact', async () => {
    const before = await openApp();
    await setUpCandidate(before);
    const started = await before.exam.startMockExam('full', () => START, Math.random);
    const paper = started.paper.questions;
    expect(paper).toHaveLength(180);

    for (const [index, question] of paper.slice(0, 100).entries()) {
      await answer(
        before,
        started.sessionId,
        question.itemId,
        index % 2 === 0 ? 'A' : 'B',
        minutesIn(index * 0.7),
      );
    }
    // A changed answer: only the latest may come back.
    await answer(before, started.sessionId, paper[1]!.itemId, 'C', minutesIn(69));
    await before.database.updateLastObservedAt(started.sessionId, minutesIn(70));

    const after = await openApp();
    // New content arrives on relaunch, replacing every local question.
    for (const { subjectId } of SUBJECTS) {
      await after.database.saveSubjectPack(pack(subjectId, 3, 'v2'));
    }
    const resumed = await after.exam.resumeMockExam(minutesIn(72));

    expect(resumed).not.toBeNull();
    expect(resumed!.expired).toBe(false);
    expect(resumed!.paper).toEqual(started.paper);
    expect(computeRemainingSeconds(resumed!.endAt, resumed!.lastObservedAt)).toBe(48 * 60);
    const { progress } = resumed!.state;
    expect(Object.values(progress).filter((entry) => entry.answered)).toHaveLength(100);
    expect(progress[paper[0]!.itemId]!.selectedOption).toBe('A');
    expect(progress[paper[1]!.itemId]!.selectedOption).toBe('C');
    expect(progress[paper[3]!.itemId]!.selectedOption).toBe('B');
    expect(progress[paper[100]!.itemId]!.answered).toBe(false);
  });

  it('gives no time back when the device clock is wound back while the app is closed', async () => {
    const before = await openApp();
    await setUpCandidate(before);
    const started = await before.exam.startMockExam('full', () => START, Math.random);
    await before.database.updateLastObservedAt(started.sessionId, minutesIn(70));

    const resumed = await (await openApp()).exam.resumeMockExam(minutesIn(5));
    expect(computeRemainingSeconds(resumed!.endAt, resumed!.lastObservedAt)).toBe(50 * 60);
  });

  it('comes back expired when the time ran out while the app was closed', async () => {
    const before = await openApp();
    await setUpCandidate(before);
    await before.exam.startMockExam('full', () => START, Math.random);

    const resumed = await (await openApp()).exam.resumeMockExam(minutesIn(121));
    expect(resumed!.expired).toBe(true);
    expect(resumed!.state.expired).toBe(true);
  });

  it('scores the finished paper under its own blueprint', async () => {
    const app = await openApp();
    await setUpCandidate(app);
    const { sessionId, paper } = await app.exam.startMockExam('full', () => START, Math.random);
    for (const question of paper.questions.filter((entry) => entry.subjectId === 1)) {
      await answer(app, sessionId, question.itemId, 'A', minutesIn(10));
    }

    const found = await app.exam.loadPaperForSession(sessionId);
    const score = scoreExam(
      found!.paper.blueprint,
      await app.database.loadScoringAttempts(sessionId),
    );
    expect(score.aggregateScore).toBe(100);
    expect(score.aggregateMaxMarks).toBe(400);
  });

  it('refuses to start, and saves nothing, when a subject is short', async () => {
    const app = await openApp();
    await setUpCandidate(app);
    await app.database.saveSubjectPack(pack(4, 39, 'v2'));

    const availability = await app.exam.loadFullMockAvailability();
    expect(availability).toMatchObject({ kind: 'checked', readiness: { ready: false } });
    await expect(app.exam.startMockExam('full', () => START, Math.random)).rejects.toThrow(
      /Physics/,
    );
    expect(await app.exam.resumeMockExam(START)).toBeNull();
    expect(sqlite.prepare('SELECT count(*) AS n FROM local_mock_papers').get()).toEqual({ n: 0 });
  });

  it('leaves out questions that need a diagram this app cannot draw', async () => {
    const app = await openApp();
    await setUpCandidate(app);
    const withDiagram = pack(4, 40, 'v2');
    withDiagram.items[0]!.diagram = { svgMarkup: '<svg/>', altText: 'a circuit' };
    await app.database.saveSubjectPack(withDiagram);

    const availability = await app.exam.loadFullMockAvailability();
    expect(availability).toMatchObject({ kind: 'checked', readiness: { ready: false } });
  });
});

describe('loadFullMockAvailability', () => {
  it('explains each step that is still missing', async () => {
    const app = await openApp();
    expect(await app.exam.loadFullMockAvailability()).toEqual({ kind: 'not_registered' });
    await app.database.saveLocalCandidate(1, 'tok', 'device-1');
    expect(await app.exam.loadFullMockAvailability()).toEqual({ kind: 'no_course' });
    await app.database.saveLocalSubjectCombination(COMBINATION_ID, 'Medicine and Surgery');
    expect(await app.exam.loadFullMockAvailability()).toEqual({ kind: 'not_downloaded' });
  });

  it('never uses a blueprint saved for a different course', async () => {
    const app = await openApp();
    await setUpCandidate(app);
    await app.database.saveLocalSubjectCombination(COMBINATION_ID + 1, 'Civil Engineering');
    expect(await app.exam.loadFullMockAvailability()).toEqual({ kind: 'not_downloaded' });
  });
});

describe('the demo', () => {
  it('starts and resumes with nothing registered or downloaded', async () => {
    const { exam } = await openApp();
    const started = await exam.startMockExam('demo', () => START, Math.random);
    expect(started.paper.questions).toHaveLength(20);
    expect(exam.isDemoPaper(started.paper)).toBe(true);

    const resumed = await (await openApp()).exam.resumeMockExam(minutesIn(4));
    expect(resumed!.paper.questions).toHaveLength(20);
    expect(computeRemainingSeconds(resumed!.endAt, resumed!.lastObservedAt)).toBe(6 * 60);
  });
});

describe('server scores', () => {
  it('keeps the latest score the server sent for an exam', async () => {
    const { database } = await openApp();
    expect(await database.loadServerScore('client-1')).toBeNull();
    const score = { subjectScores: [], aggregateScore: 210, aggregateMaxMarks: 400 };
    await database.saveServerScore('client-1', { ...score, aggregateScore: 200 });
    await database.saveServerScore('client-1', score);
    expect(await database.loadServerScore('client-1')).toEqual(score);
  });
});

describe('upgrading an install from before questions carried a topic', () => {
  it('drops downloaded questions so they are fetched again, and keeps every answer', async () => {
    sqlite.exec(`
      CREATE TABLE local_items (id INTEGER PRIMARY KEY, subject_id INTEGER NOT NULL);
      CREATE TABLE local_content_versions (subject_id INTEGER PRIMARY KEY, subject_name TEXT NOT NULL, version TEXT NOT NULL);
      INSERT INTO local_items VALUES (1, 1);
      INSERT INTO local_content_versions VALUES (1, 'Use of English', 'v1');
      CREATE TABLE local_attempts (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id INTEGER NOT NULL, item_id INTEGER NOT NULL, subject_id INTEGER NOT NULL, chosen_option TEXT, is_correct INTEGER, flagged INTEGER NOT NULL, occurred_at TEXT NOT NULL, idempotency_key TEXT NOT NULL);
      INSERT INTO local_attempts VALUES (1, 1, 1, 1, 'A', 1, 0, '2026-12-01T08:00:00.000Z', 'k1');
    `);

    const { database } = await openApp();
    expect(await database.loadLocalContentVersion(1)).toBeNull();
    expect(await database.loadScoringAttempts(1)).toHaveLength(1);
    await database.saveSubjectPack(pack(1, 2));
    expect(await database.loadMockPool()).toHaveLength(2);
  });
});
