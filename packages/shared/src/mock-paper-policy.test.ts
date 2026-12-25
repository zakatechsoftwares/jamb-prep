import { describe, expect, it } from 'vitest';
import {
  checkMockReadiness,
  selectMockPaper,
  type MockBlueprint,
  type MockPoolItem,
} from './mock-paper-policy';

// Small numbers on purpose: none of the real exam's sizes may be baked into
// the module, so the tests use a blueprint that looks nothing like it.
const BLUEPRINT: MockBlueprint = {
  examConfigId: 7,
  totalDurationMinutes: 30,
  totalMarks: 200,
  subjects: [
    { subjectId: 1, subjectName: 'Use of English', itemsPerSubject: 4, marksPerSubject: 100 },
    { subjectId: 2, subjectName: 'Biology', itemsPerSubject: 2, marksPerSubject: 100 },
  ],
};

function pool(subjectId: number, topicId: number, itemIds: number[]): MockPoolItem[] {
  return itemIds.map((itemId) => ({ itemId, subjectId, topicId }));
}

const FULL_POOL: MockPoolItem[] = [
  ...pool(1, 10, [101, 102, 103, 104, 105, 106]),
  ...pool(1, 11, [111, 112, 113]),
  ...pool(2, 20, [201, 202, 203]),
];

/** A small repeatable generator, so "random" selections can be pinned. */
function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

function topicCounts(itemIds: number[], items: MockPoolItem[]): Record<number, number> {
  const counts: Record<number, number> = {};
  for (const itemId of itemIds) {
    const { topicId } = items.find((item) => item.itemId === itemId)!;
    counts[topicId] = (counts[topicId] ?? 0) + 1;
  }
  return counts;
}

describe('checkMockReadiness', () => {
  it('is ready when every subject has at least the questions the blueprint needs', () => {
    expect(checkMockReadiness(BLUEPRINT, FULL_POOL)).toEqual({
      ready: true,
      subjects: [
        { subjectId: 1, subjectName: 'Use of English', available: 9, required: 4, missing: 0 },
        { subjectId: 2, subjectName: 'Biology', available: 3, required: 2, missing: 0 },
      ],
    });
  });

  it('is ready at exactly the required number', () => {
    const exact = [...pool(1, 10, [101, 102, 103, 104]), ...pool(2, 20, [201, 202])];
    expect(checkMockReadiness(BLUEPRINT, exact).ready).toBe(true);
  });

  it('is not ready one question short, and says which subject and how many', () => {
    const short = [...pool(1, 10, [101, 102, 103]), ...pool(2, 20, [201, 202])];
    const readiness = checkMockReadiness(BLUEPRINT, short);
    expect(readiness.ready).toBe(false);
    expect(readiness.subjects.map((subject) => subject.missing)).toEqual([1, 0]);
  });

  it('counts a subject with nothing downloaded as zero, not an error', () => {
    const readiness = checkMockReadiness(BLUEPRINT, pool(1, 10, [101, 102, 103, 104]));
    expect(readiness.subjects[1]).toMatchObject({ available: 0, missing: 2 });
  });

  it('ignores downloaded questions from subjects outside the candidate’s course', () => {
    const withPhysics = [...FULL_POOL, ...pool(3, 30, [301, 302])];
    expect(checkMockReadiness(BLUEPRINT, withPhysics).subjects).toHaveLength(2);
  });

  it('counts a repeated question once, so a duplicate cannot unlock the exam', () => {
    const repeated = [...pool(1, 10, [101, 102, 103, 103]), ...pool(2, 20, [201, 202])];
    expect(checkMockReadiness(BLUEPRINT, repeated).subjects[0]).toMatchObject({
      available: 3,
      missing: 1,
    });
  });
});

