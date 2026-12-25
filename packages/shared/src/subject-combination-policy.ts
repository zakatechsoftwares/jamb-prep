import type { MockBlueprint } from './mock-paper-policy';

/**
 * Subject-combination onboarding wire shapes and service contract —
 * declared here so `apps/api` can be wired against it without importing
 * the database at module load, and `apps/mobile` shares the same types,
 * the same pattern every other candidate feature already uses.
 */

export interface SubjectCombinationOptionSubject {
  subjectId: number;
  subjectName: string;
  role: 'compulsory' | 'elective';
}

export interface SubjectCombinationOption {
  id: number;
  courseName: string;
  subjects: SubjectCombinationOptionSubject[];
}

export interface SelectSubjectCombinationInput {
  subjectCombinationId: number;
}

/**
 * The exam blueprint for a candidate's own course. The combination id
 * travels with it so a device can tell a blueprint saved for an earlier
 * course from the current one.
 */
export interface CandidateMockBlueprint {
  subjectCombinationId: number;
  blueprint: MockBlueprint;
}

export interface SubjectCombinationService {
  listSubjectCombinations(): Promise<SubjectCombinationOption[]>;
  selectSubjectCombination(candidateUserId: number, input: SelectSubjectCombinationInput): Promise<void>;
  /** Null when the candidate has no course yet, or no exam config is active. */
  loadMockBlueprint(candidateUserId: number): Promise<CandidateMockBlueprint | null>;
}
