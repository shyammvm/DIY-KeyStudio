import type { PracticeMode, SessionSummary } from '../types/music';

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
};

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
  return Boolean(cfg.url && cfg.userId && cfg.passHash);
}

export async function pushProgressToSheet(
  cfg: SyncConfig,
  progress: PracticeProgress,
  sessionEntry: SyncedSessionEntry | null = null
): Promise<{ savedAt?: string }> {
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

