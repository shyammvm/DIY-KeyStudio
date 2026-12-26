import type { PracticeMode, SessionSummary } from '../types/music';
import { isSupabaseConfigured, supabase } from './supabaseClient';

export const PROGRESS_STORAGE_KEY = 'diy_key_studio_progress_v1';
export const SYNC_CONFIG_STORAGE_KEY = 'diy_key_studio_sync_v1';
export const DEFAULT_SYNC_URL =
  (import.meta.env.VITE_SYNC_URL as string | undefined) ||
  'https://script.google.com/macros/s/AKfycbx-5XRiqonu4fKbenr-jXS9WvK8BBTUxTIjrSn2gUNV_hlCyUoS_ZF52WuTLUw1ixlINg/exec';

export interface SyncedLessonStats {
  attempts: number;
  completions: number;
  bestAccuracy: number;
  lastAccuracy: number;
  bestBpm: number;
  lastPlayedAt: string;
}

export interface SyncedSessionEntry {
  id: string;
  date: string;
  lessonId: string;
  title: string;
  mode: PracticeMode;
  accuracyPercent: number;
  hitEvents: number;
  totalEvents: number;
  wrongNoteCount: number;
  startBpm: number;
  endBpm: number;
  tendency: SessionSummary['tendency'];
}

export interface PracticeProgress {
  lessons: Record<string, SyncedLessonStats>;
  sessions: SyncedSessionEntry[];
  totalReps: number;
  /** Daily practice goal in minutes (defaults to 30) */
  dailyGoalMinutes?: number;
  /** Map of local YYYY-MM-DD date string -> total active practice seconds */
  dailyPracticeSeconds?: Record<string, number>;
}

export interface SyncConfig {
  url: string;
  userId: string;
  passHash: string;
  lastSyncedAt: string | null;
}

export const DEFAULT_PROGRESS: PracticeProgress = {
  lessons: {},
  sessions: [],
  totalReps: 0,
  dailyGoalMinutes: 30,
  dailyPracticeSeconds: {},
};

export interface LessonGrade {
  letter: 'S' | 'A' | 'B' | 'C' | 'D';
  color: string;
  bg: string;
  border: string;
}

/** Maps a best accuracy percentage (0-100) to a letter grade and badge colors. */
export function getLessonGrade(accuracyPercent: number): LessonGrade {
  if (accuracyPercent >= 95) {
    return {
      letter: 'S',
      color: '#fbbf24',
      bg: 'rgba(251, 191, 36, 0.16)',
      border: 'rgba(251, 191, 36, 0.45)',
    };
  }
  if (accuracyPercent >= 90) {
    return {
      letter: 'A',
      color: '#34d399',
      bg: 'rgba(52, 211, 153, 0.15)',
      border: 'rgba(52, 211, 153, 0.4)',
    };
  }
  if (accuracyPercent >= 80) {
    return {
      letter: 'B',
      color: '#38bdf8',
      bg: 'rgba(56, 189, 248, 0.15)',
      border: 'rgba(56, 189, 248, 0.4)',
    };
  }
  if (accuracyPercent >= 70) {
    return {
      letter: 'C',
      color: '#a78bfa',
      bg: 'rgba(167, 139, 250, 0.15)',
      border: 'rgba(167, 139, 250, 0.4)',
    };
  }
  return {
    letter: 'D',
    color: '#fb923c',
    bg: 'rgba(251, 146, 60, 0.15)',
    border: 'rgba(251, 146, 60, 0.4)',
  };
}

export function loadProgress(): PracticeProgress {
  try {
    const raw = localStorage.getItem(PROGRESS_STORAGE_KEY);
    if (!raw) return DEFAULT_PROGRESS;
    return { ...DEFAULT_PROGRESS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_PROGRESS;
  }
}

export function saveProgress(progress: PracticeProgress): void {
  try {
    localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadSyncConfig(): SyncConfig {
  const defaults: SyncConfig = {
    url: DEFAULT_SYNC_URL,
    userId: '',
    passHash: '',
    lastSyncedAt: null,
  };
  try {
    const raw = localStorage.getItem(SYNC_CONFIG_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    return {
      ...defaults,
      ...parsed,
      url: parsed.url || DEFAULT_SYNC_URL,
    };
  } catch {
    return defaults;
  }
}

export function saveSyncConfig(config: SyncConfig): void {
  try {
    localStorage.setItem(SYNC_CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}

export async function hashPassword(userId: string, password: string): Promise<string> {
  const normalized = `${userId.trim().toLowerCase()}:${password}`;
  const bytes = new TextEncoder().encode(normalized);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function isSyncConfigured(cfg: SyncConfig): boolean {
  if (isSupabaseConfigured) {
    return Boolean(cfg.userId && cfg.passHash);
  }
  return Boolean(cfg.url && cfg.userId && cfg.passHash);
}

export async function pushProgressToSheet(
  cfg: SyncConfig,
  progress: PracticeProgress,
  sessionEntry: SyncedSessionEntry | null = null
): Promise<{ savedAt?: string }> {
  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase.rpc('push_practice_progress', {
      p_user_id: cfg.userId.trim().toLowerCase(),
      p_pass_hash: cfg.passHash,
      p_progress: progress,
    });
    if (error) {
      throw new Error(error.message || 'Supabase sync failed');
    }
    const result = data as { ok?: boolean; error?: string; savedAt?: string } | null;
    if (!result?.ok) {
      throw new Error(result?.error || 'Supabase sync failed');
    }
    return { savedAt: result.savedAt };
  }

  const res = await fetch(cfg.url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      action: 'push',
      userId: cfg.userId,
      passHash: cfg.passHash,
      progress,
      session: sessionEntry,
    }),
  });
  const data = await res.json();
  if (!data.ok) {
    throw new Error(data.error || 'Sync failed');
  }
  return { savedAt: data.savedAt };
}

export async function pullProgressFromSheet(
  cfg: SyncConfig
): Promise<{ progress: PracticeProgress | null; isNew?: boolean }> {
  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase.rpc('pull_practice_progress', {
      p_user_id: cfg.userId.trim().toLowerCase(),
      p_pass_hash: cfg.passHash,
    });
    if (error) {
      throw new Error(error.message || 'Failed to load from Supabase');
    }
    const result = data as {
      ok?: boolean;
      error?: string;
      progress?: Partial<PracticeProgress> | null;
      isNew?: boolean;
    } | null;
    if (!result?.ok) {
      throw new Error(result?.error || 'Failed to load from Supabase');
    }
    return {
      progress: result.progress ? { ...DEFAULT_PROGRESS, ...result.progress } : null,
      isNew: Boolean(result.isNew),
    };
  }

  const res = await fetch(cfg.url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      action: 'pull',
      userId: cfg.userId,
      passHash: cfg.passHash,
    }),
  });
  const data = await res.json();
  if (!data.ok) {
    throw new Error(data.error || 'Failed to load from sheet');
  }
  return {
    progress: data.progress ? { ...DEFAULT_PROGRESS, ...data.progress } : null,
    isNew: Boolean(data.isNew),
  };
}

