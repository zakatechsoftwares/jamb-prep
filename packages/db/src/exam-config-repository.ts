import type { Pool, PoolClient } from 'pg';
import type { CandidateMockBlueprint, ExamConfig, ExamSubjectConfig } from '@jamb/shared';
import { pool } from './client';
import { firstRow } from './first-row';

/**
 * Resolves the active exam blueprint into the exact `ExamConfig` shape
 * `packages/shared/src/scoring.ts` already expects (plan §3, §8.4,
 * canonical session 12). `exam_configs`/`exam_config_subject_rules` (session
 * 06) have existed since migration 0006 but have never been read by
 * application code until this function.
 *
 * The compulsory/elective split in `exam_config_subject_rules` names a
 * *role* and a slot count, not concrete subjects for `elective` — which
 * three subjects fill that role varies per candidate. Resolving a real
 * exam config for a real candidate means joining those roles against the
 * candidate's own `subject_combination_subjects` (migration 0002).
 */
export interface ResolvedExamConfig {
  examConfigId: number;
  config: ExamConfig;
}

interface SubjectRuleRow {
  role: 'compulsory' | 'elective';
  slot_count: number;
  items_per_subject: number;
  marks_per_subject: number;
}

export interface ActiveExamConfigRule {
  role: 'compulsory' | 'elective';
  slotCount: number;
  itemsPerSubject: number;
  marksPerSubject: number;
}

export interface ActiveExamConfigRules {
  examConfigId: number;
  totalMarks: number;
  rules: ActiveExamConfigRule[];
}

/**
 * The active `exam_configs.id` alone, with no candidate/blueprint
 * resolution — content sync's manifest (plan 8.3, follow-up session) needs
 * this so a Practice session (single subject, no `subject_combination`)
 * still has a real row to satisfy `sessions.exam_config_id`'s `NOT NULL`
 * foreign key, without needing `loadExamConfigForUser`'s full blueprint
 * resolution at all. Null when no `exam_configs` row is marked active.
 */
export async function loadActiveExamConfigId(client?: PoolClient): Promise<number | null> {
  const runner: Pool | PoolClient = client ?? pool;
  const result = await runner.query<{ id: number }>(`SELECT id FROM exam_configs WHERE is_active LIMIT 1`);
  return result.rows[0]?.id ?? null;
}

/**
 * The active `exam_configs` row and its `exam_config_subject_rules`, with
 * no candidate/blueprint resolution — shared by `loadExamConfigForUser`
 * (candidate-scoped) and the subject-combination readiness feature (every
 * combination at once). Throws via `firstRow` when no `exam_configs` row is
 * active. A caller that needs a graceful "nothing active yet" path should
 * call `loadActiveExamConfigId` first and short-circuit on `null`, rather
 * than catching this function's throw.
 */
export async function loadActiveExamConfigRules(client?: PoolClient): Promise<ActiveExamConfigRules> {
  return loadExamConfigRules(null, client);
}

/** `examConfigId` null means whichever config is active now. */
async function loadExamConfigRules(
  examConfigId: number | null,
  client?: PoolClient,
): Promise<ActiveExamConfigRules> {
  const runner: Pool | PoolClient = client ?? pool;

  const examConfig = firstRow(
    await runner.query<{ id: number; total_marks: number }>(
      examConfigId === null
        ? `SELECT id, total_marks FROM exam_configs WHERE is_active LIMIT 1`
        : `SELECT id, total_marks FROM exam_configs WHERE id = $1`,
      examConfigId === null ? [] : [examConfigId],
    ),
  );

  const rules = (
    await runner.query<SubjectRuleRow>(
      `SELECT role, slot_count, items_per_subject, marks_per_subject
         FROM exam_config_subject_rules
        WHERE exam_config_id = $1`,
      [examConfig.id],
    )
  ).rows;

  return {
    examConfigId: examConfig.id,
    totalMarks: examConfig.total_marks,
    rules: rules.map((rule) => ({
      role: rule.role,
      slotCount: rule.slot_count,
      itemsPerSubject: rule.items_per_subject,
      marksPerSubject: rule.marks_per_subject,
    })),
  };
}

