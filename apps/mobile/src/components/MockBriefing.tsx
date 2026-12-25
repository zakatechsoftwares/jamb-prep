import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { MockBlueprint } from '@jamb/shared';
import { downloadAvailablePacks } from '../lib/content-sync';
import { DEMO_DURATION_MINUTES, DEMO_ITEMS } from '../lib/demo-fixture';
import {
  loadFullMockAvailability,
  type FullMockAvailability,
  type MockKind,
} from '../lib/mock-exam';
import { colors, radii, shadows } from '../theme';

function questionCount(blueprint: MockBlueprint): number {
  return blueprint.subjects.reduce((sum, subject) => sum + subject.itemsPerSubject, 0);
}

/**
 * What a candidate sees before a mock: the full exam when this device can
 * build one, or exactly what is missing when it cannot. The demo is always
 * offered, and always labelled as one.
 */
export function MockBriefing({
  error,
  onStart,
}: {
  error: string | null;
  onStart: (kind: MockKind) => Promise<void>;
}) {
  const router = useRouter();
  const [availability, setAvailability] = useState<FullMockAvailability | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState<'checking' | MockKind | null>(null);

  const refresh = useCallback(async () => {
    try {
      setAvailability(await loadFullMockAvailability());
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function checkForQuestions() {
    setBusy('checking');
    await downloadAvailablePacks().catch(() => undefined);
    await refresh();
    setBusy(null);
  }

  async function start(kind: MockKind) {
    setBusy(kind);
    await onStart(kind);
    setBusy(null);
  }

  const blueprint = availability?.kind === 'checked' ? availability.blueprint : null;
  const ready = availability?.kind === 'checked' && availability.readiness.ready;
  const canCheck =
    loadFailed ||
    availability?.kind === 'not_downloaded' ||
    (availability?.kind === 'checked' && !ready);

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
      {error && (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      )}

      <View style={styles.card}>
        <Text style={styles.title}>Full mock exam</Text>
        {blueprint && (
          <Text style={styles.text}>
            {questionCount(blueprint)} questions · {blueprint.totalDurationMinutes} minutes ·{' '}
            {blueprint.totalMarks} marks
          </Text>
        )}

        {ready && (
          <>
            <Text style={styles.text}>
              Move freely between subjects and questions. There is no negative marking, so attempt
              everything. The timer keeps running if you close the app.
            </Text>
            <Pressable
              disabled={busy !== null}
              onPress={() => void start('full')}
              style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
            >
              <Text style={styles.primaryButtonText}>
                {busy === 'full' ? 'Preparing your paper…' : 'Start full mock'}
              </Text>
            </Pressable>
          </>
        )}

        {availability?.kind === 'checked' && !ready && (
          <>
            <Text style={styles.lockedText}>
              🔒 Locked until every subject has enough reviewed questions.
            </Text>
            {availability.readiness.subjects.map((subject) => (
              <View key={subject.subjectId} style={styles.subjectRow}>
                <Text style={styles.subjectName}>{subject.subjectName}</Text>
                <Text style={subject.missing === 0 ? styles.subjectReady : styles.subjectShort}>
                  {subject.missing === 0
                    ? '✓ Ready'
                    : `${subject.available} of ${subject.required} · ${subject.missing} more needed`}
                </Text>
              </View>
            ))}
          </>
        )}

        {availability?.kind === 'not_registered' && (
          <>
            <Text style={styles.text}>Register and choose your course to get your own paper.</Text>
            <Pressable
              onPress={() => router.push('/register')}
              style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
            >
              <Text style={styles.primaryButtonText}>Register</Text>
            </Pressable>
          </>
        )}

        {availability?.kind === 'no_course' && (
          <>
            <Text style={styles.text}>Choose your course so we know your four subjects.</Text>
            <Pressable
              onPress={() => router.push('/choose-course')}
              style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
            >
              <Text style={styles.primaryButtonText}>Choose course</Text>
            </Pressable>
          </>
        )}

        {availability?.kind === 'not_downloaded' && (
          <Text style={styles.text}>
            Your exam has not been downloaded yet. Connect to the internet once, then you can take
            it offline.
          </Text>
        )}

        {loadFailed && <Text style={styles.text}>Your exam could not be checked. Try again.</Text>}

        {canCheck && (
          <Pressable
            disabled={busy !== null}
            onPress={() => void checkForQuestions()}
            style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
          >
            <Text style={styles.secondaryButtonText}>
              {busy === 'checking' ? 'Checking…' : 'Check for new questions'}
            </Text>
          </Pressable>
        )}
      </View>

      <View style={styles.card}>
        <View style={styles.demoBadge}>
          <Text style={styles.demoBadgeText}>DEMO</Text>
        </View>
        <Text style={styles.title}>Try the exam screen</Text>
        <Text style={styles.text}>
          {DEMO_ITEMS.length} sample questions in {DEMO_DURATION_MINUTES} minutes. It is the same
          for everyone and is not a full mock.
        </Text>
        <Pressable
          disabled={busy !== null}
          onPress={() => void start('demo')}
          style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
        >
          <Text style={styles.secondaryButtonText}>Start demo</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  container: { padding: 16, gap: 16, paddingBottom: 32 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    padding: 20,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 12,
    ...shadows.card,
  },
  title: { fontSize: 20, fontWeight: '800', color: colors.textPrimary },
  text: { fontSize: 15, color: colors.textSecondary, lineHeight: 22 },
  lockedText: { fontSize: 15, fontWeight: '700', color: colors.textPrimary, lineHeight: 22 },
  subjectRow: {
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    gap: 2,
  },
  subjectName: { fontSize: 15, fontWeight: '700', color: colors.textPrimary },
  subjectReady: { fontSize: 14, color: colors.success },
  subjectShort: { fontSize: 14, color: colors.textSecondary },
  primaryButton: {
    minHeight: 48,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryButtonText: { color: colors.textInverted, fontWeight: '700', fontSize: 16 },
  secondaryButton: {
    minHeight: 48,
    borderRadius: radii.md,
    borderWidth: 1.5,
    borderColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryButtonText: { color: colors.primary, fontWeight: '700', fontSize: 15 },
  demoBadge: {
    alignSelf: 'flex-start',
    backgroundColor: colors.warningLight,
    borderWidth: 1,
    borderColor: colors.warningBorder,
    borderRadius: radii.full,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  demoBadgeText: { fontSize: 12, fontWeight: '800', color: colors.textPrimary },
  errorBox: {
    backgroundColor: colors.dangerLight,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    borderRadius: radii.md,
    padding: 14,
  },
  errorText: { fontSize: 15, color: colors.danger, lineHeight: 22 },
  pressed: { opacity: 0.7 },
});