describe('selectMockPaper', () => {
  it('gives each subject exactly the number of questions the blueprint asks for', () => {
    const paper = selectMockPaper(BLUEPRINT, FULL_POOL, seeded(1));
    expect(paper.filter((item) => item.subjectId === 1)).toHaveLength(4);
    expect(paper.filter((item) => item.subjectId === 2)).toHaveLength(2);
  });

  it('keeps subjects together, in the blueprint’s order', () => {
    const paper = selectMockPaper(BLUEPRINT, FULL_POOL.slice().reverse(), seeded(1));
    expect(paper.map((item) => item.subjectId)).toEqual([1, 1, 1, 1, 2, 2]);
  });

  it('never repeats a question, for many different draws', () => {
    for (let seed = 1; seed <= 200; seed += 1) {
      const ids = selectMockPaper(BLUEPRINT, FULL_POOL, seeded(seed)).map((item) => item.itemId);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('only uses questions from the pool, filed under their own subject', () => {
    for (const item of selectMockPaper(BLUEPRINT, FULL_POOL, seeded(3))) {
      expect(FULL_POOL).toContainEqual(expect.objectContaining(item));
    }
  });

  it('DECISION: spreads a subject evenly across its topics, however lopsided the pool is', () => {
    for (let seed = 1; seed <= 50; seed += 1) {
      const ids = selectMockPaper(BLUEPRINT, FULL_POOL, seeded(seed))
        .filter((item) => item.subjectId === 1)
        .map((item) => item.itemId);
      expect(topicCounts(ids, FULL_POOL)).toEqual({ 10: 2, 11: 2 });
    }
  });

  it('fills up from the other topics when one runs out', () => {
    const thin = [
      ...pool(1, 10, [101, 102, 103, 104, 105]),
      ...pool(1, 11, [111]),
      ...pool(2, 20, [201, 202]),
    ];
    const ids = selectMockPaper(BLUEPRINT, thin, seeded(5))
      .filter((item) => item.subjectId === 1)
      .map((item) => item.itemId);
    expect(topicCounts(ids, thin)).toEqual({ 10: 3, 11: 1 });
  });

  it('mixes topics within a subject rather than listing them in blocks', () => {
    const orders = new Set<string>();
    for (let seed = 1; seed <= 50; seed += 1) {
      const topics = selectMockPaper(BLUEPRINT, FULL_POOL, seeded(seed))
        .filter((item) => item.subjectId === 1)
        .map((item) => (item.itemId < 110 ? 'a' : 'b'));
      orders.add(topics.join(''));
    }
    expect(orders.size).toBeGreaterThan(2);
  });

  it('gives the same paper for the same draws, and different papers for different ones', () => {
    const first = selectMockPaper(BLUEPRINT, FULL_POOL, seeded(42));
    expect(selectMockPaper(BLUEPRINT, FULL_POOL, seeded(42))).toEqual(first);

    const papers = new Set<string>();
    for (let seed = 1; seed <= 20; seed += 1) {
      papers.add(JSON.stringify(selectMockPaper(BLUEPRINT, FULL_POOL, seeded(seed))));
    }
    expect(papers.size).toBeGreaterThan(1);
  });

  it('does not change the pool it was given', () => {
    const before = FULL_POOL.map((item) => ({ ...item }));
    selectMockPaper(BLUEPRINT, FULL_POOL, seeded(1));
    expect(FULL_POOL).toEqual(before);
  });

  it('DECISION: refuses to build a short paper, naming the subject that is short', () => {
    const short = [...pool(1, 10, [101, 102, 103, 104]), ...pool(2, 20, [201])];
    expect(() => selectMockPaper(BLUEPRINT, short, seeded(1))).toThrow(/Biology/);
  });

  it('throws when the random generator returns a value outside [0, 1)', () => {
    expect(() => selectMockPaper(BLUEPRINT, FULL_POOL, () => 1)).toThrow(/\[0, 1\)/);
    expect(() => selectMockPaper(BLUEPRINT, FULL_POOL, () => Number.NaN)).toThrow(/\[0, 1\)/);
  });
});

describe('blueprint and pool validation', () => {
  const [english, biology] = BLUEPRINT.subjects as [
    MockBlueprint['subjects'][number],
    MockBlueprint['subjects'][number],
  ];

  it.each<[string, MockBlueprint, RegExp]>([
    ['no subjects', { ...BLUEPRINT, subjects: [] }, /subjects/],
    ['a subject listed twice', { ...BLUEPRINT, subjects: [english, english] }, /twice/],
    [
      'zero questions for a subject',
      { ...BLUEPRINT, subjects: [{ ...english, itemsPerSubject: 0 }, biology] },
      /itemsPerSubject/,
    ],
    ['marks that do not add up', { ...BLUEPRINT, totalMarks: 400 }, /totalMarks/],
    ['no time limit', { ...BLUEPRINT, totalDurationMinutes: 0 }, /totalDurationMinutes/],
  ])('rejects a blueprint with %s', (_name, blueprint, message) => {
    expect(() => checkMockReadiness(blueprint, FULL_POOL)).toThrow(message);
    expect(() => selectMockPaper(blueprint, FULL_POOL, seeded(1))).toThrow(message);
  });

  it('rejects one question filed under two different subjects', () => {
    const conflicting = [...FULL_POOL, { itemId: 101, subjectId: 2, topicId: 20 }];
    expect(() => checkMockReadiness(BLUEPRINT, conflicting)).toThrow(/101/);
    expect(() => selectMockPaper(BLUEPRINT, conflicting, seeded(1))).toThrow(/101/);
  });
});