/**
 * Pass `forExamConfigId` to resolve against the config a session was sat
 * under. An exam sat offline can upload after a new config goes live, and
 * must still be scored by its own.
 */
export async function loadExamConfigForUser(
  userId: number,
  client?: PoolClient,
  forExamConfigId: number | null = null,
): Promise<ResolvedExamConfig> {
  const runner: Pool | PoolClient = client ?? pool;

  const { examConfigId, totalMarks, rules } = await loadExamConfigRules(
    forExamConfigId,
    client,
  );

  const user = firstRow(
    await runner.query<{ subject_combination_id: number | null }>(
      `SELECT subject_combination_id FROM users WHERE id = $1`,
      [userId],
    ),
  );
  if (user.subject_combination_id === null) {
    throw new Error(
      `loadExamConfigForUser: user ${userId} has no subject_combination_id — cannot resolve their four exam subjects`,
    );
  }

  const candidateSubjects = (
    await runner.query<{ role: 'compulsory' | 'elective'; subject_id: number }>(
      `SELECT role, subject_id FROM subject_combination_subjects WHERE subject_combination_id = $1`,
      [user.subject_combination_id],
    )
  ).rows;

  const subjects: ExamSubjectConfig[] = [];
  for (const rule of rules) {
    const matchingSubjects = candidateSubjects.filter((row) => row.role === rule.role);
    if (matchingSubjects.length !== rule.slotCount) {
      throw new Error(
        `loadExamConfigForUser: subject combination ${user.subject_combination_id} has ${matchingSubjects.length} '${rule.role}' subject(s), but exam config ${examConfigId} requires exactly ${rule.slotCount}`,
      );
    }
    for (const subject of matchingSubjects) {
      subjects.push({
        subjectId: subject.subject_id,
        itemsPerSubject: rule.itemsPerSubject,
        marksPerSubject: rule.marksPerSubject,
      });
    }
  }

  return {
    examConfigId,
    config: { subjects, totalMarks },
  };
}

/**
 * The blueprint a candidate's device needs to build a Mock paper offline
 * (plan 3, 6.1). Null, not a throw, for the two ordinary "not yet" cases:
 * no active exam config, or no course chosen. Subjects come back compulsory
 * first, then by name, which is the order the exam's tabs use.
 */
export async function loadMockBlueprintForUser(
  userId: number,
  client?: PoolClient,
): Promise<CandidateMockBlueprint | null> {
  const runner: Pool | PoolClient = client ?? pool;

  const examConfig = (
    await runner.query<{ id: number; total_duration_minutes: number }>(
      `SELECT id, total_duration_minutes FROM exam_configs WHERE is_active LIMIT 1`,
    )
  ).rows[0];
  const user = firstRow(
    await runner.query<{ subject_combination_id: number | null }>(
      `SELECT subject_combination_id FROM users WHERE id = $1`,
      [userId],
    ),
  );
  if (!examConfig || user.subject_combination_id === null) {
    return null;
  }

  const { config } = await loadExamConfigForUser(userId, client, examConfig.id);
  const ordered = (
    await runner.query<{ subject_id: number; name: string }>(
      `SELECT s.id AS subject_id, s.name
         FROM subject_combination_subjects scs
         JOIN subjects s ON s.id = scs.subject_id
        WHERE scs.subject_combination_id = $1
        ORDER BY (scs.role = 'compulsory') DESC, s.name`,
      [user.subject_combination_id],
    )
  ).rows;

  return {
    subjectCombinationId: user.subject_combination_id,
    blueprint: {
      examConfigId: examConfig.id,
      totalDurationMinutes: examConfig.total_duration_minutes,
      totalMarks: config.totalMarks,
      subjects: ordered.map((row) => {
        const subject = config.subjects.find((candidate) => candidate.subjectId === row.subject_id);
        if (!subject) {
          throw new Error(
            `loadMockBlueprintForUser: subject ${row.name} has no rule in exam config ${examConfig.id}`,
          );
        }
        return {
          subjectId: row.subject_id,
          subjectName: row.name,
          itemsPerSubject: subject.itemsPerSubject,
          marksPerSubject: subject.marksPerSubject,
        };
      }),
    },
  };
}
