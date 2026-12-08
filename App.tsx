import Feather from '@expo/vector-icons/Feather';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Pressable,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  type ScrollViewInstance,
} from 'react-native';
import { Autocomplete } from './src/components/Autocomplete';
import {
  EMPTY_DRAFT,
  formatWorkoutDate,
  formatWorkoutTime,
  groupWorkouts,
  isWorkout,
  latestWorkoutForPair,
  parseWorkoutCsv,
  todayWorkoutSummary,
  workoutsToCsv,
  type Workout,
  type WorkoutDraft,
} from './src/domain';
import { colors, ui } from './src/styles';

type Tab = 'workout' | 'history' | 'settings';
type Notice = { text: string; error?: boolean } | null;

const WORKOUTS_KEY = 'workout-ledger.workouts.v1';
const DRAFT_KEY = 'workout-ledger.draft.v1';

export default function App() {
  const { width } = useWindowDimensions();
  const [tab, setTab] = useState<Tab>('workout');
  const [workouts, setWorkouts] = useState<Workout[]>([]);
  const [draft, setDraft] = useState<WorkoutDraft>(EMPTY_DRAFT);
  const [exerciseFilter, setExerciseFilter] = useState('');
  const [locationFilter, setLocationFilter] = useState('');
  const [now, setNow] = useState(() => new Date());
  const [ready, setReady] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const scrollRef = useRef<ScrollViewInstance | null>(null);
  const persistenceQueue = useRef<Promise<void>>(Promise.resolve());
  const toastOpacity = useRef(new Animated.Value(0)).current;
  const toastOffset = useRef(new Animated.Value(8)).current;

  useEffect(() => {
    let active = true;
    Promise.all([AsyncStorage.getItem(WORKOUTS_KEY), AsyncStorage.getItem(DRAFT_KEY)])
      .then(([storedWorkouts, storedDraft]) => {
        if (!active) return;
        if (storedWorkouts) {
          const parsed: unknown = JSON.parse(storedWorkouts);
          if (!Array.isArray(parsed) || !parsed.every(isWorkout)) {
            throw new Error('Saved workout data is invalid.');
          }
          setWorkouts(parsed);
        }
        if (storedDraft) {
          const parsedDraft: unknown = JSON.parse(storedDraft);
          if (!isDraft(parsedDraft)) throw new Error('Saved form data is invalid.');
          setDraft(parsedDraft);
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setNotice({
            text: `Could not load local data: ${errorMessage(error)}`,
            error: true,
          });
        }
      })
      .finally(() => {
        if (active) setReady(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    persist(WORKOUTS_KEY, JSON.stringify(workouts));
  }, [ready, workouts]);

  useEffect(() => {
    if (!ready) return;
    persist(DRAFT_KEY, JSON.stringify(draft));
  }, [draft, ready]);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    toastOpacity.stopAnimation();
    toastOffset.stopAnimation();
    if (!notice) {
      toastOpacity.setValue(0);
      toastOffset.setValue(8);
      return;
    }

    Animated.parallel([
      Animated.timing(toastOpacity, {
        toValue: 1,
        duration: 220,
        useNativeDriver: true,
      }),
      Animated.timing(toastOffset, {
        toValue: 0,
        duration: 220,
        useNativeDriver: true,
      }),
    ]).start();

    const timer = setTimeout(() => {
      Animated.parallel([
        Animated.timing(toastOpacity, {
          toValue: 0,
          duration: 420,
          useNativeDriver: true,
        }),
        Animated.timing(toastOffset, {
          toValue: 8,
          duration: 420,
          useNativeDriver: true,
        }),
      ]).start(({ finished }) => {
        if (finished) setNotice((current) => (current === notice ? null : current));
      });
    }, 2600);

    return () => {
      clearTimeout(timer);
      toastOpacity.stopAnimation();
      toastOffset.stopAnimation();
    };
  }, [notice, toastOffset, toastOpacity]);

  const locations = useMemo(
    () => [...new Set(workouts.map((workout) => workout.location))].sort(),
    [workouts],
  );
  const exercises = useMemo(
    () => [...new Set(workouts.map((workout) => workout.exercise))].sort(),
    [workouts],
  );
  const groups = useMemo(
    () => groupWorkouts(workouts, exerciseFilter, locationFilter),
    [exerciseFilter, locationFilter, workouts],
  );
  const todaysWorkouts = useMemo(
    () =>
      workouts
        .filter((workout) => isToday(workout.datetime, now))
        .sort((a, b) => Date.parse(b.datetime) - Date.parse(a.datetime)),
    [now, workouts],
  );
  function persist(key: string, value: string) {
    const write = persistenceQueue.current.then(() => AsyncStorage.setItem(key, value));
    persistenceQueue.current = write.catch((error: unknown) => {
      setNotice({
        text: `Could not save local data: ${errorMessage(error)}`,
        error: true,
      });
    });
  }

  function updateDraft(field: keyof WorkoutDraft, value: string) {
    setDraft((current) => {
      const next: WorkoutDraft = { ...current, [field]: value };
      if (field === 'location' || field === 'exercise') {
        const latest =
          next.location && next.exercise
            ? latestWorkoutForPair(workouts, next.location, next.exercise)
            : undefined;
        next.rep = latest?.rep ?? '';
        next.weight = latest?.weight ?? '';
      }
      return next;
    });
  }

  function addWorkout() {
    const location = draft.location.trim();
    const exercise = draft.exercise.trim();
    const rep = draft.rep.trim();
    const weight = draft.weight.trim();
    if (!location || !exercise || !rep || !weight) {
      setNotice({ text: 'Fill in location, exercise, reps, and weight to save this set.', error: true });
      return;
    }
    if (!/^\d+$/.test(rep) || !/^\d+(?:\.\d+)?$/.test(weight)) {
      setNotice({ text: 'Reps must be a whole number and weight must be a number.', error: true });
      return;
    }

    const workout: Workout = {
      uuid: createUuid(),
      datetime: new Date().toISOString(),
      location,
      exercise,
      rep,
      weight,
    };
    setWorkouts((current) => [workout, ...current]);
    setNotice({ text: 'Set saved on this device.' });
  }

  function clearDraft() {
    setDraft(EMPTY_DRAFT);
    setNotice({ text: 'Entry fields cleared.' });
  }

  function removeWorkout(uuid: string) {
    setWorkouts((current) => current.filter((workout) => workout.uuid !== uuid));
    setNotice({ text: 'Workout removed.' });
  }

  function copyToEntry(workout: Workout) {
    setDraft({
      location: workout.location,
      exercise: workout.exercise,
      rep: workout.rep,
      weight: workout.weight,
    });
    setTab('workout');
    scrollRef.current?.scrollTo({ y: 0, animated: true });
    setNotice({ text: 'Set copied to the entry form.' });
  }

  function selectRecord(workout: Workout) {
    copyToEntry(workout);
  }

  async function copyText(text: string) {
    if (typeof navigator === 'undefined' || !navigator.clipboard) {
      throw new Error('Clipboard access is unavailable in this browser.');
    }
    await navigator.clipboard.writeText(text);
  }

  async function copyToday() {
    try {
      await copyText(todayWorkoutSummary(workouts));
      setNotice({ text: "Today's workout copied to your clipboard." });
    } catch (error) {
      setNotice({ text: `Could not copy today's workout: ${errorMessage(error)}`, error: true });
    }
  }

  function exportCsv() {
    if (typeof document === 'undefined') {
      setNotice({ text: 'CSV export is available in the browser app.', error: true });
      return;
    }
    const blob = new Blob([workoutsToCsv(workouts)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `workouts-${localDateStamp(now)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    setNotice({ text: `${workouts.length} workout${workouts.length === 1 ? '' : 's'} exported.` });
  }

  function importCsv() {
    if (typeof document === 'undefined') {
      setNotice({ text: 'CSV import is available in the browser app.', error: true });
      return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.csv,text/csv';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        const incoming = parseWorkoutCsv(await file.text());
        const knownIds = new Set(workouts.map((workout) => workout.uuid));
        const newRecords = incoming.filter((workout) => {
          if (knownIds.has(workout.uuid)) return false;
          knownIds.add(workout.uuid);
          return true;
        });
        setWorkouts((current) => {
          return [...current, ...newRecords];
        });
        setNotice({
          text: `${newRecords.length} workout${newRecords.length === 1 ? '' : 's'} imported${
            incoming.length === newRecords.length ? '.' : `; ${incoming.length - newRecords.length} duplicate UUIDs skipped.`
          }`,
        });
      } catch (error) {
        setNotice({ text: `Could not import CSV: ${errorMessage(error)}`, error: true });
      }
    };
    input.click();
  }

  function deleteAll() {
    setWorkouts([]);
    setConfirmDelete(false);
    setNotice({ text: 'All workout records have been deleted.' });
  }

  return (
    <View style={[ui.app, Platform.OS === 'web' && styles.webNoise]}>
      <StatusBar style="light" />
      <ScrollView
        contentContainerStyle={[ui.page, width < 540 && styles.mobilePage]}
        keyboardShouldPersistTaps="handled"
        ref={scrollRef}
        showsVerticalScrollIndicator={false}
      >
        {!ready ? (
          <View style={ui.emptyState}>
            <Text style={ui.emptyText}>Loading your local workout journal…</Text>
          </View>
        ) : (
          <>
            {tab === 'workout' && (
              <>
                <View style={[ui.card, styles.formCard]}>
                  <View style={ui.formFields}>
                    <Autocomplete
                      label="Jim location"
                      onChange={(value) => updateDraft('location', value)}
                      options={locations}
                      placeholder="Where are you training?"
                      value={draft.location}
                    />
                    <Autocomplete
                      label="Exercise"
                      onChange={(value) => updateDraft('exercise', value)}
                      options={exercises}
                      placeholder="Search or enter an exercise"
                      value={draft.exercise}
                    />
                    <View style={ui.inputRow}>
                      <NumericField
                        label="Reps"
                        onChange={(value) => updateDraft('rep', value)}
                        placeholder="0"
                        value={draft.rep}
                      />
                      <NumericField
                        label="Weight · lb"
                        onChange={(value) => updateDraft('weight', value)}
                        placeholder="0"
                        value={draft.weight}
                      />
                    </View>
                  </View>
                  <View style={ui.buttonsRow}>
                    <Pressable
                      accessibilityRole="button"
                      onPress={addWorkout}
                      style={({ pressed }) => [ui.primaryButton, pressed && styles.pressed]}
                    >
                      <Feather color="#20291c" name="plus" size={16} />
                      <Text style={ui.primaryButtonText}>SAVE SET</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      onPress={clearDraft}
                      style={({ pressed }) => [ui.secondaryButton, pressed && styles.pressed]}
                    >
                      <Feather color={colors.muted} name="rotate-ccw" size={14} />
                      <Text style={ui.secondaryButtonText}>CLEAR</Text>
                    </Pressable>
                  </View>
                </View>

                <View style={ui.clock}>
                  <View style={styles.clockLabelGroup}>
                    <Feather color={colors.orange} name="clock" size={15} />
                    <Text style={ui.clockLabel}>YOUR SESSION</Text>
                  </View>
                  <Text style={ui.clockValue}>{formatClock(now)}</Text>
                </View>

                <View style={[ui.sectionHeading, styles.todaySectionHeading]}>
                  <Text style={ui.sectionTitle}>Today’s set</Text>
                  <Text style={ui.sectionMeta}>
                    {todaysWorkouts.length} SET{todaysWorkouts.length === 1 ? '' : 'S'}
                  </Text>
                </View>
                {todaysWorkouts.length === 0 ? (
                  <View style={ui.emptyState}>
                    <Text style={[ui.emptyTitle, styles.emptyTitleTight]}>Your set goes here</Text>
                  </View>
                ) : (
                  todaysWorkouts.map((workout) => (
                    <WorkoutCard
                      key={workout.uuid}
                      onCopy={() => copyToEntry(workout)}
                      onDelete={() => removeWorkout(workout.uuid)}
                      workout={workout}
                    />
                  ))
                )}
              </>
            )}

            {tab === 'history' && (
              <>
                <View style={ui.filterCard}>
                  <View style={[ui.inputRow, width < 540 && styles.mobileFilters]}>
                    <Autocomplete
                      label="Exercise"
                      onChange={setExerciseFilter}
                      options={exercises}
                      placeholder="All movements"
                      value={exerciseFilter}
                    />
                    <Autocomplete
                      label="Jim location"
                      onChange={setLocationFilter}
                      options={locations}
                      placeholder="All locations"
                      value={locationFilter}
                    />
                  </View>
                </View>
                <View style={[ui.sectionHeading, styles.historySectionHeading]}>
                  <Text style={ui.sectionTitle}>Results:</Text>
                </View>
                {groups.length === 0 ? (
                  workouts.length === 0 ? (
                    <View style={ui.emptyState}>
                      <Text style={[ui.emptyTitle, styles.emptyTitleTight]}>
                        Your history starts here.
                      </Text>
                    </View>
                  ) : (
                    <EmptyState
                      title="Nothing matches yet."
                      text="Only exercises with logged sets appear in results. Try another filter or clear one."
                    />
                  )
                ) : (
                  groups.map((group) => (
                    <View
                      key={`${group.exercise.toLowerCase()}-${group.location.toLowerCase()}`}
                      style={ui.historyCard}
                    >
                      <View style={ui.historyTop}>
                        <View style={styles.historyTitleBlock}>
                          <Text style={ui.historyExercise}>{group.exercise}</Text>
                          <Text style={ui.historyLocation}>
                            <Feather color={colors.quiet} name="map-pin" size={11} />{' '}
                            {group.location}
                          </Text>
                        </View>
                        <View style={ui.badgeButtons}>
                          <LetterButton
                            accessibilityLabel={`Copy max for ${group.exercise}`}
                            letter="M"
                            onPress={() => selectRecord(group.max)}
                          />
                          <LetterButton
                            accessibilityLabel={`Copy latest for ${group.exercise}`}
                            letter="P"
                            onPress={() => selectRecord(group.latest)}
                          />
                        </View>
                      </View>
                      <View style={ui.statsRow}>
                        <StatBox
                          label="MAX"
                          workout={group.max}
                          caption="by weight, then reps"
                        />
                        <StatBox
                          label="LATEST"
                          workout={group.latest}
                          caption={formatWorkoutDate(group.latest.datetime)}
                        />
                      </View>
                      <View style={ui.historyList}>
                        {group.records.slice(0, 4).map((record) => (
                          <View key={record.uuid} style={ui.historyLine}>
                            <Text style={ui.historyLineLeft}>
                              {formatWorkoutDate(record.datetime)} · {formatWorkoutTime(record.datetime)}
                            </Text>
                            <Text style={ui.historyLineRight}>
                              {record.rep} × {record.weight} lb
                            </Text>
                          </View>
                        ))}
                      </View>
                    </View>
                  ))
                )}
              </>
            )}

            {tab === 'settings' && (
              <>
                <View style={styles.dataSummary}>
                  <View style={styles.summaryIcon}>
                    <Feather color={colors.lime} name="database" size={19} />
                  </View>
                  <View style={styles.summaryCopy}>
                    <Text style={styles.summaryNumber}>{workouts.length}</Text>
                    <Text style={styles.summaryCaption}>
                      workout record{workouts.length === 1 ? '' : 's'} stored on this device
                    </Text>
                  </View>
                  <View style={styles.localStamp}>
                    <Text style={styles.localStampText}>LOCAL</Text>
                  </View>
                </View>
                <View style={ui.settingsCard}>
                  <SettingButton
                    description="Save every workout as a portable CSV file."
                    icon="download"
                    onPress={exportCsv}
                    title="Export workouts"
                  />
                  <SettingButton
                    description="Add rows from a CSV with the required workout columns."
                    icon="upload"
                    onPress={importCsv}
                    title="Import workouts"
                  />
                  <SettingButton
                    description="Copy today's sets and session duration as plain text."
                    icon="clipboard"
                    onPress={copyToday}
                    title="Copy today’s session"
                  />
                  <SettingButton
                    danger
                    description="Permanently remove every workout record on this device."
                    icon="trash-2"
                    onPress={() => setConfirmDelete(true)}
                    title="Delete all workouts"
                  />
                </View>
                {confirmDelete && (
                  <View style={ui.confirmBox}>
                    <Text style={ui.confirmTitle}>Delete every workout?</Text>
                    <Text style={ui.confirmText}>
                      This can’t be undone. Export a CSV first if you want to keep a copy.
                    </Text>
                    <View style={ui.buttonsRow}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setConfirmDelete(false)}
                        style={ui.secondaryButton}
                      >
                        <Text style={ui.secondaryButtonText}>CANCEL</Text>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        onPress={deleteAll}
                        style={[ui.primaryButton, styles.deleteButton]}
                      >
                        <Feather color={colors.cream} name="trash-2" size={14} />
                        <Text style={[ui.primaryButtonText, styles.deleteButtonText]}>DELETE ALL</Text>
                      </Pressable>
                    </View>
                  </View>
                )}
              </>
            )}
          </>
        )}
      </ScrollView>

      {notice && (
        <Animated.View
          pointerEvents="none"
          style={[
            ui.notice,
            notice.error && ui.noticeError,
            styles.toast,
            { opacity: toastOpacity, transform: [{ translateY: toastOffset }] },
          ]}
        >
          <Feather
            color={notice.error ? colors.red : colors.lime}
            name={notice.error ? 'alert-circle' : 'check-circle'}
            size={16}
          />
          <Text style={ui.noticeText}>{notice.text}</Text>
        </Animated.View>
      )}

      <View style={ui.bottomNav}>
        <View style={ui.navInner}>
          <NavItem
            active={tab === 'workout'}
            icon="dumbbell"
            label="LOG"
            onPress={() => {
              setTab('workout');
              scrollRef.current?.scrollTo({ y: 0, animated: true });
            }}
          />
          <NavItem
            active={tab === 'history'}
            icon="format-list-bulleted"
            label="HISTORY"
            onPress={() => {
              setTab('history');
              scrollRef.current?.scrollTo({ y: 0, animated: true });
            }}
          />
          <NavItem
            active={tab === 'settings'}
            icon="cog-outline"
            label="SETTINGS"
            onPress={() => {
              setTab('settings');
              scrollRef.current?.scrollTo({ y: 0, animated: true });
            }}
          />
        </View>
      </View>
    </View>
  );
}

function NumericField({
  label,
  value,
  placeholder,
  onChange,
}: {
  label: string;
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
}) {
  return (
    <View style={styles.numericField}>
      <Text style={styles.numericLabel}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        keyboardType="decimal-pad"
        onChangeText={(text) => onChange(text.replace(/[^\d.]/g, ''))}
        placeholder={placeholder}
        placeholderTextColor={colors.muted}
        returnKeyType="done"
        style={styles.numericInput}
        value={value}
      />
    </View>
  );
}

function WorkoutCard({
  workout,
  onDelete,
  onCopy,
}: {
  workout: Workout;
  onDelete: () => void;
  onCopy: () => void;
}) {
  return (
    <View style={ui.workoutCard}>
      <View style={ui.workoutTop}>
        <View>
          <Text style={ui.workoutDate}>
            {formatWorkoutDate(workout.datetime)} · {formatWorkoutTime(workout.datetime)}
          </Text>
          <Text style={ui.workoutLocation}>{workout.location}</Text>
        </View>
        <View style={ui.iconActions}>
          <IconButton
            accessibilityLabel="Copy workout to entry form"
            icon="copy"
            onPress={onCopy}
          />
          <IconButton accessibilityLabel="Delete workout" icon="x" onPress={onDelete} />
        </View>
      </View>
      <Text style={ui.workoutExercise}>{workout.exercise}</Text>
      <Text style={ui.workoutNumbers}>
        {workout.rep} reps <Text style={styles.numberDivider}>/</Text> {workout.weight} lb
      </Text>
    </View>
  );
}

function StatBox({
  label,
  workout,
  caption,
}: {
  label: string;
  workout: Workout;
  caption: string;
}) {
  return (
    <View style={ui.statBox}>
      <Text style={ui.statLabel}>{label}</Text>
      <Text style={ui.statValue}>
        {workout.rep} × {workout.weight}
      </Text>
      <Text style={ui.statCaption}>{caption}</Text>
    </View>
  );
}

function EmptyState({ title, text }: { title: string; text: string }) {
  return (
    <View style={ui.emptyState}>
      <Feather color={colors.orange} name="wind" size={20} />
      <Text style={ui.emptyTitle}>{title}</Text>
      <Text style={ui.emptyText}>{text}</Text>
    </View>
  );
}

function LetterButton({
  letter,
  onPress,
  accessibilityLabel,
}: {
  letter: string;
  onPress: () => void;
  accessibilityLabel: string;
}) {
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [ui.badgeButton, pressed && styles.pressed]}
    >
      <Text style={ui.badgeButtonText}>{letter}</Text>
    </Pressable>
  );
}

function IconButton({
  icon,
  onPress,
  accessibilityLabel,
}: {
  icon: React.ComponentProps<typeof Feather>['name'];
  onPress: () => void;
  accessibilityLabel: string;
}) {
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [ui.iconButton, pressed && styles.pressed]}
    >
      <Feather color={colors.muted} name={icon} size={15} />
    </Pressable>
  );
}

function SettingButton({
  title,
  description,
  icon,
  onPress,
  danger = false,
}: {
  title: string;
  description: string;
  icon: React.ComponentProps<typeof Feather>['name'];
  onPress: () => void;
  danger?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        ui.settingButton,
        danger && ui.settingDanger,
        pressed && styles.pressed,
      ]}
    >
      <View style={danger ? ui.dangerIcon : ui.settingIcon}>
        <Feather color={danger ? colors.red : colors.lime} name={icon} size={16} />
      </View>
      <View style={ui.settingTextWrap}>
        <Text style={ui.settingTitle}>{title}</Text>
        <Text style={ui.settingDescription}>{description}</Text>
      </View>
      <Feather color={colors.quiet} name="chevron-right" size={17} />
    </Pressable>
  );
}

function NavItem({
  active,
  icon,
  label,
  onPress,
}: {
  active: boolean;
  icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={({ pressed }) => [
        ui.navItem,
        active && ui.navActive,
        pressed && styles.pressed,
      ]}
    >
      <MaterialCommunityIcons
        color={active ? colors.lime : colors.quiet}
        name={icon}
        size={21}
      />
      <Text style={[ui.navLabel, active && ui.navLabelActive]}>{label}</Text>
    </Pressable>
  );
}

function isDraft(value: unknown): value is WorkoutDraft {
  if (!value || typeof value !== 'object') return false;
  const draft = value as Record<string, unknown>;
  return (
    typeof draft.location === 'string' &&
    typeof draft.exercise === 'string' &&
    typeof draft.rep === 'string' &&
    typeof draft.weight === 'string'
  );
}

function createUuid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (character) => {
    const random = Math.floor(Math.random() * 16);
    return (character === 'x' ? random : (random & 0x3) | 0x8).toString(16);
  });
}

function isToday(datetime: string, now: Date): boolean {
  const date = new Date(datetime);
  return (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  );
}

function formatClock(date: Date): string {
  return `${date.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  })}`.toLowerCase();
}

function localDateStamp(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unknown error';
}

const styles = StyleSheet.create({
  todaySectionHeading: {
    marginTop: 16,
  },
  historySectionHeading: {
    marginTop: 10,
  },
  toast: {
    alignSelf: 'center',
    bottom: 94,
    elevation: 30,
    left: 16,
    marginBottom: 0,
    maxWidth: 480,
    position: 'absolute',
    right: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.35,
    shadowRadius: 18,
    zIndex: 200,
  },
  mobilePage: {
    paddingHorizontal: 17,
    paddingTop: 17,
  },
  webNoise: {
    backgroundImage:
      'radial-gradient(circle at 23% 31%, rgba(255,255,255,0.13) 0.5px, transparent 0.8px), radial-gradient(circle at 67% 72%, rgba(255,255,255,0.09) 0.5px, transparent 0.8px), radial-gradient(circle at 41% 15%, rgba(255,255,255,0.05) 0.6px, transparent 0.9px), radial-gradient(circle at 79% 22%, rgba(255,255,255,0.04) 0.6px, transparent 1px), radial-gradient(circle at 12% 83%, rgba(255,255,255,0.03) 0.7px, transparent 1px)',
    backgroundRepeat: 'repeat',
    backgroundSize: '5px 7px, 8px 11px, 13px 17px, 19px 23px, 29px 31px',
  },
  formCard: {
    zIndex: 2,
  },
  emptyTitleTight: {
    marginTop: 0,
  },
  clockLabelGroup: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 9,
  },
  pressed: {
    opacity: 0.72,
  },
  numericField: {
    flex: 1,
    minWidth: 0,
  },
  numericLabel: {
    color: colors.muted,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.4,
    marginBottom: 8,
    textTransform: 'uppercase',
  },
  numericInput: {
    backgroundColor: 'rgba(255,255,255,0.055)',
    borderColor: 'rgba(232,237,221,0.14)',
    borderRadius: 12,
    borderWidth: 1,
    color: colors.cream,
    fontSize: 16,
    minHeight: 50,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  historyTitleBlock: {
    flex: 1,
    paddingRight: 10,
  },
  numberDivider: {
    color: colors.quiet,
    fontWeight: '400',
  },
  mobileFilters: {
    flexDirection: 'column',
  },
  dataSummary: {
    alignItems: 'center',
    backgroundColor: 'rgba(196,223,138,0.08)',
    borderColor: 'rgba(196,223,138,0.2)',
    borderRadius: 17,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 14,
    marginBottom: 30,
    padding: 18,
  },
  summaryIcon: {
    alignItems: 'center',
    backgroundColor: 'rgba(196,223,138,0.1)',
    borderRadius: 12,
    height: 42,
    justifyContent: 'center',
    width: 42,
  },
  summaryCopy: {
    flex: 1,
  },
  summaryNumber: {
    color: colors.cream,
    fontFamily: 'Georgia',
    fontSize: 23,
  },
  summaryCaption: {
    color: colors.muted,
    fontSize: 11,
    marginTop: 3,
  },
  localStamp: {
    borderColor: 'rgba(196,223,138,0.25)',
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  localStampText: {
    color: colors.lime,
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 1,
  },
  deleteButton: {
    backgroundColor: '#923f39',
  },
  deleteButtonText: {
    color: colors.cream,
  },
});
