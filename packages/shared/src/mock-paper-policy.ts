/**
 * Building a real Mock exam paper from downloaded questions (plan 3, 6.1) —
 * pure, no I/O. Every size comes from the blueprint, which is resolved from
 * `exam_configs` on the server; nothing here knows how long the exam is.
 *
 * Decisions, confirmed with the user:
 * - A short paper is never built. If any subject lacks questions the full
 *   mock stays locked, and `checkMockReadiness` says what is missing.
 * - Questions are spread evenly across a subject's topics. There are no
 *   official topic weights to follow yet; if the syllabus supplies them,
 *   this is the rule to change.
 */

export interface MockBlueprintSubject {
  subjectId: number;
  subjectName: string;
  itemsPerSubject: number;
  marksPerSubject: number;
}

/** Structurally also a `scoring.ts` `ExamConfig`, so it can be passed straight to `scoreExam`. */
export interface MockBlueprint {
  examConfigId: number;
  totalDurationMinutes: number;
  totalMarks: number;
  subjects: MockBlueprintSubject[];
}

export interface MockPoolItem {
  itemId: number;
  subjectId: number;
  topicId: number;
}

export interface MockPaperItem {
  itemId: number;
  subjectId: number;
}

export interface MockSubjectReadiness {
  subjectId: number;
  subjectName: string;
  available: number;
  required: number;
  missing: number;
}

export interface MockReadiness {
  ready: boolean;
  subjects: MockSubjectReadiness[];
}

function assertPositiveInteger(value: number, fieldName: string): void {
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`mock blueprint: ${fieldName} must be a positive whole number, got ${value}`);
  }
}

function assertValidBlueprint(blueprint: MockBlueprint): void {
  if (blueprint.subjects.length === 0) {
    throw new Error('mock blueprint: subjects must not be empty');
  }
  assertPositiveInteger(blueprint.totalDurationMinutes, 'totalDurationMinutes');

  const seenSubjectIds = new Set<number>();
  let summedMarks = 0;
  for (const subject of blueprint.subjects) {
    if (seenSubjectIds.has(subject.subjectId)) {
      throw new Error(`mock blueprint: subject ${subject.subjectId} is listed twice`);
    }
    seenSubjectIds.add(subject.subjectId);
    assertPositiveInteger(subject.itemsPerSubject, `itemsPerSubject for ${subject.subjectName}`);
    assertPositiveInteger(subject.marksPerSubject, `marksPerSubject for ${subject.subjectName}`);
    summedMarks += subject.marksPerSubject;
  }
  if (summedMarks !== blueprint.totalMarks) {
    throw new Error(
      `mock blueprint: totalMarks is ${blueprint.totalMarks}, but the subjects sum to ${summedMarks}`,
    );
  }
}

/** The pool without repeats. Throws if one item is filed under two subjects. */
function distinctPool(pool: readonly MockPoolItem[]): MockPoolItem[] {
  const byItemId = new Map<number, MockPoolItem>();
  for (const item of pool) {
    const existing = byItemId.get(item.itemId);
    if (existing && existing.subjectId !== item.subjectId) {
      throw new Error(
        `mock pool: item ${item.itemId} is filed under subjects ${existing.subjectId} and ${item.subjectId}`,
      );
    }
    if (!existing) {
      byItemId.set(item.itemId, item);
    }
  }
  return [...byItemId.values()];
}

export function checkMockReadiness(
  blueprint: MockBlueprint,
  pool: readonly MockPoolItem[],
): MockReadiness {
  assertValidBlueprint(blueprint);

  const availableBySubject = new Map<number, number>();
  for (const item of distinctPool(pool)) {
    availableBySubject.set(item.subjectId, (availableBySubject.get(item.subjectId) ?? 0) + 1);
  }

  const subjects = blueprint.subjects.map((subject) => {
    const available = availableBySubject.get(subject.subjectId) ?? 0;
    return {
      subjectId: subject.subjectId,
      subjectName: subject.subjectName,
      available,
      required: subject.itemsPerSubject,
      missing: Math.max(0, subject.itemsPerSubject - available),
    };
  });
  return { ready: subjects.every((subject) => subject.missing === 0), subjects };
}

function drawIndex(count: number, random: () => number): number {
  const draw = random();
  if (!Number.isFinite(draw) || draw < 0 || draw >= 1) {
    throw new Error(
      `selectMockPaper: the random generator must return a draw in [0, 1), but returned ${draw}`,
    );
  }
  return Math.floor(draw * count);
}

/** Fisher-Yates, on a copy. */
function shuffled<T>(values: readonly T[], random: () => number): T[] {
  const result = values.slice();
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = drawIndex(i + 1, random);
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
}

/**
 * Takes one question from each topic in turn until the subject is full, so
 * every topic is equally represented until it runs out. The order in which
 * topics are visited is drawn too: when the count does not divide evenly,
 * the same topics must not always get the extra question.
 */
function selectForSubject(
  items: readonly MockPoolItem[],
  count: number,
  random: () => number,
): MockPoolItem[] {
  const byTopic = new Map<number, MockPoolItem[]>();
  for (const item of items) {
    const topic = byTopic.get(item.topicId);
    if (topic) {
      topic.push(item);
    } else {
      byTopic.set(item.topicId, [item]);
    }
  }

  const topics = shuffled(
    [...byTopic.values()].map((topicItems) => shuffled(topicItems, random)),
    random,
  );

  const selected: MockPoolItem[] = [];
  for (let round = 0; selected.length < count; round += 1) {
    for (const topicItems of topics) {
      const item = topicItems[round];
      if (item && selected.length < count) {
        selected.push(item);
      }
    }
  }
  return shuffled(selected, random);
}

/** Throws rather than returning a short paper; call `checkMockReadiness` first to explain why. */
export function selectMockPaper(
  blueprint: MockBlueprint,
  pool: readonly MockPoolItem[],
  random: () => number,
): MockPaperItem[] {
  const short = checkMockReadiness(blueprint, pool).subjects.find((subject) => subject.missing > 0);
  if (short) {
    throw new Error(
      `selectMockPaper: ${short.subjectName} has ${short.available} of the ${short.required} questions it needs`,
    );
  }

  const items = distinctPool(pool);
  return blueprint.subjects.flatMap((subject) =>
    selectForSubject(
      items.filter((item) => item.subjectId === subject.subjectId),
      subject.itemsPerSubject,
      random,
    ).map(({ itemId, subjectId }) => ({ itemId, subjectId })),
  );
}
