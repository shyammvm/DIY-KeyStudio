import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Cloud,
  Compass,
  Flame,
  GraduationCap,
  Headphones,
  Infinity as InfinityIcon,
  Keyboard,
  LogIn,
  LogOut,
  Menu,
  Music,
  Pause,
  Pencil,
  Play,
  Plus,
  Repeat,
  RotateCcw,
  Search,
  Settings,
  Sliders,
  Sparkles,
  Square,
  Star,
  Target,
  Trash2,
  Usb,
  Volume2,
  VolumeX,
  X,
  Eye,
} from 'lucide-react';
import { LESSONS } from './data/lessons';
import { audioEngine } from './services/audioEngine';
import { midiEngine, type MidiStatus } from './services/midiEngine';
import type {
  AudioOutputMode,
  EventPerformance,
  KeyLabelMode,
  KeyboardRangeMode,
  Lesson,
  LessonLevel,
  MidiDeviceInfo,
  MidiMessageEvent,
  NotationViewMode,
  PracticeMode,
  SessionSummary,
  SkillLevel,
} from './types/music';
import {
  KEYBOARD_61_MAX_MIDI,
  KEYBOARD_61_MIN_MIDI,
  QWERTY_TO_MIDI,
  detectChordName,
  getDirectionalHint,
  midiToNoteName,
} from './utils/musicTheory';
import { createInfiniteLesson, generateInfinitePhrase } from './utils/infiniteGenerator';
import { loadFolderSongs } from './data/songsLoader';
import { isSupabaseConfigured, supabase } from './services/supabaseClient';
import { deleteSongFromSupabase, renameSongInSupabase } from './services/supabaseSongs';
import { useWakeLock } from './utils/useWakeLock';
import { FallingNotes } from './components/FallingNotes';
import { HorizontalSplitHandle } from './components/LayoutResizeControls';
import { AddSongModal } from './components/AddSongModal';
import { MidiSetupModal } from './components/MidiSetupModal';
import { PianoKeyboard } from './components/PianoKeyboard';
import { PracticeDashboardModal } from './components/PracticeDashboardModal';
import { SessionSummaryModal } from './components/SessionSummaryModal';
import { SyncModal } from './components/SyncModal';
import { SheetMusic } from './components/SheetMusic';
import { TempoCoachBar } from './components/TempoCoachBar';
import { TheoryLab } from './components/TheoryLab';
import {
  DEFAULT_PROGRESS,
  DEFAULT_SYNC_URL,
  getLessonGrade,
  hashPassword,
  isSyncConfigured,
  loadProgress,
  loadSyncConfig,
  pullProgressFromSheet,
  pushProgressToSheet,
  saveProgress,
  saveSyncConfig,
  type PracticeProgress,
  type SyncConfig,
  type SyncedSessionEntry,
} from './services/sheetSync';
import { assignFingeringToEvents, resolveNoteHands } from './utils/fingering';
import { computeDailyStreakSummary, getLocalDateKey } from './utils/practiceStats';

const MODE_META: Array<{
  id: PracticeMode;
  label: string;
  shortDesc: string;
  icon: React.ReactNode;
}> = [
    {
      id: 'wait',
      label: 'Wait',
      shortDesc: 'Pressing the right key advances the session',
      icon: <Target size={13} />,
    },
    {
      id: 'metronome',
      label: 'Metronome',
      shortDesc: 'Play in time with steady beat & timing feedback',
      icon: <Music size={13} />,
    },
    {
      id: 'adaptive',
      label: 'Adaptive',
      shortDesc: 'Rush/drag coach + auto-adjusts speed to your accuracy',
      icon: <Sparkles size={13} />,
    },
    {
      id: 'demo',
      label: 'Listen',
      shortDesc: 'Hear and watch the music sheet played automatically',
      icon: <Headphones size={13} />,
    },
  ];

const LEVEL_COLORS: Record<LessonLevel, { bg: string; text: string }> = {
  Beginner: { bg: 'rgba(16, 185, 129, 0.16)', text: '#6ee7b7' },
  Intermediate: { bg: 'rgba(56, 189, 248, 0.16)', text: '#7dd3fc' },
  Expert: { bg: 'rgba(167, 139, 250, 0.18)', text: '#ddd6fe' },
  Imported: { bg: 'rgba(20, 184, 166, 0.18)', text: '#5eead4' },
};

const UI_PREFS_KEY = 'diy_key_studio_ui_prefs_v1';

interface UiPrefs {
  sheetHeight: number;
  waterfallHeight: number;
  pianoHeight: number;
  notationView: NotationViewMode;
  rangeMode: KeyboardRangeMode;
  labelMode: KeyLabelMode;
  showFingering: boolean;
  audioOutputMode: AudioOutputMode;
  demoSustainMode: 'auto' | 'on' | 'off';
  pinnedLessonIds: string[];
}

