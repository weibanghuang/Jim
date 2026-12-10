export type Workout = {
  uuid: string;
  datetime: string;
  location: string;
  exercise: string;
  rep: string;
  weight: string;
};

export type WorkoutDraft = Omit<Workout, 'uuid' | 'datetime'>;

export type ExerciseGroup = {
  exercise: string;
  location: string;
  records: Workout[];
  latest: Workout;
  max: Workout;
};

export function formatTitleCase(value: string): string {
  return value
    .toLowerCase()
    .replace(/(^|[\s\p{P}])\p{L}/gu, (match) => match.toUpperCase());
}

export const EMPTY_DRAFT: WorkoutDraft = {
  location: '',
  exercise: '',
  rep: '',
  weight: '',
};

export function isWorkout(value: unknown): value is Workout {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.uuid === 'string' &&
    record.uuid.trim().length > 0 &&
    typeof record.datetime === 'string' &&
    !Number.isNaN(Date.parse(record.datetime)) &&
    typeof record.location === 'string' &&
    record.location.trim().length > 0 &&
    typeof record.exercise === 'string' &&
    record.exercise.trim().length > 0 &&
    typeof record.rep === 'string' &&
    /^\d+$/.test(record.rep.trim()) &&
    typeof record.weight === 'string' &&
    /^\d+(?:\.\d+)?$/.test(record.weight.trim())
  );
}

export function latestWorkoutForPair(
  workouts: Workout[],
  location: string,
  exercise: string,
): Workout | undefined {
  const normalizedLocation = location.trim().toLowerCase();
  const normalizedExercise = exercise.trim().toLowerCase();
  if (!normalizedLocation || !normalizedExercise) return undefined;

  return workouts
    .filter(
      (workout) =>
        workout.location.trim().toLowerCase() === normalizedLocation &&
        workout.exercise.trim().toLowerCase() === normalizedExercise,
    )
    .sort((a, b) => Date.parse(b.datetime) - Date.parse(a.datetime))[0];
}

export function parseWorkoutCsv(csv: string): Workout[] {
  const rows = parseCsvRows(csv);
  if (rows.length < 2) throw new Error('The CSV has no workout rows.');

  const headers = rows[0].map((header) => header.replace(/^\uFEFF/, '').trim().toLowerCase());
  const required = ['uuid', 'datetime', 'location', 'exercise', 'rep', 'weight'];
  const indexes = required.map((header) => headers.indexOf(header));
  if (indexes.some((index) => index < 0)) {
    throw new Error('CSV must include uuid, datetime, location, exercise, rep, and weight columns.');
  }

  return rows.slice(1).map((row, rowIndex) => {
    const values = indexes.map((index) => row[index]?.trim() ?? '');
    const [uuid, datetime, location, exercise, rep, weight] = values;
    const workout = { uuid, datetime, location, exercise, rep, weight };
    if (!isWorkout(workout) || !location || !exercise || !rep || !weight) {
      throw new Error(`Invalid workout data on CSV row ${rowIndex + 2}.`);
    }
    return workout;
  });
}

export function workoutsToCsv(workouts: Workout[]): string {
  const rows = [
    ['uuid', 'datetime', 'location', 'exercise', 'rep', 'weight'],
    ...workouts.map(({ uuid, datetime, location, exercise, rep, weight }) => [
      uuid,
      datetime,
      location,
      exercise,
      rep,
      weight,
    ]),
  ];
  return rows.map((row) => row.map(escapeCsv).join(',')).join('\r\n');
}

export function groupWorkouts(
  workouts: Workout[],
  exerciseQuery: string,
  locationQuery: string,
): ExerciseGroup[] {
  const exerciseFilter = exerciseQuery.trim().toLowerCase();
  const locationFilter = locationQuery.trim().toLowerCase();
  const combineLocations = !exerciseFilter && !locationFilter;
  const grouped = new Map<string, Workout[]>();

  for (const workout of workouts) {
    if (exerciseFilter && !workout.exercise.toLowerCase().includes(exerciseFilter)) continue;
    if (
      locationFilter &&
      locationFilter !== 'all' &&
      !workout.location.toLowerCase().includes(locationFilter)
    ) {
      continue;
    }
    const key = `${workout.exercise.toLowerCase()}\u0000${
      combineLocations ? '' : workout.location.toLowerCase()
    }`;
    grouped.set(key, [...(grouped.get(key) ?? []), workout]);
  }

  return [...grouped.values()]
    .map((records) => {
      const sorted = [...records].sort(
        (a, b) => Date.parse(b.datetime) - Date.parse(a.datetime),
      );
      const max = [...records].sort((a, b) => {
        const weightDifference = numericValue(b.weight) - numericValue(a.weight);
        return weightDifference || numericValue(b.rep) - numericValue(a.rep);
      })[0];
      return {
        exercise: sorted[0].exercise,
        location: combineLocations ? 'All locations' : sorted[0].location,
        records: sorted,
        latest: sorted[0],
        max,
      };
    })
    .sort(
      (a, b) =>
        a.exercise.localeCompare(b.exercise, undefined, { sensitivity: 'base' }) ||
        a.location.localeCompare(b.location, undefined, { sensitivity: 'base' }),
    );
}

export function formatWorkoutDate(datetime: string): string {
  const date = new Date(datetime);
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatWorkoutTime(datetime: string, includeSeconds = false): string {
  return new Date(datetime).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
    second: includeSeconds ? '2-digit' : undefined,
  });
}

export function todayWorkoutSummary(workouts: Workout[], now = new Date()): string {
  const today = workouts
    .filter((workout) => isSameLocalDay(new Date(workout.datetime), now))
    .sort((a, b) => Date.parse(a.datetime) - Date.parse(b.datetime));
  if (today.length === 0) throw new Error('There are no workouts logged today.');

  const first = Date.parse(today[0].datetime);
  const last = Date.parse(today[today.length - 1].datetime);
  const duration = formatDuration(Math.max(0, Math.floor((last - first) / 1000)));
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}/${pad(now.getDate())}`;
  const lines = today.map(
    ({ exercise, rep, weight }) => `${exercise} ${rep} rep ${weight} pound`,
  );
  return `${date} Duration: ${duration}\n${lines.join('\n')}`;
}

export function formatDuration(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
}

function isSameLocalDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function numericValue(value: string): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function escapeCsv(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

function parseCsvRows(csv: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;

  for (let index = 0; index < csv.length; index += 1) {
    const char = csv[index];
    if (quoted) {
      if (char === '"' && csv[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      row.push(field);
      if (row.some((cell) => cell.trim())) rows.push(row);
      row = [];
      field = '';
      if (char === '\r' && csv[index + 1] === '\n') index += 1;
    } else {
      field += char;
    }
  }

  if (quoted) throw new Error('The CSV contains an unclosed quoted field.');
  row.push(field);
  if (row.some((cell) => cell.trim())) rows.push(row);
  return rows;
}
