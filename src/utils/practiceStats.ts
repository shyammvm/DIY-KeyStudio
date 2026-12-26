import type { PracticeProgress } from '../services/sheetSync';

export const DEFAULT_DAILY_GOAL_MINUTES = 30;

/**
 * Returns local calendar date key in YYYY-MM-DD format.
 */
export function getLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Shifts a Date by `deltaDays` local calendar days.
 */
function addDays(date: Date, deltaDays: number): Date {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  copy.setDate(copy.getDate() + deltaDays);
  return copy;
}

export function getDailyGoalMinutes(progress: PracticeProgress): number {
  const raw = progress.dailyGoalMinutes;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 5) {
    return Math.min(240, Math.round(raw));
  }
  return DEFAULT_DAILY_GOAL_MINUTES;
}

export function getTodayPracticeSeconds(progress: PracticeProgress, now: Date = new Date()): number {
  const key = getLocalDateKey(now);
  return Math.max(0, Math.floor(progress.dailyPracticeSeconds?.[key] ?? 0));
}

export interface DailyStreakSummary {
  goalMinutes: number;
  todaySeconds: number;
  todayMinutes: number;
  todayProgressRatio: number;
  todayGoalMet: boolean;
  currentStreak: number;
  longestStreak: number;
  totalSecondsAllTime: number;
  activeDaysCount: number;
}

/**
 * Computes current & longest daily practice streaks based on `dailyPracticeSeconds`
 * meeting `dailyGoalMinutes * 60`.
 * If today's goal is not yet met, the active streak still includes consecutive
 * completed days ending yesterday so the user's streak isn't lost mid-day.
 */
export function computeDailyStreakSummary(
  progress: PracticeProgress,
  now: Date = new Date()
): DailyStreakSummary {
  const goalMinutes = getDailyGoalMinutes(progress);
  const goalSeconds = goalMinutes * 60;
  const map = progress.dailyPracticeSeconds ?? {};

  const todayKey = getLocalDateKey(now);
  const todaySeconds = Math.max(0, Math.floor(map[todayKey] ?? 0));
  const todayGoalMet = todaySeconds >= goalSeconds;

  // Current streak: start from today if met, otherwise from yesterday
  let currentStreak = 0;
  let cursor = todayGoalMet ? now : addDays(now, -1);
  while (true) {
    const key = getLocalDateKey(cursor);
    if ((map[key] ?? 0) >= goalSeconds) {
      currentStreak += 1;
      cursor = addDays(cursor, -1);
    } else {
      break;
    }
  }

  // Longest streak & totals across all recorded dates
  let totalSecondsAllTime = 0;
  let activeDaysCount = 0;
  const metKeys: string[] = [];

  for (const [k, secs] of Object.entries(map)) {
    const s = Math.max(0, Math.floor(secs || 0));
    if (s > 0) {
      totalSecondsAllTime += s;
      activeDaysCount += 1;
    }
    if (s >= goalSeconds) {
      metKeys.push(k);
    }
  }

  metKeys.sort();
  let longestStreak = 0;
  let run = 0;
  let prevDate: Date | null = null;

  for (const k of metKeys) {
    const [yy, mm, dd] = k.split('-').map(Number);
    const curDate = new Date(yy, (mm || 1) - 1, dd || 1);
    if (prevDate) {
      const diffDays = Math.round((curDate.getTime() - prevDate.getTime()) / 86_400_000);
      run = diffDays === 1 ? run + 1 : 1;
    } else {
      run = 1;
    }
    if (run > longestStreak) longestStreak = run;
    prevDate = curDate;
  }

  return {
    goalMinutes,
    todaySeconds,
    todayMinutes: Math.floor(todaySeconds / 60),
    todayProgressRatio: Math.min(1, todaySeconds / Math.max(1, goalSeconds)),
    todayGoalMet,
    currentStreak,
    longestStreak: Math.max(longestStreak, currentStreak),
    totalSecondsAllTime,
    activeDaysCount,
  };
}

export interface DailyActivityDay {
  dateKey: string;
  shortLabel: string;
  dayLetter: string;
  seconds: number;
  minutes: number;
  goalMet: boolean;
  isToday: boolean;
}

const DAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

export function getRecentDailyActivity(
  progress: PracticeProgress,
  days = 14,
  now: Date = new Date()
): DailyActivityDay[] {
  const goalSeconds = getDailyGoalMinutes(progress) * 60;
  const map = progress.dailyPracticeSeconds ?? {};
  const todayKey = getLocalDateKey(now);
  const out: DailyActivityDay[] = [];

  for (let i = days - 1; i >= 0; i--) {
    const d = addDays(now, -i);
    const key = getLocalDateKey(d);
    const seconds = Math.max(0, Math.floor(map[key] ?? 0));
    out.push({
      dateKey: key,
      shortLabel: `${d.getMonth() + 1}/${d.getDate()}`,
      dayLetter: DAY_LETTERS[d.getDay()],
      seconds,
      minutes: Math.round(seconds / 60),
      goalMet: seconds >= goalSeconds,
      isToday: key === todayKey,
    });
  }

  return out;
}

export function formatDurationCompact(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m`;
  return `${secs}s`;
}