function loadUiPrefs(): UiPrefs {
  const defaults: UiPrefs = {
    sheetHeight: 182,
    waterfallHeight: 176,
    pianoHeight: 126,
    notationView: 'both',
    rangeMode: 'focused',
    labelMode: 'all',
    showFingering: true,
    audioOutputMode: 'midi',
    demoSustainMode: 'auto',
    pinnedLessonIds: [],
  };
  try {
    const raw = localStorage.getItem(UI_PREFS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<UiPrefs>;
    return {
      sheetHeight: typeof parsed.sheetHeight === 'number' ? parsed.sheetHeight : defaults.sheetHeight,
      waterfallHeight: typeof parsed.waterfallHeight === 'number' ? parsed.waterfallHeight : defaults.waterfallHeight,
      pianoHeight: typeof parsed.pianoHeight === 'number' ? parsed.pianoHeight : defaults.pianoHeight,
      notationView: parsed.notationView === 'sheet' || parsed.notationView === 'highway' ? parsed.notationView : 'both',
      rangeMode: parsed.rangeMode === 'full_61' ? 'full_61' : 'focused',
      labelMode: parsed.labelMode === 'c_only' || parsed.labelMode === 'none' ? parsed.labelMode : 'all',
      showFingering: typeof parsed.showFingering === 'boolean' ? parsed.showFingering : true,
      audioOutputMode: parsed.audioOutputMode === 'synth' ? 'synth' : 'midi',
      demoSustainMode: parsed.demoSustainMode === 'on' || parsed.demoSustainMode === 'off' ? parsed.demoSustainMode : 'auto',
      pinnedLessonIds: Array.isArray(parsed.pinnedLessonIds) ? parsed.pinnedLessonIds.filter((x): x is string => typeof x === 'string') : [],
    };
  } catch {
    return defaults;
  }
}

function findNextUncompletedLessonId(lessonsList: Lesson[], prog: PracticeProgress): string {
  const practiceOnly = lessonsList.filter((l) => l.level !== 'Imported' && l.category !== 'Repertoire');
  const pool = practiceOnly.length > 0 ? practiceOnly : lessonsList;
  const next = pool.find((l) => (prog.lessons?.[l.id]?.completions || 0) === 0);
  return (next ?? pool[0] ?? LESSONS[0]).id;
}

export default function App() {
  useWakeLock(true);
  const initialPrefs = useMemo(() => loadUiPrefs(), []);

  // Curriculum & Filtering (Stateless — pure practice)
  const [activeSection, setActiveSection] = useState<'practice' | 'songs' | 'freeplay' | 'theory'>('practice');
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const settingsRef = useRef<HTMLDivElement | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [pinnedLessonIds, setPinnedLessonIds] = useState<string[]>(initialPrefs.pinnedLessonIds);
  const [theoryTargetNotes, setTheoryTargetNotes] = useState<number[]>([]);
  const [customLessons, setCustomLessons] = useState<Lesson[]>([]);
  const [folderLessons, setFolderLessons] = useState<Lesson[]>([]);
  const [addSongOpen, setAddSongOpen] = useState<boolean>(false);
  const hasUserSelectedLessonRef = useRef(false);
  const [selectedLessonId, setSelectedLessonId] = useState<string>(() =>
    findNextUncompletedLessonId(LESSONS, loadProgress())
  );
  const [levelFilter, setLevelFilter] = useState<'All' | LessonLevel>('All');
  const [handFilter, setHandFilter] = useState<'all' | 'right' | 'left' | 'both'>('all');
  const [completionFilter, setCompletionFilter] = useState<'all' | 'done' | 'not_done'>('all');
  const [handPracticeFilter, setHandPracticeFilter] = useState<'both' | 'left' | 'right'>('both');
  const [mode, setMode] = useState<PracticeMode>('wait');
  const [infiniteLevel, setInfiniteLevel] = useState<SkillLevel>('Beginner');
  const [infiniteHand, setInfiniteHand] = useState<'both' | 'left' | 'right'>('both');
  const [infinitePace, setInfinitePace] = useState<'wait' | 'metronome'>('wait');
  const [infiniteLesson, setInfiniteLesson] = useState<Lesson>(() => createInfiniteLesson('Beginner', 'both'));
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(true);
  const [notationView, setNotationView] = useState<NotationViewMode>(initialPrefs.notationView);
  const [authUserEmail, setAuthUserEmail] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);
  const [authEmail, setAuthEmail] = useState<string>('');
  const [authPassword, setAuthPassword] = useState<string>('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState<boolean>(false);

  useEffect(() => {
    if (!supabase) return;
    void supabase.auth.getUser().then(({ data }) => {
      setAuthUserEmail(data.user?.email ?? null);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      setAuthUserEmail(session?.user?.email ?? null);
    });
    return () => {
      sub.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!settingsOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (settingsRef.current && !settingsRef.current.contains(e.target as Node)) {
        setSettingsOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [settingsOpen]);

  useEffect(() => {
    let cancelled = false;
    void loadFolderSongs().then((songs) => {
      if (!cancelled) setFolderLessons(songs);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const allLessons = useMemo(() => {
    const customCloudIds = new Set(
      customLessons.map((l) => l.cloudId).filter((id): id is string => Boolean(id))
    );
    const dedupedFolder = folderLessons.filter(
      (l) => !l.cloudId || !customCloudIds.has(l.cloudId)
    );
    return [...customLessons, ...dedupedFolder, ...LESSONS];
  }, [customLessons, folderLessons]);

  const rawLesson: Lesson = useMemo(
    () =>
      mode === 'infinite'
        ? infiniteLesson
        : allLessons.find((l) => l.id === selectedLessonId) ?? allLessons[0],
    [mode, infiniteLesson, allLessons, selectedLessonId]
  );

  const lesson: Lesson = useMemo(() => {
    if (rawLesson.hand !== 'both' || handPracticeFilter === 'both') {
      return rawLesson;
    }

    const filteredEvents = rawLesson.events
      .map((ev) => {
        if (ev.hand === handPracticeFilter) {
          return ev;
        }
        if (ev.hand !== 'both') {
          return null;
        }
        const paired = ev.notes
          .map((n, idx) => ({ n, f: ev.fingers?.[idx] }))
          .filter(({ n }) => (handPracticeFilter === 'left' ? n < 60 : n >= 60));

        if (paired.length === 0) return null;
        const nextFingers = paired.some((p) => p.f !== undefined)
          ? paired.map((p) => p.f)
          : undefined;

        return {
          ...ev,
          notes: paired.map((p) => p.n),
          fingers: nextFingers,
          hand: handPracticeFilter,
        };
      })
      .filter((e): e is NonNullable<typeof e> => e !== null);

    if (filteredEvents.length === 0) return rawLesson;

    const minN = Math.min(...filteredEvents.flatMap((e) => e.notes));
    const maxN = Math.max(...filteredEvents.flatMap((e) => e.notes));
    return {
      ...rawLesson,
      hand: handPracticeFilter,
      focusRange: [Math.max(36, minN - 3), Math.min(96, Math.max(minN + 12, maxN + 3))],
      events: filteredEvents,
    };
  }, [rawLesson, handPracticeFilter]);

  // MIDI state
  const [midiStatus, setMidiStatus] = useState<MidiStatus>('idle');
  const [midiError, setMidiError] = useState<string | undefined>();
  const [midiDevices, setMidiDevices] = useState<MidiDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [outputDevices, setOutputDevices] = useState<MidiDeviceInfo[]>([]);
  const [selectedOutputId, setSelectedOutputId] = useState<string | null>(null);
  const [midiLog, setMidiLog] = useState<string[]>([]);
  const [midiModalOpen, setMidiModalOpen] = useState<boolean>(false);
  const [sustainDown, setSustainDown] = useState<boolean>(false);

  // Audio & Keyboard UI preferences
  const [audioOutputMode, setAudioOutputMode] = useState<AudioOutputMode>(initialPrefs.audioOutputMode);
  const [demoSustainMode, setDemoSustainMode] = useState<'auto' | 'on' | 'off'>(initialPrefs.demoSustainMode);

  // Resizable & expandable layout heights (Sheet, Falling Notes Waterfall, Piano)
  const [sheetHeight, setSheetHeight] = useState<number>(initialPrefs.sheetHeight);
  const [waterfallHeight, setWaterfallHeight] = useState<number>(initialPrefs.waterfallHeight);
  const [pianoHeight, setPianoHeight] = useState<number>(initialPrefs.pianoHeight);
  const [expandedPanel, setExpandedPanel] = useState<'sheet' | 'waterfall' | 'piano' | null>(null);
  const [metronomeSoundOn, setMetronomeSoundOn] = useState<boolean>(true);
  const [labelMode, setLabelMode] = useState<KeyLabelMode>(initialPrefs.labelMode);
  const [showFingering, setShowFingering] = useState<boolean>(initialPrefs.showFingering);
  const [rangeMode, setRangeMode] = useState<KeyboardRangeMode>(initialPrefs.rangeMode);
  const [loopEnabled, setLoopEnabled] = useState<boolean>(false);
  const [loopRange, setLoopRange] = useState<[number, number] | null>(null);

  useEffect(() => {
    try {
      const next: UiPrefs = {
        sheetHeight,
        waterfallHeight,
        pianoHeight,
        notationView,
        rangeMode,
        labelMode,
        showFingering,
        audioOutputMode,
        demoSustainMode,
        pinnedLessonIds,
      };
      localStorage.setItem(UI_PREFS_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  }, [
    sheetHeight,
    waterfallHeight,
    pianoHeight,
    notationView,
    rangeMode,
    labelMode,
    showFingering,
    audioOutputMode,
    demoSustainMode,
    pinnedLessonIds,
  ]);

  // Active notes / visual flashes
  const [activeNotes, setActiveNotes] = useState<Set<number>>(new Set());
  const [wrongNotes, setWrongNotes] = useState<Set<number>>(new Set());
  const [hitNotes, setHitNotes] = useState<Set<number>>(new Set());
  const [feedbackBanner, setFeedbackBanner] = useState<{
    text: string;
    tone: 'neutral' | 'good' | 'warn' | 'error';
  }>({
    text: 'Press the highlighted blue key on your MIDI keyboard (or click on screen) to begin!',
    tone: 'neutral',
  });

  // Live Practice Session State (in-memory only)
  const [currentStepIndex, setCurrentStepIndex] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  useEffect(() => {
    if (isPlaying) {
      setSidebarOpen(false);
    }
  }, [isPlaying]);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [isAutoPreviewing, setIsAutoPreviewing] = useState<boolean>(false);
  const [currentBeat, setCurrentBeat] = useState<number>(0);
  const [scrollOffsetBeats, setScrollOffsetBeats] = useState<number>(0);
  const [countInBeatsLeft, setCountInBeatsLeft] = useState<number | null>(null);
  const [currentBeatInBar, setCurrentBeatInBar] = useState<number | null>(null);
  const [sessionReps, setSessionReps] = useState<number>(0);
  const [currentStreak, setCurrentStreak] = useState<number>(0);

  // Tempo & Adaptive Tempo Correction
  const [bpm, setBpm] = useState<number>(lesson.defaultBpm);
  const [targetBpm, setTargetBpm] = useState<number>(lesson.defaultBpm);
  const [avgOffsetMs, setAvgOffsetMs] = useState<number>(0);
  const [adaptiveNotice, setAdaptiveNotice] = useState<string | null>(null);

  // Scoring for current run
  const [performances, setPerformances] = useState<Record<string, EventPerformance>>({});
  const [wrongNoteCount, setWrongNoteCount] = useState<number>(0);
  const [summaryModal, setSummaryModal] = useState<SessionSummary | null>(null);

  // Persisted practice progress & Google Sheets sync
  const [progress, setProgress] = useState<PracticeProgress>(loadProgress);
  const [syncConfig, setSyncConfig] = useState<SyncConfig>(loadSyncConfig);
  const [syncModalOpen, setSyncModalOpen] = useState<boolean>(false);
  const [dashboardOpen, setDashboardOpen] = useState<boolean>(false);
  const lastNoteActivityRef = useRef<number>(0);
  const isPausedRef = useRef<boolean>(isPaused);
  isPausedRef.current = isPaused;
  const dailyStreak = useMemo(() => computeDailyStreakSummary(progress), [progress]);
  const [draftUrl, setDraftUrl] = useState<string>(syncConfig.url);
  const [draftUserId, setDraftUserId] = useState<string>(syncConfig.userId || '');
  const [draftPassword, setDraftPassword] = useState<string>('');
  const [syncStatus, setSyncStatus] = useState<'idle' | 'syncing' | 'ok' | 'error'>('idle');
  const [syncMessage, setSyncMessage] = useState<string>('');
  const hasPulledOnMountRef = useRef<boolean>(false);
  const syncConfigRef = useRef<SyncConfig>(syncConfig);
  syncConfigRef.current = syncConfig;

  useEffect(() => {
    saveProgress(progress);
  }, [progress]);

  // Track active daily practice time (flushed every 5s while actively playing or within 20s of note input)
  useEffect(() => {
    let bufferedSeconds = 0;
    const interval = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      const inActiveRun = isPlayingRef.current && modeRef.current !== 'demo' && !isPausedRef.current;
      const recentlyPlayedNote = Date.now() - lastNoteActivityRef.current < 20_000;
      if (inActiveRun || recentlyPlayedNote) {
        bufferedSeconds += 1;
      }
      if (bufferedSeconds >= 5) {
        const delta = bufferedSeconds;
        bufferedSeconds = 0;
        const todayKey = getLocalDateKey();
        setProgress((prev) => ({
          ...prev,
          dailyPracticeSeconds: {
            ...(prev.dailyPracticeSeconds ?? {}),
            [todayKey]: (prev.dailyPracticeSeconds?.[todayKey] ?? 0) + delta,
          },
        }));
      }
    }, 1000);
    return () => {
      window.clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    saveSyncConfig(syncConfig);
  }, [syncConfig]);

  const pushToSheet = useCallback(
    async (
      nextProgress: PracticeProgress,
      sessionEntry: SyncedSessionEntry | null = null,
      cfg: SyncConfig = syncConfigRef.current
    ) => {
      if (!isSyncConfigured(cfg)) return;
      setSyncStatus('syncing');
      setSyncMessage('');
      try {
        await pushProgressToSheet(cfg, nextProgress, sessionEntry);
        const nowIso = new Date().toISOString();
        setSyncConfig((prev) => ({ ...prev, lastSyncedAt: nowIso }));
        setSyncStatus('ok');
        setSyncMessage(isSupabaseConfigured ? 'Saved to Supabase' : 'Saved to Google Sheet');
      } catch (err) {
        setSyncStatus('error');
        setSyncMessage(
          err instanceof Error
            ? err.message
            : isSupabaseConfigured
              ? 'Could not reach Supabase'
              : 'Could not reach Google Sheet'
        );
      }
    },
    []
  );

  const handleUpdateDailyGoal = useCallback(
    (minutes: number) => {
      const clamped = Math.max(5, Math.min(240, Math.round(minutes)));
      setProgress((prev) => {
        const next: PracticeProgress = {
          ...prev,
          dailyGoalMinutes: clamped,
        };
        if (isSyncConfigured(syncConfigRef.current)) {
          void pushToSheet(next, null);
        }
        return next;
      });
    },
    [pushToSheet]
  );

  const pullFromSheet = useCallback(
    async (cfg: SyncConfig = syncConfigRef.current, localProgress: PracticeProgress = progress) => {
      if (!isSyncConfigured(cfg)) return;
      setSyncStatus('syncing');
      setSyncMessage('');
      try {
        const data = await pullProgressFromSheet(cfg);
        if (data.progress) {
          setProgress(data.progress);
          if (!hasUserSelectedLessonRef.current) {
            setSelectedLessonId(findNextUncompletedLessonId(LESSONS, data.progress));
          }
        } else if (data.isNew) {
          await pushToSheet(localProgress, null, cfg);
          setSyncMessage('New profile created & synced');
          return;
        }
        const nowIso = new Date().toISOString();
        setSyncConfig((prev) => ({ ...prev, lastSyncedAt: nowIso }));
        setSyncStatus('ok');
        setSyncMessage(data.progress ? 'Synced with your account' : 'Connected');
      } catch (err) {
        setSyncStatus('error');
        setSyncMessage(
          err instanceof Error
            ? err.message
            : isSupabaseConfigured
              ? 'Could not reach Supabase'
              : 'Could not reach Google Sheet'
        );
      }
    },
    [progress, pushToSheet]
  );

  useEffect(() => {
    if (!hasPulledOnMountRef.current && isSyncConfigured(syncConfig)) {
      hasPulledOnMountRef.current = true;
      void pullFromSheet(syncConfig, progress);
    }
  }, [syncConfig, progress, pullFromSheet]);

  const handleSaveSync = useCallback(async () => {
    const cleanUser = draftUserId.trim();
    const cleanUrl = draftUrl.trim() || DEFAULT_SYNC_URL;
    if (!isSupabaseConfigured && !cleanUrl) {
      setSyncStatus('error');
      setSyncMessage('Enter your Apps Script Web App URL');
      return;
    }
    if (!cleanUser) {
      setSyncStatus('error');
      setSyncMessage('Enter a username');
      return;
    }
    const nextHash = draftPassword
      ? await hashPassword(cleanUser, draftPassword)
      : cleanUser === syncConfig.userId
        ? syncConfig.passHash
        : '';
    if (!nextHash) {
      setSyncStatus('error');
      setSyncMessage('Enter a password');
      return;
    }
    const nextCfg: SyncConfig = {
      ...syncConfig,
      url: cleanUrl,
      userId: cleanUser,
      passHash: nextHash,
    };
    setSyncConfig(nextCfg);
    setDraftPassword('');
    await pullFromSheet(nextCfg, progress);
  }, [draftUrl, draftUserId, draftPassword, syncConfig, progress, pullFromSheet]);

  const handleSignOutSync = useCallback(() => {
    setSyncConfig((prev) => ({ ...prev, userId: '', passHash: '', lastSyncedAt: null }));
    setDraftUserId('');
    setDraftPassword('');
    setSyncStatus('idle');
    setSyncMessage('Signed out');
  }, []);

  const handleExportProgressJson = useCallback(() => {
    const blob = new Blob([JSON.stringify(progress, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `diy-key-studio-progress-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, [progress]);

  const handleImportProgressJson = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result));
          const merged: PracticeProgress = { ...DEFAULT_PROGRESS, ...parsed };
          setProgress(merged);
          setSyncStatus('ok');
          setSyncMessage('Imported local JSON backup');
          if (isSyncConfigured(syncConfigRef.current)) {
            void pushToSheet(merged);
          }
        } catch {
          setSyncStatus('error');
          setSyncMessage('Invalid JSON backup file');
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    },
    [pushToSheet]
  );

  const handleResetProgress = useCallback(() => {
    setProgress(DEFAULT_PROGRESS);
    setSyncStatus('ok');
    setSyncMessage('Local progress reset');
    if (isSyncConfigured(syncConfigRef.current)) {
      void pushToSheet(DEFAULT_PROGRESS);
    }
  }, [pushToSheet]);

  // Mutable refs for animation loop & high-precision MIDI callbacks
  const activeNotesRef = useRef<Set<number>>(new Set());
  const lastNoteOnTimeRef = useRef<Map<number, number>>(new Map());
  const chordBufferRef = useRef<Map<number, number>>(new Map());
  const modeRef = useRef(mode);
  const infiniteLevelRef = useRef(infiniteLevel);
  const infiniteHandRef = useRef(infiniteHand);
  const infinitePaceRef = useRef(infinitePace);
  const activeSectionRef = useRef(activeSection);
  const lessonRef = useRef(lesson);
  const stepIndexRef = useRef(currentStepIndex);
  const isPlayingRef = useRef(isPlaying);
  const isAutoPreviewingRef = useRef(isAutoPreviewing);
  const currentBeatRef = useRef(currentBeat);
  const bpmRef = useRef(bpm);
  const targetBpmRef = useRef(targetBpm);
  const performancesRef = useRef(performances);
  const wrongCountRef = useRef(wrongNoteCount);
  const startBpmRef = useRef(bpm);
  const loopEnabledRef = useRef(loopEnabled);
  const loopRangeRef = useRef(loopRange);
  const audioOutputModeRef = useRef(audioOutputMode);
  const demoSustainModeRef = useRef(demoSustainMode);
  const demoSustainActiveRef = useRef(false);
  const recentOffsetsRef = useRef<number[]>([]);
  const perfectStreakRef = useRef(0);
  const missStreakRef = useRef(0);
  const demoPlayedIdsRef = useRef<Set<string>>(new Set());
  const demoNoteEndBeatRef = useRef<Map<number, number>>(new Map());
  const freeplayMetroTimerRef = useRef<number | null>(null);
  const freeplayBeatRef = useRef<number>(0);

  modeRef.current = mode;
  infiniteLevelRef.current = infiniteLevel;
  infiniteHandRef.current = infiniteHand;
  infinitePaceRef.current = infinitePace;
  activeSectionRef.current = activeSection;
  lessonRef.current = lesson;
  stepIndexRef.current = currentStepIndex;
  isPlayingRef.current = isPlaying;
  isAutoPreviewingRef.current = isAutoPreviewing;
  currentBeatRef.current = currentBeat;
  bpmRef.current = bpm;
  targetBpmRef.current = targetBpm;
  performancesRef.current = performances;
  wrongCountRef.current = wrongNoteCount;
  loopEnabledRef.current = loopEnabled;
  loopRangeRef.current = loopRange;
  audioOutputModeRef.current = audioOutputMode;
  demoSustainModeRef.current = demoSustainMode;

  const playOutgoingDemoNote = useCallback((midi: number, velocity = 92) => {
    if (audioOutputModeRef.current === 'midi' && midiEngine.hasConnectedOutput()) {
      midiEngine.sendNoteOn(midi, velocity);
      return;
    }
    audioEngine.playNote(midi, velocity, true);
  }, []);

  const stopOutgoingDemoNote = useCallback((midi: number) => {
    if (audioOutputModeRef.current === 'midi' && midiEngine.hasConnectedOutput()) {
      midiEngine.sendNoteOff(midi);
    }
    audioEngine.stopNote(midi);
  }, []);

  const stopAllOutgoingNotes = useCallback(() => {
    demoSustainActiveRef.current = false;
    midiEngine.sendAllNotesOff();
    audioEngine.stopAllNotes();
  }, []);

  const playOutgoingSustain = useCallback((down: boolean) => {
    if (demoSustainActiveRef.current === down) return;
    demoSustainActiveRef.current = down;
    if (audioOutputModeRef.current === 'midi' && midiEngine.hasConnectedOutput()) {
      midiEngine.sendSustain(down);
      return;
    }
    audioEngine.setSustain(down);
  }, []);

  // Initialize MIDI listeners & auto-connect if supported
  useEffect(() => {
    const unsubStatus = midiEngine.onStatusChange((status, err) => {
      setMidiStatus(status);
      setMidiError(err);
    });
    const unsubDevices = midiEngine.onDevicesChange((devices, selectedId) => {
      setMidiDevices(devices);
      setSelectedDeviceId(selectedId);
    });
    const unsubOutputs = midiEngine.onOutputsChange((outputs, selectedOutId) => {
      setOutputDevices(outputs);
      setSelectedOutputId(selectedOutId);
    });
    if (midiEngine.isSupported()) {
      void midiEngine.connect();
    }
    return () => {
      unsubStatus();
      unsubDevices();
      unsubOutputs();
    };
  }, []);

  // Sync audio toggles: when MIDI Output mode is active and connected, keep browser synth muted so user doesn't hear double audio
  useEffect(() => {
    const hasOut = Boolean(selectedOutputId && outputDevices.some((d) => d.id === selectedOutputId && d.state === 'connected'));
    const shouldMuteWebSynth = audioOutputMode === 'midi' && hasOut;
    audioEngine.setSynthEnabled(!shouldMuteWebSynth);
  }, [audioOutputMode, selectedOutputId, outputDevices]);

  useEffect(() => {
    audioEngine.setMetronomeEnabled(metronomeSoundOn);
  }, [metronomeSoundOn]);

  // Reset run state whenever lesson or mode changes
  const resetSession = useCallback((newLesson?: Lesson, newMode?: PracticeMode, keepReps = false) => {
    const targetLesson = newLesson ?? lessonRef.current;
    const targetMode = newMode ?? modeRef.current;

    setIsPlaying(false);
    isPlayingRef.current = false;
    setIsPaused(false);
    setIsAutoPreviewing(false);
    isAutoPreviewingRef.current = false;
    setCurrentStepIndex(0);
    stepIndexRef.current = 0;
    setCurrentBeat(0);
    currentBeatRef.current = 0;
    setScrollOffsetBeats(0);
    setCountInBeatsLeft(null);
    setCurrentBeatInBar(null);
    setPerformances({});
    performancesRef.current = {};
    setWrongNoteCount(0);
    wrongCountRef.current = 0;
    setAvgOffsetMs(0);
    setAdaptiveNotice(null);
    setSummaryModal(null);
    if (newLesson) {
      setLoopRange(null);
      loopRangeRef.current = null;
    }
    if (!keepReps) {
      setSessionReps(0);
      setCurrentStreak(0);
      setBpm(targetLesson.defaultBpm);
      setTargetBpm(targetLesson.defaultBpm);
      bpmRef.current = targetLesson.defaultBpm;
      targetBpmRef.current = targetLesson.defaultBpm;
      startBpmRef.current = targetLesson.defaultBpm;
    }
    recentOffsetsRef.current = [];
    perfectStreakRef.current = 0;
    missStreakRef.current = 0;
    chordBufferRef.current.clear();
    demoPlayedIdsRef.current.clear();
    demoNoteEndBeatRef.current.clear();
    stopAllOutgoingNotes();

    if (targetMode === 'wait') {
      setFeedbackBanner({
        text: 'Wait Mode: Press the highlighted blue key(s) to advance step by step.',
        tone: 'neutral',
      });
    } else if (targetMode === 'metronome') {
      setFeedbackBanner({
        text: 'Metronome Flow: Press any piano key to start the 1-bar count-in and play in time.',
        tone: 'neutral',
      });
    } else if (targetMode === 'adaptive') {
      setFeedbackBanner({
        text: 'Smart Tempo Correction: Press any piano key to start; tempo adjusts for rush, drag, and missed notes.',
        tone: 'neutral',
      });
    } else if (targetMode === 'demo') {
      setFeedbackBanner({
        text: 'Listen & Watch: Press Start Demo to hear and see the music sheet played.',
        tone: 'neutral',
      });
    } else if (targetMode === 'infinite') {
      setFeedbackBanner({
        text: `Infinite Practice (${targetLesson.level}): ${infinitePaceRef.current === 'wait'
          ? 'Play each highlighted note to keep scrolling endlessly!'
          : 'Click Start Flow for continuous metronome sight-reading!'
          }`,
        tone: 'neutral',
      });
    } else {
      setFeedbackBanner({
        text: 'Free Play & Chord Explorer: Play any keys to see live Grand Staff notation & chords!',
        tone: 'neutral',
      });
    }
  }, [stopAllOutgoingNotes]);

  const handleSelectLesson = (id: string, listOverride?: Lesson[]) => {
    hasUserSelectedLessonRef.current = true;
    const source = listOverride ?? allLessons;
    const next = source.find((l) => l.id === id) ?? source[0];
    setSelectedLessonId(id);
    setHandPracticeFilter('both');
    if (mode === 'freeplay' || mode === 'infinite') {
      setMode('wait');
      resetSession(next, 'wait');
    } else {
      resetSession(next, mode);
    }
  };

  const handleSupabaseSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setAuthBusy(true);
    setAuthError(null);
    const { error } = await supabase.auth.signInWithPassword({
      email: authEmail.trim(),
      password: authPassword,
    });
    setAuthBusy(false);
    if (error) {
      setAuthError(error.message);
      return;
    }
    setAuthPassword('');
    setAuthModalOpen(false);
  };

  const handleSupabaseSignOut = async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
  };

  const canManageSong = useCallback(
    (item: Lesson) => {
      if (!item.cloudId) return true;
      const currentUser = syncConfig.userId.trim().toLowerCase();
      return Boolean(currentUser && syncConfig.passHash && item.ownerId && item.ownerId.toLowerCase() === currentUser);
    },
    [syncConfig.userId, syncConfig.passHash]
  );

  const handleRenameImportedLesson = async (item: Lesson) => {
    if (!canManageSong(item)) return;
    const rawNext = window.prompt('Rename song:', item.title);
    if (rawNext === null) return;
    const nextTitle = rawNext.trim();
    if (!nextTitle || nextTitle === item.title) return;

    if (item.cloudId && isSupabaseConfigured) {
      const res = await renameSongInSupabase(item.cloudId, nextTitle, {
        userId: syncConfig.userId,
        passHash: syncConfig.passHash,
      });
      if (res.error) {
        window.alert(`Could not rename song: ${res.error}`);
        return;
      }
    }

    const applyTitle = (list: Lesson[]) =>
      list.map((l) =>
        l.id === item.id || (item.cloudId && l.cloudId === item.cloudId)
          ? { ...l, title: nextTitle }
          : l
      );
    setCustomLessons(applyTitle);
    setFolderLessons(applyTitle);
  };

  const handleDeleteImportedLesson = async (item: Lesson) => {
    if (!canManageSong(item)) return;
    if (item.cloudId && isSupabaseConfigured) {
      const res = await deleteSongFromSupabase(item.cloudId, item.storagePath, {
        userId: syncConfig.userId,
        passHash: syncConfig.passHash,
      });
      if (res.error) {
        window.alert(`Could not delete song: ${res.error}`);
        return;
      }
    }
    const remainingCustom = customLessons.filter((l) => l.id !== item.id);
    const remainingFolder = folderLessons.filter(
      (l) => l.id !== item.id && (!item.cloudId || l.cloudId !== item.cloudId)
    );
    setCustomLessons(remainingCustom);
    setFolderLessons(remainingFolder);

    if (selectedLessonId === item.id) {
      const nextFallback = [...remainingCustom, ...remainingFolder, ...LESSONS][0];
      if (nextFallback) {
        handleSelectLesson(nextFallback.id, [...remainingCustom, ...remainingFolder, ...LESSONS]);
      }
    }
  };

  const handleAddCustomLesson = (newLesson: Lesson) => {
    const nextList = [newLesson, ...customLessons, ...folderLessons, ...LESSONS];
    setCustomLessons((prev) => [newLesson, ...prev]);
    setActiveSection('songs');
    setLevelFilter('All');
    setHandFilter('all');
    handleSelectLesson(newLesson.id, nextList);
  };

  const handleLaunchTheoryLesson = (newLesson: Lesson) => {
    const nextList = [newLesson, ...customLessons, ...folderLessons, ...LESSONS];
    setCustomLessons((prev) => [newLesson, ...prev]);
    setActiveSection('practice');
    setLevelFilter('All');
    setHandFilter('all');
    setHandPracticeFilter('both');
    setSelectedLessonId(newLesson.id);
    setMode('wait');
    resetSession(newLesson, 'wait');
    void nextList;
  };

  const handleSelectMode = (nextMode: PracticeMode) => {
    setMode(nextMode);
    if (nextMode === 'infinite') {
      const fresh = createInfiniteLesson(infiniteLevelRef.current, infiniteHandRef.current);
      setInfiniteLesson(fresh);
      lessonRef.current = fresh;
      resetSession(fresh, 'infinite');
      return;
    }
    const targetStatic =
      mode === 'infinite'
        ? allLessons.find((l) => l.id === selectedLessonId) ?? allLessons[0]
        : lesson;
    resetSession(targetStatic, nextMode);
  };

  const handleConfigureInfinite = (
    nextLevel: SkillLevel,
    nextHand: 'both' | 'left' | 'right',
    nextPace?: 'wait' | 'metronome'
  ) => {
    setInfiniteLevel(nextLevel);
    infiniteLevelRef.current = nextLevel;
    setInfiniteHand(nextHand);
    infiniteHandRef.current = nextHand;
    if (nextPace) {
      setInfinitePace(nextPace);
      infinitePaceRef.current = nextPace;
    }
    const fresh = createInfiniteLesson(nextLevel, nextHand);
    setInfiniteLesson(fresh);
    lessonRef.current = fresh;
    setMode('infinite');
    modeRef.current = 'infinite';
    resetSession(fresh, 'infinite');
  };

  const ensureInfiniteAhead = useCallback((focusIdx: number, focusBeatNow?: number): Lesson => {
    const curLesson = lessonRef.current;
    if (modeRef.current !== 'infinite') return curLesson;

    const lastEv = curLesson.events[curLesson.events.length - 1];
    const remainingSteps = curLesson.events.length - focusIdx;
    const remainingBeats = lastEv ? lastEv.startBeat - (focusBeatNow ?? curLesson.events[focusIdx]?.startBeat ?? 0) : 0;

    if (remainingSteps >= 14 && remainingBeats >= 20) {
      return curLesson;
    }

    const nextStartBeat = lastEv
      ? Math.ceil((lastEv.startBeat + lastEv.durationBeats) / 4) * 4
      : 0;
    const extraEvents = generateInfinitePhrase(
      infiniteLevelRef.current,
      infiniteHandRef.current,
      nextStartBeat,
      4
    );

    let nextEvents = [...curLesson.events, ...extraEvents];
    let pruneCount = 0;

    if (nextEvents.length > 100 && focusIdx > 44) {
      pruneCount = focusIdx - 40;
      const pruned = nextEvents.slice(0, pruneCount);
      nextEvents = nextEvents.slice(pruneCount);

      const nextPerfs = { ...performancesRef.current };
      pruned.forEach((ev) => {
        delete nextPerfs[ev.id];
        demoPlayedIdsRef.current.delete(ev.id);
      });
      performancesRef.current = nextPerfs;
      setPerformances(nextPerfs);

      const shiftedIdx = Math.max(0, stepIndexRef.current - pruneCount);
      stepIndexRef.current = shiftedIdx;
      setCurrentStepIndex(shiftedIdx);
    }

    const updatedLesson: Lesson = {
      ...curLesson,
      events: nextEvents,
    };
    lessonRef.current = updatedLesson;
    setInfiniteLesson(updatedLesson);
    return updatedLesson;
  }, []);

  const startTimedSession = useCallback(() => {
    const curLesson = lessonRef.current;
    const curMode = modeRef.current;

    setPerformances({});
    performancesRef.current = {};
    setWrongNoteCount(0);
    wrongCountRef.current = 0;
    setCurrentStepIndex(0);
    stepIndexRef.current = 0;
    setAvgOffsetMs(0);
    setAdaptiveNotice(null);
    setSummaryModal(null);
    recentOffsetsRef.current = [];
    perfectStreakRef.current = 0;
    missStreakRef.current = 0;
    startBpmRef.current = bpmRef.current;
    demoPlayedIdsRef.current.clear();
    demoNoteEndBeatRef.current.clear();

    const beatsPerBar = curLesson.timeSignature[0];
    const startBeat = curMode === 'demo' ? -1 : -beatsPerBar;

    setScrollOffsetBeats(0);
    setIsPaused(false);
    setIsAutoPreviewing(false);
    isAutoPreviewingRef.current = false;
    setCurrentBeat(startBeat);
    currentBeatRef.current = startBeat;
    setIsPlaying(true);
    isPlayingRef.current = true;
  }, []);

  const pauseTimedSession = useCallback(() => {
    setIsPlaying(false);
    isPlayingRef.current = false;
    setIsPaused(true);
    setCountInBeatsLeft(null);
    setCurrentBeatInBar(null);
    demoNoteEndBeatRef.current.clear();
    stopAllOutgoingNotes();
    setFeedbackBanner({
      text: 'Paused — scroll the Sheet Music or Note Highway, click any note to jump, or click Resume / Practice Spot.',
      tone: 'neutral',
    });
  }, [stopAllOutgoingNotes]);

  const resumeTimedSession = useCallback(() => {
    const curLesson = lessonRef.current;
    const beat = Math.max(0, currentBeatRef.current);

    // Mark events strictly before `beat` as already played so Demo resumes cleanly from current position
    demoPlayedIdsRef.current.clear();
    demoNoteEndBeatRef.current.clear();
    for (const ev of curLesson.events) {
      if (ev.startBeat < beat - 0.05) {
        demoPlayedIdsRef.current.add(ev.id);
      }
    }

    setScrollOffsetBeats(0);
    setIsPaused(false);
    setIsPlaying(true);
    isPlayingRef.current = true;
  }, []);

  const handleJumpToStep = useCallback(
    (stepIdx: number) => {
      const curLesson = lessonRef.current;
      const clampedIdx = Math.max(0, Math.min(curLesson.events.length - 1, stepIdx));
      const targetEv = curLesson.events[clampedIdx];
      if (!targetEv) return;

      stopAllOutgoingNotes();
      demoNoteEndBeatRef.current.clear();
      chordBufferRef.current.clear();

      setCurrentStepIndex(clampedIdx);
      stepIndexRef.current = clampedIdx;
      setCurrentBeat(targetEv.startBeat);
      currentBeatRef.current = targetEv.startBeat;
      setScrollOffsetBeats(0);

      // Keep earlier performances and clear steps from jumped position onward
      const nextPerfs: Record<string, EventPerformance> = {};
      const nextPlayed = new Set<string>();
      for (let i = 0; i < curLesson.events.length; i++) {
        const ev = curLesson.events[i];
        if (i < clampedIdx) {
          if (performancesRef.current[ev.id]) {
            nextPerfs[ev.id] = performancesRef.current[ev.id];
          }
          nextPlayed.add(ev.id);
        }
      }
      performancesRef.current = nextPerfs;
      setPerformances(nextPerfs);
      demoPlayedIdsRef.current = nextPlayed;

      const barNum = Math.floor(targetEv.startBeat / curLesson.timeSignature[0]) + 1;
      setFeedbackBanner({
        text: `Jumped to Step ${clampedIdx + 1} (Bar ${barNum}) — ${modeRef.current === 'wait' ||
          (modeRef.current === 'infinite' && infinitePaceRef.current === 'wait')
          ? 'press the highlighted blue key(s)!'
          : 'click Resume or Practice Spot (Wait).'
          }`,
        tone: 'neutral',
      });
    },
    [stopAllOutgoingNotes]
  );

  const toggleAutoPreview = useCallback(() => {
    const curLesson = lessonRef.current;
    if (isPlayingRef.current && isAutoPreviewingRef.current) {
      setIsPlaying(false);
      isPlayingRef.current = false;
      setIsAutoPreviewing(false);
      isAutoPreviewingRef.current = false;
      setIsPaused(true);
      setCountInBeatsLeft(null);
      setCurrentBeatInBar(null);
      demoNoteEndBeatRef.current.clear();
      stopAllOutgoingNotes();
      setActiveNotes(new Set());
      const barNum = Math.floor((curLesson.events[stepIndexRef.current]?.startBeat ?? 0) / curLesson.timeSignature[0]) + 1;
      setFeedbackBanner({
        text: `Paused at Step ${stepIndexRef.current + 1} (Bar ${barNum}) — press the highlighted blue key(s) or click Play to continue!`,
        tone: 'neutral',
      });
      return;
    }

    const startIdx = Math.max(0, Math.min(curLesson.events.length - 1, stepIndexRef.current));
    const startBeat = curLesson.events[startIdx]?.startBeat ?? 0;

    demoPlayedIdsRef.current.clear();
    demoNoteEndBeatRef.current.clear();
    for (let i = 0; i < startIdx; i++) {
      demoPlayedIdsRef.current.add(curLesson.events[i].id);
    }

    setScrollOffsetBeats(0);
    setIsPaused(false);
    setCurrentBeat(startBeat);
    currentBeatRef.current = startBeat;
    setIsAutoPreviewing(true);
    isAutoPreviewingRef.current = true;
    setIsPlaying(true);
    isPlayingRef.current = true;
    setFeedbackBanner({
      text: 'Auto-playing from current position — click Pause anytime to practice this spot!',
      tone: 'neutral',
    });
  }, [stopAllOutgoingNotes]);

  const handlePracticeHereInWait = useCallback(() => {
    const curLesson = lessonRef.current;
    let targetIdx = stepIndexRef.current;
    const beat = Math.max(0, currentBeatRef.current);
    const foundIdx = curLesson.events.findIndex((e) => e.startBeat + e.durationBeats > beat - 0.1);
    if (foundIdx >= 0) targetIdx = foundIdx;

    setIsPlaying(false);
    isPlayingRef.current = false;
    setIsAutoPreviewing(false);
    isAutoPreviewingRef.current = false;
    setIsPaused(false);
    setCountInBeatsLeft(null);
    setCurrentBeatInBar(null);
    stopAllOutgoingNotes();
    if (modeRef.current === 'infinite') {
      setInfinitePace('wait');
      infinitePaceRef.current = 'wait';
    } else {
      setMode('wait');
      modeRef.current = 'wait';
    }
    handleJumpToStep(targetIdx);
  }, [handleJumpToStep, stopAllOutgoingNotes]);

  const finalizeSession = useCallback(
    (finalPerfs: Record<string, EventPerformance>, finalWrongCount: number) => {
      const curLesson = lessonRef.current;
      const curMode = modeRef.current;

      demoNoteEndBeatRef.current.clear();
      stopAllOutgoingNotes();

      if (curMode === 'demo' || curMode === 'freeplay' || isAutoPreviewingRef.current) {
        const isLoopDemo = loopEnabledRef.current && (curMode === 'demo' || isAutoPreviewingRef.current);
        if (isLoopDemo) {
          demoPlayedIdsRef.current.clear();
          const beatsPerBar = curLesson.timeSignature[0];
          const activeLoop = loopRangeRef.current;
          const loopStartBeat = activeLoop ? (activeLoop[0] - 1) * beatsPerBar : 0;
          const startIdx = activeLoop
            ? Math.max(0, curLesson.events.findIndex((e) => e.startBeat >= loopStartBeat))
            : 0;
          setCurrentStepIndex(startIdx);
          stepIndexRef.current = startIdx;
          setCountInBeatsLeft(beatsPerBar);
          setCurrentBeat(loopStartBeat - beatsPerBar);
          currentBeatRef.current = loopStartBeat - beatsPerBar;
          setFeedbackBanner({
            text: activeLoop
              ? `Looping Bars ${activeLoop[0]}–${activeLoop[1]}...`
              : `Rep complete! Starting again after a ${beatsPerBar}-beat count-in...`,
            tone: 'good',
          });
          return;
        }
        setIsPlaying(false);
        isPlayingRef.current = false;
        setIsAutoPreviewing(false);
        isAutoPreviewingRef.current = false;
        setCurrentBeatInBar(null);
        if (curMode === 'wait') {
          setCurrentStepIndex(0);
          stepIndexRef.current = 0;
          setCurrentBeat(0);
          currentBeatRef.current = 0;
          setFeedbackBanner({
            text: 'Auto-play finished! Press the highlighted blue key(s) to play from Step 1.',
            tone: 'good',
          });
        } else {
          setFeedbackBanner({
            text: 'Demo finished! Switch to Wait Mode or Metronome Flow to practice it yourself.',
            tone: 'good',
          });
        }
        return;
      }

      setSessionReps((r) => r + 1);

      // Continuous loop mode for uninterrupted practice drills
      if (loopEnabledRef.current) {
        setProgress((prev) => ({
          ...prev,
          totalReps: (prev.totalReps || 0) + 1,
        }));
        const beatsPerBar = curLesson.timeSignature[0];
        const activeLoop = loopRangeRef.current;
        const loopStartBeat = activeLoop ? (activeLoop[0] - 1) * beatsPerBar : 0;
        const startIdx = activeLoop
          ? Math.max(0, curLesson.events.findIndex((e) => e.startBeat >= loopStartBeat))
          : 0;
        if (curMode === 'wait') {
          setCurrentStepIndex(startIdx);
          stepIndexRef.current = startIdx;
          setPerformances({});
          performancesRef.current = {};
          setWrongNoteCount(0);
          wrongCountRef.current = 0;
          chordBufferRef.current.clear();
          setFeedbackBanner({
            text: activeLoop
              ? `Looping Bars ${activeLoop[0]}–${activeLoop[1]} — keep going!`
              : 'Rep complete! Looping right back to Step 1 — keep going!',
            tone: 'good',
          });
        } else {
          // Metronome or Adaptive loop restart with a full count-in bar
          setPerformances({});
          performancesRef.current = {};
          setWrongNoteCount(0);
          wrongCountRef.current = 0;
          setCurrentStepIndex(startIdx);
          stepIndexRef.current = startIdx;
          setCountInBeatsLeft(beatsPerBar);
          setCurrentBeat(loopStartBeat - beatsPerBar);
          currentBeatRef.current = loopStartBeat - beatsPerBar;
          setFeedbackBanner({
            text: activeLoop
              ? `Looping Bars ${activeLoop[0]}–${activeLoop[1]} after count-in...`
              : `Rep complete! Starting again after a ${beatsPerBar}-beat count-in...`,
            tone: 'good',
          });
        }
        return;
      }

      setIsPlaying(false);
      isPlayingRef.current = false;
      setCurrentBeatInBar(null);

      const values = Object.values(finalPerfs);
      const total = curLesson.events.length;
      const perfectCount = values.filter((v) => v.verdict === 'perfect').length;
      const earlyCount = values.filter((v) => v.verdict === 'early').length;
      const lateCount = values.filter((v) => v.verdict === 'late').length;
      const missedCount = total - (perfectCount + earlyCount + lateCount);
      const hitEvents = perfectCount + earlyCount + lateCount;

      const rawScore = total > 0 ? (hitEvents / total) * 100 : 100;
      const wrongPenalty = Math.min(25, finalWrongCount * 2.5);
      const accuracyPercent = Math.max(0, Math.round(rawScore - wrongPenalty));

      const timedOffsets = values.filter((v) => v.verdict !== 'missed').map((v) => v.offsetMs);
      const meanOffset =
        timedOffsets.length > 0
          ? timedOffsets.reduce((a, b) => a + b, 0) / timedOffsets.length
          : 0;

      const tendency: SessionSummary['tendency'] =
        meanOffset < -40 ? 'rushing' : meanOffset > 40 ? 'dragging' : 'steady';

      const summaryPayload: SessionSummary = {
        lessonId: curLesson.id,
        lessonTitle: curLesson.title,
        mode: curMode,
        totalEvents: total,
        hitEvents,
        perfectCount,
        earlyCount,
        lateCount,
        missedCount,
        wrongNoteCount: finalWrongCount,
        accuracyPercent,
        avgOffsetMs: meanOffset,
        startBpm: startBpmRef.current,
        endBpm: bpmRef.current,
        tendency,
      };
      setSummaryModal(summaryPayload);

      const nowIso = new Date().toISOString();
      const sessionEntry: SyncedSessionEntry = {
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        date: nowIso,
        lessonId: curLesson.id,
        title: curLesson.title,
        mode: curMode,
        accuracyPercent,
        hitEvents,
        totalEvents: total,
        wrongNoteCount: finalWrongCount,
        startBpm: startBpmRef.current,
        endBpm: bpmRef.current,
        tendency,
      };

      setProgress((prev) => {
        const prevLesson = prev.lessons?.[curLesson.id];
        const nextProgress: PracticeProgress = {
          totalReps: (prev.totalReps || 0) + 1,
          lessons: {
            ...(prev.lessons || {}),
            [curLesson.id]: {
              attempts: (prevLesson?.attempts || 0) + 1,
              completions: (prevLesson?.completions || 0) + 1,
              bestAccuracy: Math.max(prevLesson?.bestAccuracy || 0, accuracyPercent),
              lastAccuracy: accuracyPercent,
              bestBpm: Math.max(prevLesson?.bestBpm || 0, bpmRef.current),
              lastPlayedAt: nowIso,
            },
          },
          sessions: [sessionEntry, ...(prev.sessions || [])].slice(0, 50),
        };
        if (isSyncConfigured(syncConfigRef.current)) {
          void pushToSheet(nextProgress, sessionEntry);
        }
        return nextProgress;
      });
    },
    [pushToSheet]
  );

  // Flash helper for visual key feedback
  const flashKey = useCallback((setter: React.Dispatch<React.SetStateAction<Set<number>>>, midi: number, ms = 240) => {
    setter((prev) => {
      const next = new Set(prev);
      next.add(midi);
      return next;
    });
    window.setTimeout(() => {
      setter((prev) => {
        const next = new Set(prev);
        next.delete(midi);
        return next;
      });
    }, ms);
  }, []);

  // Adaptive BPM adjustment helper
  const updateAdaptiveTempo = useCallback((offsetMs: number, wasClean: boolean) => {
    const curLesson = lessonRef.current;

    if (wasClean) {
      recentOffsetsRef.current = [...recentOffsetsRef.current.slice(-5), offsetMs];
      const mean =
        recentOffsetsRef.current.reduce((a, b) => a + b, 0) / recentOffsetsRef.current.length;
      setAvgOffsetMs(mean);
    }

    if (modeRef.current !== 'adaptive') return;

    if (wasClean && Math.abs(offsetMs) <= 95) {
      perfectStreakRef.current += 1;
      missStreakRef.current = 0;

      if (perfectStreakRef.current >= 4 && bpmRef.current < targetBpmRef.current) {
        const nextBpm = Math.min(targetBpmRef.current, bpmRef.current + 5);
        setBpm(nextBpm);
        bpmRef.current = nextBpm;
        perfectStreakRef.current = 0;
        setAdaptiveNotice(`Locked in! Stepped up to ${nextBpm} BPM`);
      }
    } else {
      perfectStreakRef.current = 0;
      missStreakRef.current += 1;

      if (missStreakRef.current >= 2 && bpmRef.current > curLesson.minBpm) {
        const nextBpm = Math.max(curLesson.minBpm, bpmRef.current - 5);
        setBpm(nextBpm);
        bpmRef.current = nextBpm;
        missStreakRef.current = 0;
        setAdaptiveNotice(`Slowed to ${nextBpm} BPM to steady timing`);
      }
    }
  }, [stopAllOutgoingNotes]);

  // Core note input handler (shared by Web MIDI, mouse/touch, and QWERTY)
  const handleNoteOn = useCallback(
    (midi: number, velocity = 95, sourceLabel = 'Key') => {
      const now = performance.now();
      const lastAt = lastNoteOnTimeRef.current.get(midi) ?? -Infinity;
      if (activeNotesRef.current.has(midi) || now - lastAt < 50) {
        return;
      }
      lastNoteOnTimeRef.current.set(midi, now);
      lastNoteActivityRef.current = Date.now();

      const nextActive = new Set(activeNotesRef.current);
      nextActive.add(midi);
      activeNotesRef.current = nextActive;
      setActiveNotes(nextActive);

      if (sourceLabel === 'Mouse' || sourceLabel === 'QWERTY') {
        playOutgoingDemoNote(midi, velocity);
      } else {
        audioEngine.playNote(midi, velocity, false);
      }

      const curLesson = lessonRef.current;
      const useFlats = Boolean(curLesson.useFlats);
      const noteName = midiToNoteName(midi, useFlats);
      setMidiLog((prev) => [`[${sourceLabel}] Note On  ${noteName} (MIDI ${midi}) vel=${velocity}`, ...prev].slice(0, 6));

      if (activeSectionRef.current === 'theory') {
        return;
      }

      const curMode = modeRef.current;

      // Any physical, on-screen, or QWERTY key starts timed practice modes.
      // Keep paused sessions paused; Resume remains a separate explicit action.
      if (
        (curMode === 'metronome' || curMode === 'adaptive') &&
        !isPlayingRef.current &&
        !isPaused
      ) {
        startTimedSession();
      }

      if (curMode === 'freeplay') {
        const chord = detectChordName(Array.from(nextActive), useFlats);
        if (chord) {
          setFeedbackBanner({ text: `Chord detected: ${chord}`, tone: 'good' });
        } else {
          setFeedbackBanner({
            text: `Playing: ${Array.from(nextActive).map((n) => midiToNoteName(n, useFlats)).join(' + ')}`,
            tone: 'neutral',
          });
        }
        return;
      }

      if (curMode === 'demo') return;

      const effectiveWaitMode =
        curMode === 'wait' || (curMode === 'infinite' && infinitePaceRef.current === 'wait');
      const effectiveTimedMode =
        curMode === 'metronome' ||
        curMode === 'adaptive' ||
        (curMode === 'infinite' && infinitePaceRef.current === 'metronome');

      // WAIT MODE (or Infinite Wait Mode): pressing the right key(s) advances step by step
      if (effectiveWaitMode) {
        if (isPlayingRef.current && isAutoPreviewingRef.current) {
          setIsPlaying(false);
          isPlayingRef.current = false;
          setIsAutoPreviewing(false);
          isAutoPreviewingRef.current = false;
          setIsPaused(true);
          setCountInBeatsLeft(null);
          setCurrentBeatInBar(null);
          demoNoteEndBeatRef.current.clear();
          stopAllOutgoingNotes();
        }
        const idx = stepIndexRef.current;
        const targetEv = curLesson.events[idx];
        if (!targetEv) return;

        chordBufferRef.current.set(midi, now);
        chordBufferRef.current.forEach((ts, note) => {
          if (now - ts > 320 && !nextActive.has(note)) {
            chordBufferRef.current.delete(note);
          }
        });

        const isExpectedNote = targetEv.notes.includes(midi);
        if (!isExpectedNote) {
          flashKey(setWrongNotes, midi, 320);
          audioEngine.playSoftWrongCue();
          const nextWrong = wrongCountRef.current + 1;
          wrongCountRef.current = nextWrong;
          setWrongNoteCount(nextWrong);
          setCurrentStreak(0);
          setFeedbackBanner({
            text: getDirectionalHint(midi, targetEv.notes, useFlats),
            tone: 'error',
          });
          return;
        }

        const allSatisfied = targetEv.notes.every(
          (req) => nextActive.has(req) || chordBufferRef.current.has(req)
        );

        if (allSatisfied) {
          targetEv.notes.forEach((n) => flashKey(setHitNotes, n, 260));
          chordBufferRef.current.clear();
          setCurrentStreak((s) => s + 1);

          const updatedPerfs: Record<string, EventPerformance> = {
            ...performancesRef.current,
            [targetEv.id]: {
              eventId: targetEv.id,
              verdict: 'perfect',
              offsetMs: 0,
              playedNotes: [...targetEv.notes],
            },
          };
          performancesRef.current = updatedPerfs;
          setPerformances(updatedPerfs);

          const nextIdx = idx + 1;
          stepIndexRef.current = nextIdx;
          setCurrentStepIndex(nextIdx);

          if (curMode === 'infinite') {
            if (nextIdx % 8 === 0) {
              setSessionReps((r) => r + 1);
            }
            const nextLessonState = ensureInfiniteAhead(nextIdx);
            const resolvedIdx = stepIndexRef.current;
            const upcoming = nextLessonState.events[resolvedIdx];
            if (upcoming) {
              const upLabel = upcoming.notes.map((n) => midiToNoteName(n, useFlats)).join(' + ');
              setFeedbackBanner({
                text: `Nice ${noteName}! Next: ${upLabel}`,
                tone: 'good',
              });
            }
          } else if (
            nextIdx >= curLesson.events.length ||
            (loopEnabledRef.current &&
              loopRangeRef.current &&
              curLesson.events[nextIdx].startBeat >=
              loopRangeRef.current[1] * curLesson.timeSignature[0])
          ) {
            finalizeSession(updatedPerfs, wrongCountRef.current);
          } else {
            const upcoming = curLesson.events[nextIdx];
            const upLabel = upcoming.notes.map((n) => midiToNoteName(n, useFlats)).join(' + ');
            setFeedbackBanner({
              text: `Nice ${noteName}! Next: ${upLabel}`,
              tone: 'good',
            });
          }
        } else {
          const remaining = targetEv.notes
            .filter((req) => !nextActive.has(req) && !chordBufferRef.current.has(req))
            .map((n) => midiToNoteName(n, useFlats))
            .join(' + ');
          setFeedbackBanner({
            text: `Good! Hold ${noteName} and add ${remaining}`,
            tone: 'neutral',
          });
        }
        return;
      }

      // METRONOME, ADAPTIVE, & INFINITE FLOW MODES
      if (effectiveTimedMode && isPlayingRef.current) {
        const beat = currentBeatRef.current;
        if (beat < -0.5) return;

        const msPerBeat = 60000 / bpmRef.current;
        let bestEv = null as (typeof curLesson.events)[number] | null;
        let bestBeatDist = Infinity;

        for (const ev of curLesson.events) {
          if (performancesRef.current[ev.id]) continue;
          const dist = Math.abs(beat - ev.startBeat);
          if (dist <= 0.65 && dist < bestBeatDist) {
            bestBeatDist = dist;
            bestEv = ev;
          }
        }

        if (!bestEv) {
          flashKey(setWrongNotes, midi, 220);
          const nextWrong = wrongCountRef.current + 1;
          wrongCountRef.current = nextWrong;
          setWrongNoteCount(nextWrong);
          setCurrentStreak(0);
          return;
        }

        if (!bestEv.notes.includes(midi)) {
          flashKey(setWrongNotes, midi, 240);
          const nextWrong = wrongCountRef.current + 1;
          wrongCountRef.current = nextWrong;
          setWrongNoteCount(nextWrong);
          setCurrentStreak(0);
          setFeedbackBanner({
            text: getDirectionalHint(midi, bestEv.notes, useFlats),
            tone: 'error',
          });
          updateAdaptiveTempo(0, false);
          return;
        }

        chordBufferRef.current.set(midi, now);
        const allSatisfied = bestEv.notes.every(
          (req) => nextActive.has(req) || chordBufferRef.current.has(req)
        );

        if (allSatisfied) {
          chordBufferRef.current.clear();
          const offsetMs = (beat - bestEv.startBeat) * msPerBeat;
          const absMs = Math.abs(offsetMs);
          const verdict = absMs <= 90 ? 'perfect' : offsetMs < 0 ? 'early' : 'late';

          bestEv.notes.forEach((n) => flashKey(setHitNotes, n, 240));
          setCurrentStreak((s) => (verdict === 'perfect' ? s + 1 : 0));

          const updatedPerfs: Record<string, EventPerformance> = {
            ...performancesRef.current,
            [bestEv.id]: {
              eventId: bestEv.id,
              verdict,
              offsetMs,
              playedNotes: [...bestEv.notes],
            },
          };
          performancesRef.current = updatedPerfs;
          setPerformances(updatedPerfs);

          updateAdaptiveTempo(offsetMs, true);

          if (verdict === 'perfect') {
            setFeedbackBanner({
              text: `Perfect! ${noteName} right on the beat (${Math.round(offsetMs)}ms)`,
              tone: 'good',
            });
          } else if (verdict === 'early') {
            setFeedbackBanner({
              text: `Slightly early (${Math.round(offsetMs)}ms) — wait a touch for the click`,
              tone: 'warn',
            });
          } else {
            setFeedbackBanner({
              text: `Slightly late (+${Math.round(offsetMs)}ms) — anticipate the next beat`,
              tone: 'warn',
            });
          }
        }
      }
    },
    [ensureInfiniteAhead, finalizeSession, flashKey, isPaused, playOutgoingDemoNote, startTimedSession, stopAllOutgoingNotes, updateAdaptiveTempo]
  );

  const handleNoteOff = useCallback((midi: number, isExternalMidi = false) => {
    const nextActive = new Set(activeNotesRef.current);
    nextActive.delete(midi);
    activeNotesRef.current = nextActive;
    setActiveNotes(nextActive);
    if (!isExternalMidi) {
      stopOutgoingDemoNote(midi);
    } else {
      audioEngine.stopNote(midi);
    }
  }, [stopOutgoingDemoNote]);

  // Subscribe to Web MIDI events
  useEffect(() => {
    const unsub = midiEngine.onMessage((msg: MidiMessageEvent) => {
      if (msg.type === 'noteon' && msg.note !== undefined) {
        handleNoteOn(msg.note, msg.velocity, `MIDI ch${msg.channel}`);
      } else if (msg.type === 'noteoff' && msg.note !== undefined) {
        handleNoteOff(msg.note, true);
      } else if (msg.type === 'cc' && msg.ccNumber === 64) {
        const down = (msg.ccValue ?? 0) >= 64;
        setSustainDown(down);
        audioEngine.setSustain(down);
        setMidiLog((prev) => [`[MIDI ch${msg.channel}] Sustain Pedal ${down ? 'DOWN' : 'UP'}`, ...prev].slice(0, 6));
      }
    });
    return unsub;
  }, [handleNoteOn, handleNoteOff]);

  // QWERTY keyboard fallback
  useEffect(() => {
    const heldKeys = new Set<string>();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA')) {
        return;
      }

      if (activeSectionRef.current !== 'theory') {
        if (e.code === 'Space') {
          e.preventDefault();
          const curMode = modeRef.current;
          if (curMode === 'wait' || (curMode === 'infinite' && infinitePaceRef.current === 'wait')) {
            toggleAutoPreview();
          } else if (isPlayingRef.current) {
            if (curMode === 'freeplay') {
              setIsPlaying(false);
              isPlayingRef.current = false;
              setCurrentBeatInBar(null);
            } else {
              pauseTimedSession();
            }
          } else if (isPaused && curMode !== 'freeplay') {
            resumeTimedSession();
          } else {
            startTimedSession();
          }
          return;
        }
        if (e.key === 'ArrowLeft' && modeRef.current !== 'freeplay') {
          e.preventDefault();
          handleJumpToStep(Math.max(0, stepIndexRef.current - 1));
          return;
        }
        if (e.key === 'ArrowRight' && modeRef.current !== 'freeplay') {
          e.preventDefault();
          handleJumpToStep(Math.min(lessonRef.current.events.length - 1, stepIndexRef.current + 1));
          return;
        }
        if (e.key === '[') {
          e.preventDefault();
          const next = Math.max(lessonRef.current.minBpm, bpmRef.current - 5);
          setBpm(next);
          setTargetBpm(next);
          bpmRef.current = next;
          targetBpmRef.current = next;
          return;
        }
        if (e.key === ']') {
          e.preventDefault();
          const next = Math.min(lessonRef.current.maxBpm, bpmRef.current + 5);
          setBpm(next);
          setTargetBpm(next);
          bpmRef.current = next;
          targetBpmRef.current = next;
          return;
        }
        if (e.key.toLowerCase() === 'r' && modeRef.current !== 'freeplay') {
          e.preventDefault();
          if (modeRef.current === 'infinite') {
            handleConfigureInfinite(infiniteLevelRef.current, infiniteHandRef.current, infinitePaceRef.current);
          } else {
            resetSession(undefined, undefined, true);
          }
          return;
        }
      }

      const key = e.key.toLowerCase();
      const midi = QWERTY_TO_MIDI[key];
      if (midi !== undefined && !heldKeys.has(key)) {
        heldKeys.add(key);
        handleNoteOn(midi, 88, 'QWERTY');
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      const midi = QWERTY_TO_MIDI[key];
      if (midi !== undefined) {
        heldKeys.delete(key);
        handleNoteOff(midi);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [handleNoteOn, handleNoteOff, toggleAutoPreview, pauseTimedSession, resumeTimedSession, startTimedSession, handleJumpToStep, resetSession, isPaused]);

  const stopTimedSession = useCallback(() => {
    setIsPlaying(false);
    isPlayingRef.current = false;
    setIsPaused(false);
    setIsAutoPreviewing(false);
    isAutoPreviewingRef.current = false;
    setCountInBeatsLeft(null);
    setCurrentBeatInBar(null);
    demoNoteEndBeatRef.current.clear();
    stopAllOutgoingNotes();
  }, [stopAllOutgoingNotes]);

  // Main animation loop for timed modes & Wait-mode auto-play preview
  useEffect(() => {
    if (!isPlaying) return;
    const initialLesson = lessonRef.current;
    const curMode = modeRef.current;
    const isWaitAuto =
      (curMode === 'wait' || (curMode === 'infinite' && infinitePaceRef.current === 'wait')) &&
      isAutoPreviewingRef.current;
    const isInfiniteTimed = curMode === 'infinite' && infinitePaceRef.current === 'metronome';
    if (
      curMode !== 'metronome' &&
      curMode !== 'adaptive' &&
      curMode !== 'demo' &&
      !isWaitAuto &&
      !isInfiniteTimed
    ) {
      return;
    }

    const beatsPerBar = initialLesson.timeSignature[0];

    let rafId = 0;
    let lastFrameTime = performance.now();
    let lastTriggeredBeatInt = Math.floor(currentBeatRef.current) - 1;
    let lastRepBar = Math.floor(Math.max(0, currentBeatRef.current) / beatsPerBar);

    const tick = (now: number) => {
      if (!isPlayingRef.current) return;
      const dtSec = Math.min(0.1, (now - lastFrameTime) / 1000);
      lastFrameTime = now;

      const prevBeat = currentBeatRef.current;
      const nextBeat = prevBeat + dtSec * (bpmRef.current / 60);
      currentBeatRef.current = nextBeat;
      setCurrentBeat(nextBeat);

      let curLesson = lessonRef.current;
      if (curMode === 'infinite') {
        curLesson = ensureInfiniteAhead(stepIndexRef.current, nextBeat);
        const curBar = Math.floor(Math.max(0, nextBeat) / beatsPerBar);
        if (curBar > lastRepBar && curBar > 0 && curBar % 4 === 0) {
          lastRepBar = curBar;
          setSessionReps((r) => r + 1);
        }
      }
      const lastEv = curLesson.events[curLesson.events.length - 1];
      const activeLoop =
        curMode !== 'infinite' && loopEnabledRef.current ? loopRangeRef.current : null;
      const endBeat = activeLoop
        ? activeLoop[1] * beatsPerBar
        : lastEv
          ? lastEv.startBeat + lastEv.durationBeats + 0.5
          : 16;

      if (nextBeat < 0) {
        setCountInBeatsLeft(Math.ceil(-nextBeat));
      } else {
        setCountInBeatsLeft(null);
      }

      const beatInt = Math.floor(nextBeat);
      if (beatInt > lastTriggeredBeatInt) {
        lastTriggeredBeatInt = beatInt;
        const beatInBar = ((beatInt % beatsPerBar) + beatsPerBar) % beatsPerBar;
        setCurrentBeatInBar(beatInBar);
        audioEngine.playMetronomeClick(beatInBar === 0);

        // In "Sustain: ON" mode, gently re-pedal on measure boundaries so chords don't blur
        if (
          (curMode === 'demo' || isWaitAuto) &&
          demoSustainModeRef.current === 'on' &&
          beatInBar === 0 &&
          beatInt >= 0
        ) {
          playOutgoingSustain(false);
          playOutgoingSustain(true);
        }
      }

      if (curMode === 'demo' || isWaitAuto) {
        let activeChanged = false;

        // 1. Stop only notes whose individual duration has finished (keeps longer bass/pedal notes ringing!)
        demoNoteEndBeatRef.current.forEach((endB, midi) => {
          if (nextBeat >= endB) {
            stopOutgoingDemoNote(midi);
            demoNoteEndBeatRef.current.delete(midi);
            activeChanged = true;
          }
        });

        // 2. Trigger newly reached events without killing still-sustaining earlier notes
        for (let i = 0; i < curLesson.events.length; i++) {
          const ev = curLesson.events[i];
          if (ev.startBeat > nextBeat) break;
          if (demoPlayedIdsRef.current.has(ev.id)) continue;

          demoPlayedIdsRef.current.add(ev.id);
          setCurrentStepIndex(i);
          stepIndexRef.current = i;

          if (demoSustainModeRef.current === 'on') {
            playOutgoingSustain(true);
          } else if (demoSustainModeRef.current === 'auto') {
            playOutgoingSustain(Boolean(ev.sustain));
          } else {
            playOutgoingSustain(false);
          }

          ev.notes.forEach((n) => {
            if (demoNoteEndBeatRef.current.has(n)) {
              stopOutgoingDemoNote(n);
            }
            playOutgoingDemoNote(n, 92);
            demoNoteEndBeatRef.current.set(n, ev.startBeat + ev.durationBeats - 0.04);
          });
          activeChanged = true;
        }

        if (activeChanged) {
          setActiveNotes(new Set(demoNoteEndBeatRef.current.keys()));
        }
      }

      if (curMode === 'metronome' || curMode === 'adaptive' || isInfiniteTimed) {
        let changed = false;
        const nextPerfs = { ...performancesRef.current };

        for (let i = 0; i < curLesson.events.length; i++) {
          const ev = curLesson.events[i];
          if (nextBeat >= ev.startBeat - 0.15 && nextBeat <= ev.startBeat + ev.durationBeats) {
            if (stepIndexRef.current !== i) {
              stepIndexRef.current = i;
              setCurrentStepIndex(i);
            }
          }
          if (!nextPerfs[ev.id] && nextBeat > ev.startBeat + 0.65) {
            nextPerfs[ev.id] = {
              eventId: ev.id,
              verdict: 'missed',
              offsetMs: 0,
              playedNotes: [],
            };
            changed = true;
            setCurrentStreak(0);
            updateAdaptiveTempo(0, false);
          }
        }

        if (changed) {
          performancesRef.current = nextPerfs;
          setPerformances(nextPerfs);
        }
      }

      if (curMode !== 'infinite' && nextBeat >= endBeat) {
        if (curMode === 'demo' || isWaitAuto) setActiveNotes(new Set());
        finalizeSession(performancesRef.current, wrongCountRef.current);
        if (loopEnabledRef.current && (curMode === 'metronome' || curMode === 'adaptive')) {
          lastTriggeredBeatInt = Math.floor(currentBeatRef.current) - 1;
        } else {
          return;
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, ensureInfiniteAhead, finalizeSession, playOutgoingDemoNote, playOutgoingSustain, stopOutgoingDemoNote, updateAdaptiveTempo]);

  // Standalone Metronome for Free Play mode
  useEffect(() => {
    if (mode !== 'freeplay' || !isPlaying) {
      if (freeplayMetroTimerRef.current) {
        clearInterval(freeplayMetroTimerRef.current);
        freeplayMetroTimerRef.current = null;
      }
      return;
    }

    freeplayBeatRef.current = 0;
    const intervalMs = 60000 / bpm;
    const pulse = () => {
      const b = freeplayBeatRef.current % 4;
      setCurrentBeatInBar(b);
      audioEngine.playMetronomeClick(b === 0);
      freeplayBeatRef.current += 1;
    };
    pulse();
    freeplayMetroTimerRef.current = window.setInterval(pulse, intervalMs);
    return () => {
      if (freeplayMetroTimerRef.current) {
        clearInterval(freeplayMetroTimerRef.current);
        freeplayMetroTimerRef.current = null;
      }
    };
  }, [mode, isPlaying, bpm]);

  const currentEvent = mode === 'freeplay' ? undefined : lesson.events[currentStepIndex];
  const targetNotes =
    activeSection === 'theory'
      ? theoryTargetNotes
      : currentEvent
        ? currentEvent.notes
        : [];
  const targetFingers = useMemo(() => {
    if (activeSection === 'theory') {
      if (theoryTargetNotes.length === 0) return undefined;
      return assignFingeringToEvents([
        { id: 'theory-target', notes: theoryTargetNotes, startBeat: 0, durationBeats: 1, hand: 'right' },
      ])[0]?.fingers;
    }
    return currentEvent?.fingers;
  }, [activeSection, theoryTargetNotes, currentEvent]);
  const targetHands = useMemo(() => {
    if (targetNotes.length === 0) return undefined;
    if (activeSection === 'theory') {
      return resolveNoteHands(targetNotes, 'right');
    }
    return currentEvent ? resolveNoteHands(currentEvent.notes, currentEvent.hand) : undefined;
  }, [activeSection, targetNotes, currentEvent]);

  const [keyboardMin, keyboardMax] =
    rangeMode === 'full_61' || mode === 'freeplay'
      ? [KEYBOARD_61_MIN_MIDI, KEYBOARD_61_MAX_MIDI]
      : activeSection === 'theory'
        ? [48, 84]
        : lesson.focusRange;

  const practiceLessons = useMemo(
    () => allLessons.filter((l) => l.level !== 'Imported' && l.category !== 'Repertoire'),
    [allLessons]
  );

  const songLessons = useMemo(
    () => allLessons.filter((l) => l.level === 'Imported' || l.category === 'Repertoire'),
    [allLessons]
  );

  const sectionLessons = activeSection === 'songs' ? songLessons : practiceLessons;

  const pinnedSet = useMemo(() => new Set(pinnedLessonIds), [pinnedLessonIds]);

  const togglePinLesson = useCallback((id: string) => {
    setPinnedLessonIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [id, ...prev]
    );
  }, []);

  const filteredLessons = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sectionLessons.filter((l) => {
      if (levelFilter !== 'All' && l.level !== levelFilter) return false;
      if (handFilter !== 'all' && l.hand !== handFilter) return false;
      const isDone = (progress.lessons?.[l.id]?.completions || 0) > 0;
      if (completionFilter === 'done' && !isDone) return false;
      if (completionFilter === 'not_done' && isDone) return false;
      if (q && !l.title.toLowerCase().includes(q) && !l.module.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [sectionLessons, levelFilter, handFilter, completionFilter, progress.lessons, searchQuery]);

  const groupedLessons = useMemo(() => {
    const pinnedList: Lesson[] = [];
    const groups = new Map<string, Lesson[]>();
    filteredLessons.forEach((l) => {
      if (pinnedSet.has(l.id)) {
        pinnedList.push(l);
      } else {
        const list = groups.get(l.module) ?? [];
        list.push(l);
        groups.set(l.module, list);
      }
    });
    const entries = Array.from(groups.entries());
    return pinnedList.length > 0 ? [['Pinned', pinnedList] as [string, Lesson[]], ...entries] : entries;
  }, [filteredLessons, pinnedSet]);

  const currentLessonIndex = allLessons.findIndex((l) => l.id === lesson.id);
  const hasNextLesson = currentLessonIndex >= 0 && currentLessonIndex < allLessons.length - 1;
  const connectedDevice = midiDevices.find((d) => d.id === selectedDeviceId);
  const connectedOutput = outputDevices.find((d) => d.id === selectedOutputId && d.state === 'connected');

  const liveChord = useMemo(() => {
    if (activeNotes.size < 2) return null;
    return detectChordName(Array.from(activeNotes), Boolean(lesson.useFlats));
  }, [activeNotes, lesson.useFlats]);

  const handleSwitchSection = (nextSection: 'practice' | 'songs' | 'freeplay' | 'theory') => {
    stopAllOutgoingNotes();
    if (nextSection === 'theory') {
      stopTimedSession();
      setActiveSection('theory');
      return;
    }

    if (nextSection === 'freeplay') {
      stopTimedSession();
      setActiveSection('freeplay');
      setMode('freeplay');
      resetSession(lesson, 'freeplay');
      return;
    }

    setActiveSection(nextSection);
    setLevelFilter('All');
    setHandFilter('all');

    if (nextSection === 'songs') {
      const nextMode: PracticeMode =
        mode === 'infinite' || mode === 'freeplay' ? 'wait' : mode;
      if (nextMode !== mode) setMode(nextMode);
      const inSongs = songLessons.some((l) => l.id === selectedLessonId);
      if (!inSongs && songLessons[0]) {
        setSelectedLessonId(songLessons[0].id);
        resetSession(songLessons[0], nextMode);
      } else if (mode === 'infinite' || mode === 'freeplay') {
        const target = songLessons.find((l) => l.id === selectedLessonId) ?? songLessons[0];
        if (target) resetSession(target, nextMode);
      }
      return;
    }

    // Switching to 'practice'
    const nextPracticeMode: PracticeMode = mode === 'freeplay' ? 'wait' : mode;
    if (nextPracticeMode !== mode) setMode(nextPracticeMode);
    if (nextPracticeMode !== 'infinite') {
      const inPractice = practiceLessons.some((l) => l.id === selectedLessonId);
      const target = inPractice
        ? practiceLessons.find((l) => l.id === selectedLessonId) ?? practiceLessons[0]
        : practiceLessons[0];
      if (target && (!inPractice || mode === 'freeplay')) {
        setSelectedLessonId(target.id);
        resetSession(target, nextPracticeMode);
      }
    }
  };

  const showSidebar = activeSection === 'practice' || activeSection === 'songs';

  const showFallingNotes =
    (activeSection === 'practice' || activeSection === 'songs') &&
    mode !== 'freeplay' &&
    (notationView === 'both' || notationView === 'highway');

  const showMusicSheet =
    activeSection !== 'theory' &&
    (activeSection === 'freeplay' || notationView === 'both' || notationView === 'sheet');

  const effectiveSheetHeight =
    expandedPanel === 'sheet' ? Math.max(sheetHeight, 300) : sheetHeight;

  const effectiveWaterfallHeight =
    expandedPanel === 'waterfall'
      ? Math.max(waterfallHeight, 340)
      : notationView === 'highway'
        ? Math.max(waterfallHeight, 310)
        : waterfallHeight;

  const effectivePianoHeight =
    expandedPanel === 'piano' ? Math.max(pianoHeight, 205) : pianoHeight;

  const hasCustomLayoutSizes =
    expandedPanel !== null || sheetHeight !== 182 || waterfallHeight !== 176 || pianoHeight !== 126;

  const clampHeight = (val: number, min: number, max: number) => Math.max(min, Math.min(max, Math.round(val)));

  const handleSetSheetHeight = (next: number) => {
    if (expandedPanel === 'sheet') setExpandedPanel(null);
    setSheetHeight(clampHeight(next, 125, 360));
  };

  const handleSetWaterfallHeight = (next: number) => {
    if (expandedPanel === 'waterfall') setExpandedPanel(null);
    setWaterfallHeight(clampHeight(next, 110, 440));
  };

  const handleSetPianoHeight = (next: number) => {
    if (expandedPanel === 'piano') setExpandedPanel(null);
    setPianoHeight(clampHeight(next, 88, 240));
  };

  const toggleExpandPanel = (panel: 'sheet' | 'waterfall' | 'piano') => {
    setExpandedPanel((prev) => (prev === panel ? null : panel));
  };

  const resetLayoutSizes = () => {
    setExpandedPanel(null);
    setSheetHeight(182);
    setWaterfallHeight(176);
    setPianoHeight(126);
  };

  const feedbackColors = {
    neutral: { bg: 'rgba(56, 189, 248, 0.08)', border: 'rgba(56, 189, 248, 0.22)', text: '#bae6fd' },
    good: { bg: 'rgba(16, 185, 129, 0.12)', border: 'rgba(16, 185, 129, 0.35)', text: '#6ee7b7' },
    warn: { bg: 'rgba(245, 158, 11, 0.12)', border: 'rgba(245, 158, 11, 0.35)', text: '#fcd34d' },
    error: { bg: 'rgba(244, 63, 94, 0.12)', border: 'rgba(244, 63, 94, 0.35)', text: '#fda4af' },
  }[feedbackBanner.tone];

  return (
    <div style={{ height: '100vh', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
      {/* Minimal Top Bar */}
      <header
        style={{
          height: '44px',
          flexShrink: 0,
          padding: '0 12px',
          borderBottom: '1px solid var(--border-subtle)',
          background: 'rgba(15, 18, 24, 0.92)',
          backdropFilter: 'blur(8px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          position: 'sticky',
          top: 0,
          zIndex: 40,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          {showSidebar && (
            <button
              onClick={() => setSidebarOpen((v) => !v)}
              title="Toggle Sidebar"
              style={{
                width: '28px',
                height: '28px',
                borderRadius: '7px',
                border: '1px solid var(--border-strong)',
                background: 'var(--bg-panel)',
                color: 'var(--text-primary)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <Menu size={15} />
            </button>
          )}

          <div
            style={{ display: 'flex', alignItems: 'center', gap: '7px' }}
            title="DIY Key Studio"
          >
            <div
              style={{
                width: '24px',
                height: '24px',
                borderRadius: '7px',
                background: 'linear-gradient(135deg, #0284c7, #34d399)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#fff',
              }}
            >
              <GraduationCap size={14} />
            </div>
            <span style={{ fontSize: '13.5px', fontWeight: 800, letterSpacing: '-0.01em', whiteSpace: 'nowrap' }}>
              Key Studio
            </span>
          </div>

          {/* Section Switcher: Practice | Songs | Theory */}
          <div
            style={{
              display: 'flex',
              background: 'var(--bg-app)',
              border: '1px solid var(--border-strong)',
              borderRadius: '8px',
              padding: '2px',
              gap: '2px',
              marginLeft: '4px',
            }}
          >
            <button
              onClick={() => handleSwitchSection('practice')}
              style={{
                padding: '4px 10px',
                borderRadius: '6px',
                border: 'none',
                background: activeSection === 'practice' ? 'var(--bg-elevated)' : 'transparent',
                color: activeSection === 'practice' ? '#38bdf8' : 'var(--text-secondary)',
                fontSize: '11.5px',
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                cursor: 'pointer',
              }}
            >
              <Target size={13} />
              <span>Practice</span>
            </button>
            <button
              onClick={() => handleSwitchSection('songs')}
              style={{
                padding: '4px 10px',
                borderRadius: '6px',
                border: 'none',
                background: activeSection === 'songs' ? 'var(--bg-elevated)' : 'transparent',
                color: activeSection === 'songs' ? '#34d399' : 'var(--text-secondary)',
                fontSize: '11.5px',
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                cursor: 'pointer',
              }}
            >
              <Music size={13} />
              <span>Songs</span>
            </button>
            <button
              onClick={() => handleSwitchSection('freeplay')}
              style={{
                padding: '4px 10px',
                borderRadius: '6px',
                border: 'none',
                background: activeSection === 'freeplay' ? 'var(--bg-elevated)' : 'transparent',
                color: activeSection === 'freeplay' ? '#a78bfa' : 'var(--text-secondary)',
                fontSize: '11.5px',
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                cursor: 'pointer',
              }}
            >
              <Keyboard size={13} />
              <span>Free Play</span>
            </button>
            <button
              onClick={() => handleSwitchSection('theory')}
              style={{
                padding: '4px 10px',
                borderRadius: '6px',
                border: 'none',
                background: activeSection === 'theory' ? 'var(--bg-elevated)' : 'transparent',
                color: activeSection === 'theory' ? '#fcd34d' : 'var(--text-secondary)',
                fontSize: '11.5px',
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                cursor: 'pointer',
              }}
            >
              <Compass size={13} />
              <span>Theory</span>
            </button>
          </div>
        </div>

        {/* Minimal Right Controls */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <button
            onClick={() => setDashboardOpen(true)}
            title={`Open Practice Dashboard · Daily Goal: ${dailyStreak.todayMinutes}/${dailyStreak.goalMinutes}m · Daily Streak: ${dailyStreak.currentStreak}d · Note Streak: ${currentStreak} · Reps: ${sessionReps}`}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '7px',
              padding: '4px 9px',
              borderRadius: '7px',
              background: dailyStreak.todayGoalMet
                ? 'rgba(16, 185, 129, 0.14)'
                : 'var(--bg-panel)',
              border: `1px solid ${dailyStreak.todayGoalMet ? 'rgba(16, 185, 129, 0.45)' : 'var(--border-subtle)'}`,
              fontSize: '11.5px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: '3px', color: '#fbbf24' }}>
              <Flame size={12} />
              {dailyStreak.currentStreak}d
            </span>
            <span style={{ color: 'var(--text-muted)', opacity: 0.4 }}>·</span>
            <span
              style={{
                color: dailyStreak.todayGoalMet ? '#34d399' : '#7dd3fc',
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
              }}
            >
              <span>
                {dailyStreak.todayMinutes}/{dailyStreak.goalMinutes}m
              </span>
              <span
                style={{
                  width: '28px',
                  height: '4px',
                  borderRadius: '999px',
                  background: 'rgba(148, 163, 184, 0.22)',
                  overflow: 'hidden',
                  display: 'inline-block',
                }}
              >
                <span
                  style={{
                    display: 'block',
                    height: '100%',
                    width: `${Math.round(dailyStreak.todayProgressRatio * 100)}%`,
                    background: dailyStreak.todayGoalMet ? '#10b981' : '#38bdf8',
                    transition: 'width 0.3s ease',
                  }}
                />
              </span>
            </span>
          </button>

          {/* Settings Popover */}
          <div ref={settingsRef} style={{ position: 'relative' }}>
            <button
              onClick={() => setSettingsOpen((v) => !v)}
              title="Keyboard, Audio & Sync Settings"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                padding: '4px 9px',
                borderRadius: '7px',
                border: `1px solid ${settingsOpen ? 'rgba(56, 189, 248, 0.55)' : 'var(--border-strong)'}`,
                background: settingsOpen ? 'rgba(56, 189, 248, 0.14)' : 'var(--bg-panel)',
                color: settingsOpen ? '#38bdf8' : 'var(--text-primary)',
                fontSize: '11.5px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <Settings size={13} />
              <span>Settings</span>
            </button>

            {settingsOpen && (
              <div
                style={{
                  position: 'absolute',
                  right: 0,
                  top: 'calc(100% + 6px)',
                  width: '230px',
                  background: 'var(--bg-panel)',
                  border: '1px solid var(--border-strong)',
                  borderRadius: '10px',
                  padding: '8px',
                  boxShadow: '0 14px 34px rgba(0, 0, 0, 0.45)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '5px',
                  zIndex: 60,
                }}
              >
                <button
                  onClick={() => setAudioOutputMode((m) => (m === 'midi' ? 'synth' : 'midi'))}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '6px 8px',
                    borderRadius: '7px',
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-elevated)',
                    color: 'var(--text-primary)',
                    fontSize: '11.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    {audioOutputMode === 'midi' && connectedOutput ? <Volume2 size={13} color="#6ee7b7" /> : <VolumeX size={13} />}
                    Sound
                  </span>
                  <span style={{ color: '#7dd3fc' }}>
                    {audioOutputMode === 'midi' ? (connectedOutput ? 'MIDI Out' : 'Web Synth') : 'Web Synth'}
                  </span>
                </button>

                <button
                  onClick={() => setRangeMode((r) => (r === 'focused' ? 'full_61' : 'focused'))}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '6px 8px',
                    borderRadius: '7px',
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-elevated)',
                    color: 'var(--text-primary)',
                    fontSize: '11.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Sliders size={13} color="#38bdf8" />
                    Keys
                  </span>
                  <span style={{ color: '#7dd3fc' }}>
                    {rangeMode === 'full_61' ? '61 Keys' : 'Zoomed'}
                  </span>
                </button>

                <button
                  onClick={() =>
                    setLabelMode((m) => (m === 'all' ? 'c_only' : m === 'c_only' ? 'none' : 'all'))
                  }
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '6px 8px',
                    borderRadius: '7px',
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-elevated)',
                    color: 'var(--text-primary)',
                    fontSize: '11.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Eye size={13} color="#f59e0b" />
                    Labels
                  </span>
                  <span style={{ color: '#fcd34d' }}>
                    {labelMode === 'all' ? 'All' : labelMode === 'c_only' ? 'C Only' : 'Off'}
                  </span>
                </button>

                <button
                  onClick={() => setShowFingering((v) => !v)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '6px 8px',
                    borderRadius: '7px',
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-elevated)',
                    color: 'var(--text-primary)',
                    fontSize: '11.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  <span>Fingering</span>
                  <span style={{ color: showFingering ? '#6ee7b7' : 'var(--text-muted)' }}>
                    {showFingering ? 'ON' : 'OFF'}
                  </span>
                </button>

                <button
                  onClick={() =>
                    setDemoSustainMode((m) => (m === 'auto' ? 'on' : m === 'on' ? 'off' : 'auto'))
                  }
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '6px 8px',
                    borderRadius: '7px',
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-elevated)',
                    color: 'var(--text-primary)',
                    fontSize: '11.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  <span>Playback Sustain</span>
                  <span style={{ color: demoSustainMode === 'off' ? 'var(--text-muted)' : '#7dd3fc' }}>
                    {demoSustainMode === 'auto' ? 'Auto' : demoSustainMode === 'on' ? 'ON' : 'OFF'}
                  </span>
                </button>

                <button
                  onClick={() => {
                    setSettingsOpen(false);
                    setDraftUrl(syncConfig.url);
                    setDraftUserId(syncConfig.userId || '');
                    setDraftPassword('');
                    setSyncMessage('');
                    setSyncModalOpen(true);
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '6px 8px',
                    borderRadius: '7px',
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-elevated)',
                    color: 'var(--text-primary)',
                    fontSize: '11.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Cloud size={13} color="#38bdf8" />
                    Cloud Sync
                  </span>
                  <span style={{ color: isSyncConfigured(syncConfig) ? '#6ee7b7' : 'var(--text-muted)' }}>
                    {syncStatus === 'syncing'
                      ? 'Syncing...'
                      : isSyncConfigured(syncConfig)
                        ? syncConfig.userId
                        : 'Off'}
                  </span>
                </button>
              </div>
            )}
          </div>

          <button
            onClick={() => setMidiModalOpen(true)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
              padding: '4px 9px',
              borderRadius: '7px',
              border: `1px solid ${connectedDevice ? 'rgba(16, 185, 129, 0.5)' : 'rgba(245, 158, 11, 0.5)'}`,
              background: connectedDevice
                ? 'rgba(16, 185, 129, 0.16)'
                : 'rgba(245, 158, 11, 0.14)',
              color: connectedDevice ? '#6ee7b7' : '#fcd34d',
              fontSize: '11.5px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <Usb size={13} />
            <span>
              {connectedDevice
                ? connectedDevice.name
                : midiStatus === 'unsupported'
                  ? 'Chrome/Edge'
                  : 'MIDI'}
            </span>
          </button>
        </div>
      </header>

      {/* Main Content Layout */}
      <div style={{ flex: 1, display: 'flex', minHeight: 0, overflow: 'hidden' }}>
        {/* Left Sidebar: Practice Drills OR Songs */}
        {showSidebar && sidebarOpen && (
          <aside
            style={{
              width: '268px',
              flexShrink: 0,
              minHeight: 0,
              overflowY: 'auto',
              padding: '10px',
              borderRight: '1px solid var(--border-subtle)',
              background: 'rgba(18, 22, 30, 0.94)',
              backdropFilter: 'blur(8px)',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 2px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#e2e8f0', fontSize: '12px', fontWeight: 700 }}>
                <BookOpen size={13} color={activeSection === 'songs' ? '#34d399' : '#38bdf8'} />
                {activeSection === 'songs' ? 'Songs' : 'Practice'}
              </div>
              <span style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 600 }}>
                {filteredLessons.length}
              </span>
            </div>

            {/* Songs section: Add / Import Song + Cloud Auth */}
            {activeSection === 'songs' && (
              <div style={{ display: 'flex', gap: '6px' }}>
                <button
                  onClick={() => setAddSongOpen(true)}
                  style={{
                    flex: 1,
                    padding: '7px 10px',
                    borderRadius: '8px',
                    border: '1px dashed rgba(52, 211, 153, 0.5)',
                    background: 'rgba(16, 185, 129, 0.09)',
                    color: '#6ee7b7',
                    fontSize: '12px',
                    fontWeight: 700,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px',
                    cursor: 'pointer',
                  }}
                >
                  <Plus size={14} />
                  <span>Add Song</span>
                </button>
                {isSupabaseConfigured && (
                  <button
                    onClick={() => {
                      if (authUserEmail) {
                        void handleSupabaseSignOut();
                      } else {
                        setAuthError(null);
                        setAuthModalOpen(true);
                      }
                    }}
                    title={
                      authUserEmail
                        ? `Signed in as ${authUserEmail} (click to sign out)`
                        : 'Sign in to upload or delete cloud songs'
                    }
                    style={{
                      padding: '7px 9px',
                      borderRadius: '8px',
                      border: authUserEmail
                        ? '1px solid rgba(16, 185, 129, 0.45)'
                        : '1px solid var(--border-strong)',
                      background: authUserEmail ? 'rgba(16, 185, 129, 0.12)' : 'var(--bg-panel)',
                      color: authUserEmail ? '#6ee7b7' : 'var(--text-secondary)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                    }}
                  >
                    {authUserEmail ? <LogOut size={14} /> : <LogIn size={14} />}
                  </button>
                )}
              </div>
            )}

            {/* Practice section: Single Infinite Practice entry */}
            {activeSection === 'practice' && (
              <button
                onClick={() => handleConfigureInfinite(infiniteLevel, infiniteHand, infinitePace)}
                style={{
                  padding: '8px 10px',
                  borderRadius: '9px',
                  border: mode === 'infinite' ? '1px solid rgba(56, 189, 248, 0.65)' : '1px solid var(--border-subtle)',
                  background: mode === 'infinite' ? 'rgba(56, 189, 248, 0.13)' : 'var(--bg-panel)',
                  color: '#f8fafc',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  cursor: 'pointer',
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 700, color: '#38bdf8' }}>
                  <InfinityIcon size={14} />
                  Infinite Practice
                </span>
                <span style={{ fontSize: '10.5px', color: 'var(--text-muted)' }}>Endless</span>
              </button>
            )}

            {/* Search Input */}
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <Search
                size={13}
                style={{ position: 'absolute', left: '9px', color: 'var(--text-muted)', pointerEvents: 'none' }}
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={activeSection === 'songs' ? 'Search songs...' : 'Search drills...'}
                style={{
                  width: '100%',
                  padding: '6px 26px 6px 27px',
                  borderRadius: '7px',
                  border: '1px solid var(--border-subtle)',
                  background: 'var(--bg-app)',
                  color: 'var(--text-primary)',
                  fontSize: '11.5px',
                  outline: 'none',
                }}
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  style={{
                    position: 'absolute',
                    right: '6px',
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--text-muted)',
                    display: 'flex',
                    alignItems: 'center',
                    cursor: 'pointer',
                    padding: '2px',
                  }}
                >
                  <X size={12} />
                </button>
              )}
            </div>

            {/* Combined Level + Hand Filters */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
              <select
                value={levelFilter}
                onChange={(e) => setLevelFilter(e.target.value as 'All' | LessonLevel)}
                aria-label="Filter by level"
                style={{
                  padding: '5px 7px',
                  borderRadius: '7px',
                  border: '1px solid var(--border-subtle)',
                  background: 'var(--bg-app)',
                  color: 'var(--text-primary)',
                  fontSize: '11px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <option value="All">All Levels</option>
                <option value="Beginner">Beginner</option>
                <option value="Intermediate">Intermediate</option>
                <option value="Expert">Expert</option>
                {activeSection === 'songs' && <option value="Imported">Imported</option>}
              </select>

              <select
                value={handFilter}
                onChange={(e) => setHandFilter(e.target.value as 'all' | 'right' | 'left' | 'both')}
                aria-label="Filter by hand"
                style={{
                  padding: '5px 7px',
                  borderRadius: '7px',
                  border: '1px solid var(--border-subtle)',
                  background: 'var(--bg-app)',
                  color: 'var(--text-primary)',
                  fontSize: '11px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <option value="all">All Hands</option>
                <option value="right">Right Hand</option>
                <option value="left">Left Hand</option>
                <option value="both">2 Hands</option>
              </select>
            </div>

            {/* Done / Not Done Filter */}
            <div
              role="group"
              aria-label="Filter by completion status"
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr 1fr',
                gap: '4px',
                padding: '3px',
                borderRadius: '8px',
                border: '1px solid var(--border-subtle)',
                background: 'var(--bg-app)',
              }}
            >
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'not_done', label: 'Not Done' },
                  { id: 'done', label: 'Done' },
                ] as const
              ).map((opt) => {
                const active = completionFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setCompletionFilter(opt.id)}
                    style={{
                      padding: '4px 6px',
                      borderRadius: '6px',
                      border: 'none',
                      background: active ? 'rgba(56, 189, 248, 0.16)' : 'transparent',
                      color: active ? '#7dd3fc' : 'var(--text-muted)',
                      fontSize: '10.5px',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {groupedLessons.map(([moduleName, moduleLessons]) => {
              const doneInModule = moduleLessons.filter(
                (m) => (progress.lessons?.[m.id]?.completions || 0) > 0
              ).length;
              return (
                <div key={moduleName} style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      fontSize: '10.5px',
                      fontWeight: 700,
                      color: 'var(--text-muted)',
                      paddingLeft: '4px',
                      paddingRight: '2px',
                      marginTop: '4px',
                    }}
                  >
                    <span>{moduleName}</span>
                    {doneInModule > 0 && (
                      <span style={{ color: '#34d399', fontWeight: 700 }}>
                        {doneInModule}/{moduleLessons.length} done
                      </span>
                    )}
                  </div>
                  {moduleLessons.map((item) => {
                    const active = item.id === lesson.id && mode !== 'freeplay' && mode !== 'infinite';
                    const lvlStyle = LEVEL_COLORS[item.level];
                    const lessonStats = progress.lessons?.[item.id];
                    const isDone = (lessonStats?.completions || 0) > 0;
                    const gradeInfo = isDone ? getLessonGrade(lessonStats.bestAccuracy) : null;
                    return (
                      <button
                        key={item.id}
                        onClick={() => handleSelectLesson(item.id)}
                        style={{
                          textAlign: 'left',
                          padding: '7px 9px',
                          borderRadius: '8px',
                          border: active
                            ? '1px solid rgba(56, 189, 248, 0.55)'
                            : isDone
                              ? '1px solid rgba(52, 211, 153, 0.3)'
                              : '1px solid var(--border-subtle)',
                          background: active ? 'rgba(56, 189, 248, 0.12)' : 'var(--bg-panel)',
                          color: 'var(--text-primary)',
                          cursor: 'pointer',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '2px',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '5px',
                              minWidth: 0,
                              fontSize: '12px',
                              fontWeight: 700,
                              lineHeight: 1.25,
                            }}
                          >
                            {isDone && (
                              <span
                                title={`Done (${lessonStats.completions}x) • Best ${lessonStats.bestAccuracy}% @ ${lessonStats.bestBpm} BPM`}
                                style={{ display: 'inline-flex', alignItems: 'center', color: '#34d399', flexShrink: 0 }}
                              >
                                <CheckCircle2 size={13} />
                              </span>
                            )}
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {item.title}
                            </span>
                          </span>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                            <span
                              role="button"
                              tabIndex={0}
                              title={pinnedSet.has(item.id) ? 'Unpin' : 'Pin to top'}
                              onClick={(e) => {
                                e.stopPropagation();
                                togglePinLesson(item.id);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  togglePinLesson(item.id);
                                }
                              }}
                              style={{
                                padding: '2px',
                                borderRadius: '4px',
                                color: pinnedSet.has(item.id) ? '#fbbf24' : 'var(--text-muted)',
                                opacity: pinnedSet.has(item.id) ? 1 : 0.45,
                                display: 'inline-flex',
                                alignItems: 'center',
                                cursor: 'pointer',
                              }}
                            >
                              <Star size={11} fill={pinnedSet.has(item.id) ? 'currentColor' : 'none'} />
                            </span>
                            {item.level === 'Imported' && canManageSong(item) && (
                              <>
                                <span
                                  role="button"
                                  tabIndex={0}
                                  title="Rename song"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleRenameImportedLesson(item);
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      void handleRenameImportedLesson(item);
                                    }
                                  }}
                                  style={{
                                    padding: '2px 4px',
                                    borderRadius: '4px',
                                    color: '#7dd3fc',
                                    background: 'rgba(56, 189, 248, 0.12)',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    cursor: 'pointer',
                                  }}
                                >
                                  <Pencil size={11} />
                                </span>
                                <span
                                  role="button"
                                  tabIndex={0}
                                  title={item.cloudId ? 'Delete song from Supabase' : 'Remove imported song'}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleDeleteImportedLesson(item);
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      void handleDeleteImportedLesson(item);
                                    }
                                  }}
                                  style={{
                                    padding: '2px 4px',
                                    borderRadius: '4px',
                                    color: '#fca5a5',
                                    background: 'rgba(239, 68, 68, 0.12)',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    cursor: 'pointer',
                                  }}
                                >
                                  <Trash2 size={11} />
                                </span>
                              </>
                            )}
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', fontSize: '10.5px', color: 'var(--text-muted)' }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                            <span style={{ color: lvlStyle.text, fontWeight: 600 }}>{item.level}</span>
                            <span>·</span>
                            <span>{item.hand === 'left' ? 'LH' : item.hand === 'both' ? '2H' : 'RH'}</span>
                          </span>
                          {gradeInfo && lessonStats && (
                            <span
                              title={`Best accuracy: ${lessonStats.bestAccuracy}% (${lessonStats.completions} completion${lessonStats.completions === 1 ? '' : 's'})`}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                padding: '1px 6px',
                                borderRadius: '999px',
                                fontSize: '10px',
                                fontWeight: 800,
                                color: gradeInfo.color,
                                background: gradeInfo.bg,
                                border: `1px solid ${gradeInfo.border}`,
                                flexShrink: 0,
                              }}
                            >
                              <span>{gradeInfo.letter}</span>
                              <span style={{ fontWeight: 600 }}>{lessonStats.bestAccuracy}%</span>
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </aside>
        )}

        {/* Main Practice Workspace */}
        <main
          style={{
            flex: 1,
            padding: '5px 14px',
            display: 'flex',
            flexDirection: 'column',
            gap: '5px',
            minWidth: 0,
            minHeight: 0,
            overflowY: 'auto',
          }}
        >
          {activeSection === 'theory' ? (
            <TheoryLab
              activeNotes={activeNotes}
              onPlayNote={playOutgoingDemoNote}
              onStopNote={stopOutgoingDemoNote}
              onStopAll={stopAllOutgoingNotes}
              onTargetNotesChange={setTheoryTargetNotes}
              onLaunchPracticeLesson={handleLaunchTheoryLesson}
            />
          ) : (
            <>
              {/* Compact Lesson Header + Target + Transport */}
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                <div style={{ minWidth: 0, flex: '1 1 200px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <h1
                    title={mode === 'freeplay' ? 'Free Play & Chord Explorer' : `${lesson.title} — ${lesson.subtitle}`}
                    style={{
                      margin: 0,
                      fontSize: '15px',
                      fontWeight: 800,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {mode === 'freeplay' ? 'Free Play' : lesson.title}
                  </h1>
                  {mode !== 'freeplay' && (
                    <span
                      style={{
                        fontSize: '10.5px',
                        fontWeight: 700,
                        padding: '2px 7px',
                        borderRadius: '999px',
                        background: LEVEL_COLORS[lesson.level].bg,
                        color: LEVEL_COLORS[lesson.level].text,
                        flexShrink: 0,
                      }}
                    >
                      {lesson.level} · {lesson.hand === 'both' ? '2H' : lesson.hand === 'left' ? 'LH' : 'RH'}
                    </span>
                  )}
                  {mode !== 'freeplay' && targetNotes.length > 0 && (
                    <span style={{ fontSize: '11.5px', color: 'var(--text-muted)', whiteSpace: 'nowrap', flexShrink: 0 }}>
                      →{' '}
                      <strong style={{ color: '#38bdf8' }}>
                        {targetNotes.map((n) => midiToNoteName(n, Boolean(lesson.useFlats))).join(' + ')}
                      </strong>
                      {showFingering && targetFingers && targetFingers.some((f) => f !== undefined) && (
                        <>
                          {' '}
                          <span style={{ fontSize: '10.5px', color: 'var(--text-secondary)' }}>
                            ({targetFingers
                              .map((f, idx) => ({ f, h: targetHands?.[idx], idx }))
                              .filter((item): item is { f: NonNullable<typeof item.f>; h: 'left' | 'right' | undefined; idx: number } => item.f !== undefined)
                              .map((item, visibleIdx) => {
                                const showHandPrefix = lesson.hand === 'both' && item.h;
                                return (
                                  <span
                                    key={item.idx}
                                    style={{ color: item.h === 'left' ? '#c4b5fd' : '#7dd3fc' }}
                                  >
                                    {visibleIdx > 0 ? '-' : ''}
                                    {showHandPrefix ? `${item.h === 'left' ? 'L' : 'R'}${item.f}` : item.f}
                                  </span>
                                );
                              })})
                          </span>
                        </>
                      )}
                    </span>
                  )}
                </div>

                {/* Practice Controls */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                  {mode !== 'freeplay' && (
                    <div
                      style={{
                        display: 'inline-flex',
                        background: 'var(--bg-panel)',
                        border: '1px solid var(--border-subtle)',
                        borderRadius: '8px',
                        padding: '2px',
                        gap: '2px',
                      }}
                    >
                      {MODE_META.map((m) => {
                        const selected = mode === m.id;
                        return (
                          <button
                            key={m.id}
                            onClick={() => handleSelectMode(m.id)}
                            title={m.shortDesc}
                            style={{
                              padding: '4px 8px',
                              borderRadius: '6px',
                              border: 'none',
                              background: selected ? 'rgba(56, 189, 248, 0.16)' : 'transparent',
                              color: selected ? '#38bdf8' : 'var(--text-secondary)',
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '4px',
                              fontSize: '11px',
                              fontWeight: 700,
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {m.icon}
                            <span>{m.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {mode === 'infinite' && (
                    <>
                      {/* 3 Level Pills */}
                      <div
                        style={{
                          display: 'flex',
                          background: 'var(--bg-panel)',
                          border: '1px solid var(--border-strong)',
                          borderRadius: '8px',
                          padding: '2px',
                        }}
                        title="Choose Infinite Practice difficulty level"
                      >
                        {(['Beginner', 'Intermediate', 'Expert'] as const).map((lvl) => {
                          const active = infiniteLevel === lvl;
                          return (
                            <button
                              key={lvl}
                              onClick={() => handleConfigureInfinite(lvl, infiniteHand, infinitePace)}
                              style={{
                                padding: '4px 7px',
                                borderRadius: '6px',
                                border: 'none',
                                background: active ? LEVEL_COLORS[lvl].bg : 'transparent',
                                color: active ? LEVEL_COLORS[lvl].text : 'var(--text-secondary)',
                                fontSize: '11px',
                                fontWeight: 700,
                                cursor: 'pointer',
                              }}
                            >
                              {lvl === 'Intermediate' ? 'Int' : lvl === 'Beginner' ? 'Beg' : 'Exp'}
                            </button>
                          );
                        })}
                      </div>

                      {/* Infinite Pace: Wait vs Beat Flow */}
                      <div
                        style={{
                          display: 'flex',
                          background: 'var(--bg-panel)',
                          border: '1px solid var(--border-strong)',
                          borderRadius: '8px',
                          padding: '2px',
                        }}
                        title="Wait steps on your key presses; Beat Flow runs continuously against the metronome"
                      >
                        {(
                          [
                            { id: 'wait', label: 'Wait' },
                            { id: 'metronome', label: 'Beat' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            onClick={() => {
                              setInfinitePace(opt.id);
                              infinitePaceRef.current = opt.id;
                              resetSession(infiniteLesson, 'infinite', true);
                            }}
                            style={{
                              padding: '4px 7px',
                              borderRadius: '6px',
                              border: 'none',
                              background: infinitePace === opt.id ? 'rgba(56, 189, 248, 0.22)' : 'transparent',
                              color: infinitePace === opt.id ? '#38bdf8' : 'var(--text-secondary)',
                              fontSize: '11px',
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </>
                  )}

                  {mode !== 'freeplay' && (
                    <>
                      {/* Two-Hand Isolation Switcher */}
                      {(mode === 'infinite' || rawLesson.hand === 'both') && (
                        <div
                          style={{
                            display: 'flex',
                            background: 'var(--bg-panel)',
                            border: '1px solid var(--border-strong)',
                            borderRadius: '8px',
                            padding: '2px',
                          }}
                          title="Practice Left Hand, Right Hand, or Both Hands together"
                        >
                          {(
                            [
                              { id: 'both', label: '2H' },
                              { id: 'left', label: 'LH' },
                              { id: 'right', label: 'RH' },
                            ] as const
                          ).map((opt) => {
                            const selectedHand = mode === 'infinite' ? infiniteHand === opt.id : handPracticeFilter === opt.id;
                            return (
                              <button
                                key={opt.id}
                                onClick={() => {
                                  if (mode === 'infinite') {
                                    handleConfigureInfinite(infiniteLevel, opt.id, infinitePace);
                                  } else {
                                    setHandPracticeFilter(opt.id);
                                    resetSession(undefined, undefined, true);
                                  }
                                }}
                                style={{
                                  padding: '4px 7px',
                                  borderRadius: '6px',
                                  border: 'none',
                                  background: selectedHand ? 'rgba(167, 139, 250, 0.25)' : 'transparent',
                                  color: selectedHand ? '#ddd6fe' : 'var(--text-secondary)',
                                  fontSize: '11px',
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                }}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {/* Notation View Switcher */}
                      <div
                        style={{
                          display: 'flex',
                          background: 'var(--bg-panel)',
                          border: '1px solid var(--border-strong)',
                          borderRadius: '8px',
                          padding: '2px',
                        }}
                      >
                        {(
                          [
                            { id: 'both', label: 'Both' },
                            { id: 'sheet', label: 'Sheet' },
                            { id: 'highway', label: 'Fall' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            onClick={() => setNotationView(opt.id)}
                            style={{
                              padding: '4px 7px',
                              borderRadius: '6px',
                              border: 'none',
                              background: notationView === opt.id ? 'var(--bg-elevated)' : 'transparent',
                              color: notationView === opt.id ? '#38bdf8' : 'var(--text-secondary)',
                              fontSize: '11px',
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>

                      {/* Loop Drill Toggle + A-B Bar Range */}
                      {mode !== 'infinite' && (() => {
                        const lastEv = lesson.events[lesson.events.length - 1];
                        const totalBars = lastEv
                          ? Math.max(1, Math.ceil((lastEv.startBeat + lastEv.durationBeats) / lesson.timeSignature[0]))
                          : 1;
                        return (
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                            <button
                              onClick={() => setLoopEnabled((v) => !v)}
                              title={loopEnabled ? 'Loop: ON (click to disable)' : 'Loop: OFF (click to auto-repeat)'}
                              aria-label="Toggle Loop"
                              style={{
                                width: '28px',
                                height: '28px',
                                borderRadius: '7px',
                                border: `1px solid ${loopEnabled ? 'rgba(16, 185, 129, 0.55)' : 'var(--border-strong)'}`,
                                background: loopEnabled ? 'rgba(16, 185, 129, 0.16)' : 'var(--bg-panel)',
                                color: loopEnabled ? '#6ee7b7' : 'var(--text-secondary)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                cursor: 'pointer',
                              }}
                            >
                              <Repeat size={13} />
                            </button>
                            {loopEnabled && totalBars > 1 && (
                              loopRange ? (
                                <div
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '3px',
                                    padding: '2px 6px',
                                    borderRadius: '7px',
                                    background: 'rgba(16, 185, 129, 0.12)',
                                    border: '1px solid rgba(16, 185, 129, 0.35)',
                                    fontSize: '10.5px',
                                    color: '#6ee7b7',
                                    fontWeight: 700,
                                  }}
                                  title="Loop specific bar range (A–B)"
                                >
                                  <span>Bars</span>
                                  <input
                                    type="number"
                                    min={1}
                                    max={loopRange[1]}
                                    value={loopRange[0]}
                                    onChange={(e) => {
                                      const start = Math.max(1, Math.min(loopRange[1], Number(e.target.value) || 1));
                                      setLoopRange([start, loopRange[1]]);
                                    }}
                                    style={{
                                      width: '32px',
                                      padding: '1px 2px',
                                      borderRadius: '4px',
                                      border: '1px solid rgba(16, 185, 129, 0.3)',
                                      background: 'var(--bg-app)',
                                      color: '#f1f5f9',
                                      fontSize: '10.5px',
                                      textAlign: 'center',
                                    }}
                                  />
                                  <span>–</span>
                                  <input
                                    type="number"
                                    min={loopRange[0]}
                                    max={totalBars}
                                    value={loopRange[1]}
                                    onChange={(e) => {
                                      const end = Math.max(loopRange[0], Math.min(totalBars, Number(e.target.value) || loopRange[0]));
                                      setLoopRange([loopRange[0], end]);
                                    }}
                                    style={{
                                      width: '32px',
                                      padding: '1px 2px',
                                      borderRadius: '4px',
                                      border: '1px solid rgba(16, 185, 129, 0.3)',
                                      background: 'var(--bg-app)',
                                      color: '#f1f5f9',
                                      fontSize: '10.5px',
                                      textAlign: 'center',
                                    }}
                                  />
                                  <button
                                    onClick={() => setLoopRange(null)}
                                    title="Loop entire lesson"
                                    style={{
                                      background: 'transparent',
                                      border: 'none',
                                      color: '#94a3b8',
                                      display: 'flex',
                                      alignItems: 'center',
                                      cursor: 'pointer',
                                      padding: '0 2px',
                                    }}
                                  >
                                    <X size={11} />
                                  </button>
                                </div>
                              ) : (
                                <button
                                  onClick={() => setLoopRange([1, Math.min(4, totalBars)])}
                                  title="Set A–B bar range to loop"
                                  style={{
                                    padding: '4px 7px',
                                    borderRadius: '7px',
                                    border: '1px solid var(--border-strong)',
                                    background: 'var(--bg-panel)',
                                    color: 'var(--text-secondary)',
                                    fontSize: '10.5px',
                                    fontWeight: 700,
                                    cursor: 'pointer',
                                  }}
                                >
                                  A–B
                                </button>
                              )
                            )}
                          </div>
                        );
                      })()}
                    </>
                  )}

                  {(mode === 'wait' || (mode === 'infinite' && infinitePace === 'wait')) && (
                    <button
                      onClick={toggleAutoPreview}
                      title="Automatically play & scroll the song from your current step, or pause anytime to practice"
                      style={{
                        padding: '5px 11px',
                        borderRadius: '7px',
                        border: 'none',
                        background: isPlaying && isAutoPreviewing ? '#f59e0b' : '#0284c7',
                        color: isPlaying && isAutoPreviewing ? '#1e1b4b' : '#fff',
                        fontWeight: 800,
                        fontSize: '12px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        cursor: 'pointer',
                      }}
                    >
                      {isPlaying && isAutoPreviewing ? (
                        <Pause size={13} fill="currentColor" />
                      ) : (
                        <Play size={13} fill="currentColor" />
                      )}
                      <span>{isPlaying && isAutoPreviewing ? 'Pause' : 'Auto-Play'}</span>
                    </button>
                  )}

                  {(mode === 'metronome' ||
                    mode === 'adaptive' ||
                    mode === 'demo' ||
                    mode === 'freeplay' ||
                    (mode === 'infinite' && infinitePace === 'metronome')) && (
                      <>
                        <button
                          onClick={() => {
                            if (isPlaying) {
                              if (mode === 'freeplay') {
                                stopTimedSession();
                              } else {
                                pauseTimedSession();
                              }
                            } else if (isPaused && mode !== 'freeplay') {
                              resumeTimedSession();
                            } else {
                              startTimedSession();
                            }
                          }}
                          style={{
                            padding: '5px 11px',
                            borderRadius: '7px',
                            border: 'none',
                            background: isPlaying ? '#f59e0b' : '#10b981',
                            color: isPlaying ? '#1e1b4b' : '#052e16',
                            fontWeight: 800,
                            fontSize: '12px',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '6px',
                            cursor: 'pointer',
                          }}
                        >
                          {isPlaying ? (
                            mode === 'freeplay' ? (
                              <Square size={13} fill="currentColor" />
                            ) : (
                              <Pause size={13} fill="currentColor" />
                            )
                          ) : (
                            <Play size={13} fill="currentColor" />
                          )}
                          <span>
                            {isPlaying
                              ? mode === 'freeplay'
                                ? 'Stop Metronome'
                                : 'Pause'
                              : isPaused
                                ? 'Resume'
                                : mode === 'demo'
                                  ? 'Start Demo'
                                  : mode === 'freeplay'
                                    ? 'Start Metronome'
                                    : 'Start Practice'}
                          </span>
                        </button>

                        {isPaused && mode !== 'freeplay' && (
                          <button
                            onClick={handlePracticeHereInWait}
                            title="Switch to Step-by-Step Wait Mode at this exact measure to drill tricky notes"
                            style={{
                              padding: '5px 9px',
                              borderRadius: '7px',
                              border: '1px solid rgba(56, 189, 248, 0.55)',
                              background: 'rgba(56, 189, 248, 0.16)',
                              color: '#7dd3fc',
                              fontWeight: 700,
                              fontSize: '11.5px',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '5px',
                              cursor: 'pointer',
                            }}
                          >
                            <Target size={13} />
                            <span>Practice Spot</span>
                          </button>
                        )}
                      </>
                    )}

                  {mode !== 'freeplay' && (
                    <button
                      onClick={() => {
                        if (mode === 'infinite') {
                          handleConfigureInfinite(infiniteLevel, infiniteHand, infinitePace);
                        } else {
                          resetSession(undefined, undefined, true);
                        }
                      }}
                      title={mode === 'infinite' ? 'Generate a fresh endless stream of phrases' : 'Reset session to Step 1'}
                      style={{
                        padding: '5px 9px',
                        borderRadius: '7px',
                        border: '1px solid var(--border-strong)',
                        background: 'var(--bg-panel)',
                        color: 'var(--text-primary)',
                        fontWeight: 600,
                        fontSize: '11.5px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '5px',
                        cursor: 'pointer',
                      }}
                    >
                      <RotateCcw size={13} />
                      <span>{mode === 'infinite' ? 'New Stream' : 'Reset'}</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Unified Tempo + Metronome + Step Scrubber Bar */}
              <TempoCoachBar
                mode={mode === 'infinite' ? infinitePace : mode}
                bpm={bpm}
                targetBpm={targetBpm}
                minBpm={lesson.minBpm}
                maxBpm={lesson.maxBpm}
                beatsPerMeasure={lesson.timeSignature[0]}
                currentBeatInBar={currentBeatInBar}
                metronomeSoundOn={metronomeSoundOn}
                avgOffsetMs={avgOffsetMs}
                adaptiveNotice={adaptiveNotice}
                onChangeBpm={(next) => {
                  setBpm(next);
                  setTargetBpm(next);
                  bpmRef.current = next;
                  targetBpmRef.current = next;
                }}
                onToggleMetronomeSound={() => setMetronomeSoundOn((v) => !v)}
                middleSlot={
                  mode !== 'freeplay' && lesson.events.length > 0 ? (
                    <>
                      <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                        {mode === 'infinite' ? (
                          <>
                            ∞ Bar{' '}
                            {Math.floor(
                              (infinitePace === 'wait' && !isAutoPreviewing
                                ? lesson.events[currentStepIndex]?.startBeat ?? 0
                                : Math.max(0, currentBeat)) / lesson.timeSignature[0]
                            ) + 1}
                          </>
                        ) : (
                          <>
                            Step {Math.min(currentStepIndex + 1, lesson.events.length)}/{lesson.events.length} (Bar{' '}
                            {Math.floor(
                              (mode === 'wait' && !isAutoPreviewing
                                ? lesson.events[currentStepIndex]?.startBeat ?? 0
                                : Math.max(0, currentBeat)) / lesson.timeSignature[0]
                            ) + 1}
                            )
                          </>
                        )}
                      </span>
                      <input
                        type="range"
                        min={0}
                        max={Math.max(0, lesson.events.length - 1)}
                        value={Math.min(currentStepIndex, Math.max(0, lesson.events.length - 1))}
                        onChange={(e) => handleJumpToStep(Number(e.target.value))}
                        style={{ flex: 1, minWidth: '80px', accentColor: '#38bdf8', cursor: 'pointer' }}
                      />
                      {Math.abs(scrollOffsetBeats) > 0.1 && (
                        <button
                          onClick={() => setScrollOffsetBeats(0)}
                          style={{
                            padding: '3px 8px',
                            borderRadius: '6px',
                            border: '1px solid rgba(56, 189, 248, 0.5)',
                            background: 'rgba(56, 189, 248, 0.16)',
                            color: '#7dd3fc',
                            fontSize: '10.5px',
                            fontWeight: 700,
                            cursor: 'pointer',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          Snap
                        </button>
                      )}
                    </>
                  ) : undefined
                }
              />

              {/* Music Sheet (Grand Staff Score) */}
              {showMusicSheet && (
                <div>
                  <SheetMusic
                    lesson={lesson}
                    mode={isAutoPreviewing ? 'demo' : mode === 'infinite' ? infinitePace : mode}
                    currentStepIndex={currentStepIndex}
                    currentBeat={currentBeat}
                    activeNotes={activeNotes}
                    performances={performances}
                    showFingering={showFingering}
                    onToggleFingering={() => setShowFingering((v) => !v)}
                    height={effectiveSheetHeight}
                    isExpanded={expandedPanel === 'sheet'}
                    onToggleExpand={() => toggleExpandPanel('sheet')}
                    scrollOffsetBeats={scrollOffsetBeats}
                    onScrollOffsetChange={setScrollOffsetBeats}
                    onJumpToStep={handleJumpToStep}
                  />
                  <HorizontalSplitHandle
                    label="Music Sheet"
                    onDragDelta={(dy) => handleSetSheetHeight(effectiveSheetHeight + dy)}
                  />
                </div>
              )}

              {/* Free Play Chord Display */}
              {mode === 'freeplay' && (
                <div
                  style={{
                    background: 'var(--bg-panel)',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: '10px',
                    padding: '10px 14px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '12px',
                  }}
                >
                  <div style={{ fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.07em', color: 'var(--text-muted)', fontWeight: 700 }}>
                    Live Chord
                  </div>
                  <div style={{ fontSize: '22px', fontWeight: 800, color: liveChord ? '#34d399' : '#38bdf8' }}>
                    {liveChord
                      ? liveChord
                      : activeNotes.size > 0
                        ? Array.from(activeNotes)
                          .sort((a, b) => a - b)
                          .map((n) => midiToNoteName(n, Boolean(lesson.useFlats)))
                          .join(' · ')
                        : 'Play any keys'}
                  </div>
                </div>
              )}

              {/* Live Feedback Bar (only shown on hits/warnings/errors) */}
              {mode !== 'freeplay' && feedbackBanner.tone !== 'neutral' && (
                <div
                  style={{
                    padding: '4px 10px',
                    borderRadius: '7px',
                    background: feedbackColors.bg,
                    border: `1px solid ${feedbackColors.border}`,
                    color: feedbackColors.text,
                    fontSize: '11.5px',
                    fontWeight: 600,
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '10px',
                  }}
                >
                  <span>{feedbackBanner.text}</span>
                </div>
              )}
            </>
          )}

          {/* Falling Notes Waterfall + Interactive Piano Keyboard */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
            {showFallingNotes && (
              <>
                <FallingNotes
                  lesson={lesson}
                  mode={isAutoPreviewing ? 'demo' : mode === 'infinite' ? infinitePace : mode}
                  currentStepIndex={currentStepIndex}
                  currentBeat={currentBeat}
                  isPlaying={isPlaying}
                  isPaused={isPaused}
                  countInBeatsLeft={countInBeatsLeft}
                  performances={performances}
                  minMidi={keyboardMin}
                  maxMidi={keyboardMax}
                  activeNotes={activeNotes}
                  showFingering={showFingering}
                  height={effectiveWaterfallHeight}
                  expanded={expandedPanel === 'waterfall' || notationView === 'highway'}
                  onToggleExpand={() => toggleExpandPanel('waterfall')}
                  scrollOffsetBeats={scrollOffsetBeats}
                  onScrollOffsetChange={setScrollOffsetBeats}
                  onJumpToStep={handleJumpToStep}
                />
                <HorizontalSplitHandle
                  label="Falling Notes"
                  onDragDelta={(dy) => handleSetWaterfallHeight(effectiveWaterfallHeight + dy)}
                />
              </>
            )}

            <PianoKeyboard
              minMidi={keyboardMin}
              maxMidi={keyboardMax}
              activeNotes={activeNotes}
              targetNotes={targetNotes}
              targetFingers={targetFingers}
              targetHands={targetHands}
              showFingering={showFingering}
              wrongNotes={wrongNotes}
              hitNotes={hitNotes}
              labelMode={labelMode}
              attachedAbove={showFallingNotes}
              height={effectivePianoHeight}
              onPressNote={(midi) => handleNoteOn(midi, 90, 'Mouse')}
              onReleaseNote={handleNoteOff}
            />
            <HorizontalSplitHandle
              label="Piano Keyboard"
              onDragDelta={(dy) => handleSetPianoHeight(effectivePianoHeight + dy)}
            />

            {hasCustomLayoutSizes && (
              <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '2px 4px 0' }}>
                <button
                  onClick={resetLayoutSizes}
                  style={{
                    padding: '2px 7px',
                    borderRadius: '5px',
                    border: '1px solid rgba(56, 189, 248, 0.4)',
                    background: 'rgba(56, 189, 248, 0.12)',
                    color: '#7dd3fc',
                    fontSize: '10px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Reset Sizes
                </button>
              </div>
            )}
          </div>
        </main>
      </div>

      {/* Modals */}
      <MidiSetupModal
        isOpen={midiModalOpen}
        onClose={() => setMidiModalOpen(false)}
        status={midiStatus}
        errorMessage={midiError}
        devices={midiDevices}
        selectedDeviceId={selectedDeviceId}
        outputDevices={outputDevices}
        selectedOutputId={selectedOutputId}
        onConnect={() => void midiEngine.connect(true)}
        onSelectDevice={(id) => midiEngine.selectDevice(id)}
        onSelectOutputDevice={(id) => midiEngine.selectOutputDevice(id)}
        midiLog={midiLog}
        sustainDown={sustainDown}
        audioOutputMode={audioOutputMode}
        onToggleAudioOutputMode={() => setAudioOutputMode((m) => (m === 'midi' ? 'synth' : 'midi'))}
      />

      <SessionSummaryModal
        summary={summaryModal}
        hasNextLesson={hasNextLesson}
        onClose={() => setSummaryModal(null)}
        onRetry={() => {
          resetSession(undefined, undefined, true);
          if (mode === 'metronome' || mode === 'adaptive') {
            startTimedSession();
          }
        }}
        onSwitchMode={(nextMode) => {
          handleSelectMode(nextMode);
        }}
        onNextLesson={() => {
          if (hasNextLesson) {
            handleSelectLesson(allLessons[currentLessonIndex + 1].id);
          }
        }}
      />

      <AddSongModal
        isOpen={addSongOpen}
        onClose={() => setAddSongOpen(false)}
        onAddLesson={handleAddCustomLesson}
        syncCredentials={{ userId: syncConfig.userId, passHash: syncConfig.passHash }}
      />

      <SyncModal
        isOpen={syncModalOpen}
        onClose={() => setSyncModalOpen(false)}
        syncConfig={syncConfig}
        draftUrl={draftUrl}
        draftUserId={draftUserId}
        draftPassword={draftPassword}
        syncStatus={syncStatus}
        syncMessage={syncMessage}
        progress={progress}
        onChangeDraftUrl={setDraftUrl}
        onChangeDraftUserId={setDraftUserId}
        onChangeDraftPassword={setDraftPassword}
        onSaveSync={() => void handleSaveSync()}
        onPushNow={() => void pushToSheet(progress)}
        onSignOut={handleSignOutSync}
        onExportJson={handleExportProgressJson}
        onImportJson={handleImportProgressJson}
        onResetProgress={handleResetProgress}
      />

      <PracticeDashboardModal
        isOpen={dashboardOpen}
        progress={progress}
        totalCurriculumLessons={LESSONS.length}
        onUpdateDailyGoal={handleUpdateDailyGoal}
        onSelectLesson={(lessonId) => handleSelectLesson(lessonId)}
        onClose={() => setDashboardOpen(false)}
      />

      {authModalOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(2, 6, 23, 0.72)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 60,
            padding: '16px',
          }}
          onClick={() => setAuthModalOpen(false)}
        >
          <form
            onSubmit={(e) => void handleSupabaseSignIn(e)}
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '380px',
              background: 'var(--bg-panel)',
              border: '1px solid var(--border-strong)',
              borderRadius: '14px',
              padding: '20px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            <div style={{ fontSize: '15px', fontWeight: 700, color: 'var(--text-primary)' }}>
              Sign in to Supabase Cloud Library
            </div>
            <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
              Sign in with your Supabase Auth user to upload or delete cloud MIDI songs.
            </div>
            <input
              type="email"
              required
              placeholder="Email"
              value={authEmail}
              onChange={(e) => setAuthEmail(e.target.value)}
              style={{
                padding: '9px 11px',
                borderRadius: '8px',
                border: '1px solid var(--border-strong)',
                background: 'var(--bg-app)',
                color: 'var(--text-primary)',
                fontSize: '13px',
              }}
            />
            <input
              type="password"
              required
              placeholder="Password"
              value={authPassword}
              onChange={(e) => setAuthPassword(e.target.value)}
              style={{
                padding: '9px 11px',
                borderRadius: '8px',
                border: '1px solid var(--border-strong)',
                background: 'var(--bg-app)',
                color: 'var(--text-primary)',
                fontSize: '13px',
              }}
            />
            {authError && (
              <div style={{ fontSize: '12px', color: '#fda4af' }}>{authError}</div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '4px' }}>
              <button
                type="button"
                onClick={() => setAuthModalOpen(false)}
                style={{
                  padding: '8px 12px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-strong)',
                  background: 'var(--bg-panel-alt)',
                  color: 'var(--text-secondary)',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={authBusy}
                style={{
                  padding: '8px 14px',
                  borderRadius: '8px',
                  border: 'none',
                  background: '#10b981',
                  color: '#052e16',
                  fontSize: '12.5px',
                  fontWeight: 800,
                  cursor: authBusy ? 'wait' : 'pointer',
                }}
              >
                {authBusy ? 'Signing in...' : 'Sign In'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
