import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  adjacentItemId,
  buildSubjectSections,
  countMockProgress,
  locateItem,
  recordVisit,
  sectionProgress,
  subjectEntryItemId,
  type LastVisitedBySubject,
  type OptionLabel,
} from '@jamb/shared';
import { useMockSession } from '../hooks/useMockSession';
import { MockBriefing } from '../components/MockBriefing';
import { isDemoPaper } from '../lib/mock-exam';
import { colors, radii, shadows } from '../theme';

function formatRemaining(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
}

export default function MockSessionScreen() {
  const router = useRouter();
  const {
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
  } = useMockSession();
  const [lastVisited, setLastVisited] = useState<LastVisitedBySubject>({});
  const [submitState, setSubmitState] = useState<'idle' | 'confirming' | 'submitting'>('idle');
  const currentItemId = session?.currentItemId ?? null;

  // A paper never changes once its exam has started, so its subject tabs are
  // computed once. Every navigation rule lives in @jamb/shared's
  // mock-navigation (rule 7); this screen only renders its answers.
  const sections = useMemo(
    () =>
      paper
        ? buildSubjectSections(
            paper.blueprint.subjects.map((subject) => ({
              subjectId: subject.subjectId,
              name: subject.subjectName,
            })),
            paper.questions,
          )
        : null,
    [paper],
  );

  // Remember every question the candidate lands on, however they got there
  // (tab, palette, arrows, or a resumed session), so a subject tab can
  // return them to it.
  useEffect(() => {
    if (currentItemId !== null && sections) {
      setLastVisited((previous) => recordVisit(sections, previous, currentItemId));
    }
  }, [currentItemId, sections]);

  // Auto-submit on expiry (or a manual submit reaching the same phase)
  // navigates to results, carrying only the session id -- the score itself
  // is derived there from the database, not passed as in-memory state.
  useEffect(() => {
    if (phase === 'finished' && sessionId !== null) {
      router.replace({ pathname: '/results', params: { sessionId: String(sessionId) } });
    }
  }, [phase, sessionId, router]);

  if (phase === 'loading' || phase === 'finished') {
    return (
      <View style={styles.center}>
        <Text style={styles.loadingText}>Loading exam environment…</Text>
      </View>
    );
  }

  if (phase === 'not_started') {
    return <MockBriefing error={error} onStart={startSession} />;
  }

  if (!session || !paper || !sections) {
    return null;
  }

  if (submitState !== 'idle') {
    const { answered, unanswered, flagged } = countMockProgress(session);
    return (
      <View style={styles.center}>
        <View style={styles.submitCard}>
          <Text style={styles.submitTitle}>Submit your exam?</Text>
          <Text style={styles.submitText}>
            {answered} answered · {unanswered} not answered · {flagged} flagged
          </Text>
          <Text style={styles.submitText}>
            You still have {formatRemaining(remainingSeconds)} left. You cannot change your answers
            after you submit.
          </Text>
          <Pressable
            disabled={submitState === 'submitting'}
            onPress={() => setSubmitState('idle')}
            style={({ pressed }) => [styles.navButton, pressed && styles.buttonPressed]}
          >
            <Text style={styles.navButtonText}>Keep working</Text>
          </Pressable>
          <Pressable
            disabled={submitState === 'submitting'}
            onPress={() => {
              setSubmitState('submitting');
              submit().catch(() => setSubmitState('confirming'));
            }}
            style={({ pressed }) => [
              styles.navButton,
              styles.navButtonNext,
              pressed && styles.buttonPressed,
            ]}
          >
            <Text style={[styles.navButtonText, styles.navButtonTextNext]}>
              {submitState === 'submitting' ? 'Submitting…' : 'Submit now'}
            </Text>
          </Pressable>
        </View>
      </View>
    );
  }

  const currentItem = paper.questions.find((question) => question.itemId === session.currentItemId)!;
  const currentProgress = session.progress[session.currentItemId];
  const location = locateItem(sections, session.currentItemId);
  const currentSection = sections[location.sectionIndex]!;
  const previousItemId = adjacentItemId(sections, session.currentItemId, 'previous');
  const nextItemId = adjacentItemId(sections, session.currentItemId, 'next');
  const isTimeCritical = remainingSeconds <= 300; // < 5 mins
  const isTimeWarning = remainingSeconds <= 900 && !isTimeCritical; // < 15 mins

  return (
    <View style={styles.container}>
      {/* Top Bar: Subject Pill & Digital Countdown Timer */}
      <View style={styles.examHeader}>
        <View style={styles.subjectChip}>
          <Text style={styles.subjectChipText}>
            {isDemoPaper(paper) ? 'Demo · ' : ''}Question {location.position} of {location.total}
          </Text>
        </View>
        <View
          style={[
            styles.timerBox,
            isTimeWarning && styles.timerBoxWarning,
            isTimeCritical && styles.timerBoxCritical,
          ]}
        >
          <Text style={styles.timerIcon}>⏰</Text>
          <Text
            style={[
              styles.timerText,
              isTimeWarning && styles.timerTextWarning,
              isTimeCritical && styles.timerTextCritical,
            ]}
          >
            {formatRemaining(remainingSeconds)}
          </Text>
        </View>
      </View>

      {/* Subject Tabs */}
      <View style={styles.subjectTabsWrapper}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.subjectTabsContent}
        >
          {sections.map((section) => {
            const isActive = section.subjectId === currentSection.subjectId;
            const { answered, total } = sectionProgress(section, session.progress);
            return (
              <Pressable
                key={section.subjectId}
                accessibilityRole="tab"
                accessibilityState={{ selected: isActive }}
                onPress={() =>
                  navigate(subjectEntryItemId(sections, section.subjectId, lastVisited))
                }
                style={({ pressed }) => [
                  styles.subjectTab,
                  isActive && styles.subjectTabActive,
                  pressed && styles.buttonPressed,
                ]}
              >
                <Text style={[styles.subjectTabText, isActive && styles.subjectTabTextActive]}>
                  {section.name}
                </Text>
                <Text style={[styles.subjectTabCount, isActive && styles.subjectTabCountActive]}>
                  {answered}/{total}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {/* Question Palette Scroll Row: the current subject's questions only */}
      <View style={styles.paletteWrapper}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.palette}
          contentContainerStyle={styles.paletteContent}
        >
          {currentSection.itemIds.map((itemId, index) => {
            const progress = session.progress[itemId];
            const isCurrent = itemId === session.currentItemId;
            return (
              <Pressable
                key={itemId}
                onPress={() => navigate(itemId)}
                style={[
                  styles.paletteCell,
                  progress?.answered && styles.paletteCellAnswered,
                  progress?.flagged && styles.paletteCellFlagged,
                  isCurrent && styles.paletteCellCurrent,
                ]}
              >
                <Text
                  style={[
                    styles.paletteCellText,
                    progress?.answered && styles.paletteCellTextAnswered,
                    isCurrent && styles.paletteCellTextCurrent,
                  ]}
                >
                  {index + 1}
                </Text>
                {progress?.flagged && <View style={styles.flagDot} />}
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {/* Main Question Stem & Options */}
      <ScrollView style={styles.questionScroll} contentContainerStyle={styles.questionContent}>
        <View style={styles.stemCard}>
          <View style={styles.stemHeaderRow}>
            <Text style={styles.questionNumberLabel}>
              {currentSection.name} · Question {location.position}
            </Text>
            {currentProgress?.flagged && (
              <View style={styles.flaggedChip}>
                <Text style={styles.flaggedChipText}>⚑ Flagged</Text>
              </View>
            )}
          </View>
          <Text style={styles.stem}>{currentItem.stem}</Text>
        </View>

        <View style={styles.optionsList}>
          {currentItem.options.map((option) => {
            const isSelected = currentProgress?.selectedOption === option.label;
            return (
              <Pressable
                key={option.label}
                onPress={() => void selectOption(currentItem.itemId, option.label as OptionLabel)}
                style={({ pressed }) => [
                  styles.option,
                  isSelected && styles.optionSelected,
                  pressed && styles.buttonPressed,
                ]}
              >
                <View style={[styles.optionCircle, isSelected && styles.optionCircleSelected]}>
                  <Text style={[styles.optionCircleText, isSelected && styles.optionCircleTextSelected]}>
                    {option.label}
                  </Text>
                </View>
                <Text style={[styles.optionText, isSelected && styles.optionTextSelected]}>
                  {option.text}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Action Controls */}
        <View style={styles.actionRow}>
          <Pressable
            onPress={() => setSubmitState('confirming')}
            style={({ pressed }) => [styles.submitButton, pressed && styles.buttonPressed]}
          >
            <Text style={styles.submitButtonText}>Submit exam</Text>
          </Pressable>
          <Pressable
            onPress={() => void toggleFlag(currentItem.itemId)}
            style={({ pressed }) => [
              styles.flagButton,
              currentProgress?.flagged && styles.flagButtonActive,
              pressed && styles.buttonPressed,
            ]}
          >
            <Text
              style={[
                styles.flagButtonText,
                currentProgress?.flagged && styles.flagButtonTextActive,
              ]}
            >
              {currentProgress?.flagged ? '⚑ Unflag this item' : '⚐ Flag for review'}
            </Text>
          </Pressable>
        </View>
      </ScrollView>

      {/* Previous / Next: run through the whole exam, across subjects */}
      <View style={styles.navBar}>
        <Pressable
          accessibilityLabel="Previous question"
          disabled={previousItemId === null}
          onPress={() => previousItemId !== null && navigate(previousItemId)}
          style={({ pressed }) => [
            styles.navButton,
            previousItemId === null && styles.navButtonDisabled,
            pressed && styles.buttonPressed,
          ]}
        >
          <Text style={[styles.navButtonText, previousItemId === null && styles.navButtonTextDisabled]}>
            ◀ Previous
          </Text>
        </Pressable>
        <Pressable
          accessibilityLabel="Next question"
          disabled={nextItemId === null}
          onPress={() => nextItemId !== null && navigate(nextItemId)}
          style={({ pressed }) => [
            styles.navButton,
            styles.navButtonNext,
            nextItemId === null && styles.navButtonDisabled,
            pressed && styles.buttonPressed,
          ]}
        >
          <Text
            style={[
              styles.navButtonText,
              styles.navButtonTextNext,
              nextItemId === null && styles.navButtonTextDisabled,
            ]}
          >
            Next ▶
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
  },
  loadingText: {
    fontSize: 15,
    color: colors.textSecondary,
    fontWeight: '500',
  },
  submitCard: {
    margin: 20,
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    padding: 24,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 14,
    ...shadows.card,
  },
  submitTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  submitText: {
    fontSize: 15,
    color: colors.textSecondary,
    lineHeight: 22,
  },
  submitButton: {
    minHeight: 48,
    paddingHorizontal: 16,
    borderRadius: radii.md,
    borderWidth: 1.5,
    borderColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitButtonText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.primary,
  },
  examHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  subjectChip: {
    backgroundColor: colors.surfaceAlt,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radii.full,
  },
  subjectChipText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.brandNavy,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  timerBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.surfaceAlt,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.border,
  },
  timerBoxWarning: {
    backgroundColor: colors.warningLight,
    borderColor: colors.warningBorder,
  },
  timerBoxCritical: {
    backgroundColor: colors.dangerLight,
    borderColor: colors.dangerBorder,
  },
  timerIcon: {
    fontSize: 14,
  },
  timerText: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  timerTextWarning: {
    color: colors.warning,
  },
  timerTextCritical: {
    color: colors.danger,
  },
  subjectTabsWrapper: {
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingVertical: 8,
  },
  subjectTabsContent: {
    gap: 8,
    paddingHorizontal: 16,
  },
  subjectTab: {
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: radii.md,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },
  subjectTabActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  subjectTabText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  subjectTabTextActive: {
    color: colors.textInverted,
  },
  subjectTabCount: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textMuted,
  },
  subjectTabCountActive: {
    color: colors.primaryLight,
  },
  navBar: {
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  navButton: {
    flex: 1,
    minHeight: 48,
    borderRadius: radii.md,
    borderWidth: 1.5,
    borderColor: colors.borderDark,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navButtonNext: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  navButtonDisabled: {
    borderColor: colors.border,
    backgroundColor: colors.surfaceAlt,
  },
  navButtonText: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  navButtonTextNext: {
    color: colors.textInverted,
  },
  navButtonTextDisabled: {
    color: colors.textMuted,
  },
  paletteWrapper: {
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingVertical: 8,
  },
  palette: {
    flexGrow: 0,
  },
  paletteContent: {
    gap: 8,
    paddingHorizontal: 16,
  },
  paletteCell: {
    width: 38,
    height: 38,
    borderRadius: radii.sm,
    borderWidth: 1.5,
    borderColor: colors.borderDark,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  paletteCellAnswered: {
    backgroundColor: colors.success,
    borderColor: colors.success,
  },
  paletteCellFlagged: {
    borderColor: colors.warning,
    borderWidth: 2,
  },
  paletteCellCurrent: {
    borderColor: colors.primary,
    borderWidth: 2.5,
    backgroundColor: colors.primaryLight,
  },
  paletteCellText: {
    fontWeight: '700',
    fontSize: 13,
    color: colors.textPrimary,
  },
  paletteCellTextAnswered: {
    color: colors.textInverted,
  },
  paletteCellTextCurrent: {
    color: colors.primaryDark,
  },
  flagDot: {
    position: 'absolute',
    top: 2,
    right: 2,
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.warning,
  },
  questionScroll: {
    flex: 1,
  },
  questionContent: {
    padding: 16,
    gap: 14,
    paddingBottom: 32,
  },
  stemCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    padding: 18,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 10,
    ...shadows.subtle,
  },
  stemHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  questionNumberLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  flaggedChip: {
    backgroundColor: colors.warningLight,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radii.xs,
  },
  flaggedChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.warning,
  },
  stem: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.textPrimary,
    lineHeight: 24,
  },
  optionsList: {
    gap: 10,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: 14,
    gap: 12,
    ...shadows.subtle,
  },
  optionSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.primaryLight,
  },
  optionCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: colors.borderDark,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceAlt,
  },
  optionCircleSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  optionCircleText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  optionCircleTextSelected: {
    color: colors.textInverted,
  },
  optionText: {
    fontSize: 15,
    color: colors.textPrimary,
    flex: 1,
    lineHeight: 21,
  },
  optionTextSelected: {
    color: colors.primaryDark,
    fontWeight: '600',
  },
  actionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 6,
  },
  flagButton: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderDark,
    backgroundColor: colors.surface,
  },
  flagButtonActive: {
    backgroundColor: colors.warningLight,
    borderColor: colors.warningBorder,
  },
  flagButtonText: {
    color: colors.textSecondary,
    fontWeight: '600',
    fontSize: 14,
  },
  flagButtonTextActive: {
    color: colors.warning,
  },
  buttonPressed: {
    opacity: 0.85,
  },
});
