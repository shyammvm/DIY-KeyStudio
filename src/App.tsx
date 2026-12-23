import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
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
  Sliders,
  Sparkles,
  Square,
  Target,
  Trash2,
  Usb,
  Volume2,
  VolumeX,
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
import { HorizontalSplitHandle, VerticalHeightSlider } from './components/LayoutResizeControls';
import { AddSongModal } from './components/AddSongModal';
import { MidiSetupModal } from './components/MidiSetupModal';
import { PianoKeyboard } from './components/PianoKeyboard';
import { SessionSummaryModal } from './components/SessionSummaryModal';
import { SyncModal } from './components/SyncModal';
import { SheetMusic } from './components/SheetMusic';
import { TempoCoachBar } from './components/TempoCoachBar';
import { TheoryLab } from './components/TheoryLab';
import {
  DEFAULT_PROGRESS,
  DEFAULT_SYNC_URL,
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

const MODE_META: Array<{
  id: PracticeMode;
  label: string;
  shortDesc: string;
  icon: React.ReactNode;
}> = [
    {
      id: 'wait',
      label: 'Step-by-Step (Wait)',
      shortDesc: 'Pressing the right key advances the session',
      icon: <Target size={15} />,
    },
    {
      id: 'metronome',
      label: 'Metronome Flow',
      shortDesc: 'Play in time with steady beat & timing feedback',
      icon: <Music size={15} />,
    },
    {
      id: 'adaptive',
      label: 'Smart Tempo Correction',
      shortDesc: 'Rush/drag coach + auto-adjusts speed to your accuracy',
      icon: <Sparkles size={15} />,
    },
    {
      id: 'demo',
      label: 'Listen & Watch',
      shortDesc: 'Hear and watch the music sheet played automatically',
      icon: <Headphones size={15} />,
    },
    {
      id: 'freeplay',
      label: 'Free Play & Chords',
      shortDesc: 'Jam freely with live sheet notation & chord detector',
      icon: <Keyboard size={15} />,
    },
    {
      id: 'infinite',
      label: 'Infinite Practice',
      shortDesc: 'Endless procedural phrases on Beginner, Intermediate, or Expert level',
      icon: <InfinityIcon size={15} />,
    },
  ];

const LEVEL_COLORS: Record<LessonLevel, { bg: string; text: string }> = {
  Beginner: { bg: 'rgba(16, 185, 129, 0.16)', text: '#6ee7b7' },
  Intermediate: { bg: 'rgba(56, 189, 248, 0.16)', text: '#7dd3fc' },
  Expert: { bg: 'rgba(167, 139, 250, 0.18)', text: '#ddd6fe' },
  Imported: { bg: 'rgba(20, 184, 166, 0.18)', text: '#5eead4' },
};

export default function App() {
  useWakeLock(true);

  // Curriculum & Filtering (Stateless — pure practice)
  const [activeSection, setActiveSection] = useState<'practice' | 'theory'>('practice');
  const [theoryTargetNotes, setTheoryTargetNotes] = useState<number[]>([]);
  const [customLessons, setCustomLessons] = useState<Lesson[]>([]);
  const [folderLessons, setFolderLessons] = useState<Lesson[]>([]);
  const [addSongOpen, setAddSongOpen] = useState<boolean>(false);
  const [selectedLessonId, setSelectedLessonId] = useState<string>(LESSONS[0].id);
  const [levelFilter, setLevelFilter] = useState<'All' | LessonLevel>('All');
  const [handFilter, setHandFilter] = useState<'all' | 'right' | 'left' | 'both'>('all');
  const [handPracticeFilter, setHandPracticeFilter] = useState<'both' | 'left' | 'right'>('both');
  const [mode, setMode] = useState<PracticeMode>('wait');
  const [infiniteLevel, setInfiniteLevel] = useState<SkillLevel>('Beginner');
  const [infiniteHand, setInfiniteHand] = useState<'both' | 'left' | 'right'>('both');
  const [infinitePace, setInfinitePace] = useState<'wait' | 'metronome'>('wait');
  const [infiniteLesson, setInfiniteLesson] = useState<Lesson>(() => createInfiniteLesson('Beginner', 'both'));
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(true);
  const [notationView, setNotationView] = useState<NotationViewMode>('both');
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
  const [audioOutputMode, setAudioOutputMode] = useState<AudioOutputMode>('midi');
  const [demoSustainMode, setDemoSustainMode] = useState<'auto' | 'on' | 'off'>('auto');

  // Resizable & expandable layout heights (Sheet, Falling Notes Waterfall, Piano)
  const [sheetHeight, setSheetHeight] = useState<number>(182);
  const [waterfallHeight, setWaterfallHeight] = useState<number>(176);
  const [pianoHeight, setPianoHeight] = useState<number>(126);
  const [expandedPanel, setExpandedPanel] = useState<'sheet' | 'waterfall' | 'piano' | null>(null);
  const [metronomeSoundOn, setMetronomeSoundOn] = useState<boolean>(true);
  const [labelMode, setLabelMode] = useState<KeyLabelMode>('all');
  const [showFingering, setShowFingering] = useState<boolean>(true);
  const [rangeMode, setRangeMode] = useState<KeyboardRangeMode>('focused');
  const [loopEnabled, setLoopEnabled] = useState<boolean>(false);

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

  const pullFromSheet = useCallback(
    async (cfg: SyncConfig = syncConfigRef.current, localProgress: PracticeProgress = progress) => {
      if (!isSyncConfigured(cfg)) return;
      setSyncStatus('syncing');
      setSyncMessage('');
      try {
        const data = await pullProgressFromSheet(cfg);
        if (data.progress) {
          setProgress(data.progress);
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
          setCurrentStepIndex(0);
          stepIndexRef.current = 0;
          const beatsPerBar = curLesson.timeSignature[0];
          setCountInBeatsLeft(beatsPerBar);
          setCurrentBeat(-beatsPerBar);
          currentBeatRef.current = -beatsPerBar;
          setFeedbackBanner({
            text: `Rep complete! Starting again after a ${beatsPerBar}-beat count-in...`,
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
        if (curMode === 'wait') {
          setCurrentStepIndex(0);
          stepIndexRef.current = 0;
          setPerformances({});
          performancesRef.current = {};
          setWrongNoteCount(0);
          wrongCountRef.current = 0;
          chordBufferRef.current.clear();
          setFeedbackBanner({
            text: 'Rep complete! Looping right back to Step 1 — keep going!',
            tone: 'good',
          });
        } else {
          // Metronome or Adaptive loop restart with a full count-in bar
          setPerformances({});
          performancesRef.current = {};
          setWrongNoteCount(0);
          wrongCountRef.current = 0;
          setCurrentStepIndex(0);
          stepIndexRef.current = 0;
          const beatsPerBar = curLesson.timeSignature[0];
          setCountInBeatsLeft(beatsPerBar);
          setCurrentBeat(-beatsPerBar);
          currentBeatRef.current = -beatsPerBar;
          setFeedbackBanner({
            text: `Rep complete! Starting again after a ${beatsPerBar}-beat count-in...`,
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
          } else if (nextIdx >= curLesson.events.length) {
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
  }, [handleNoteOn, handleNoteOff]);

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
      const endBeat = lastEv ? lastEv.startBeat + lastEv.durationBeats + 0.5 : 16;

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

  const filteredLessons = useMemo(() => {
    return allLessons.filter((l) => {
      if (levelFilter !== 'All' && l.level !== levelFilter) return false;
      if (handFilter !== 'all' && l.hand !== handFilter) return false;
      return true;
    });
  }, [allLessons, levelFilter, handFilter]);

  const groupedLessons = useMemo(() => {
    const groups = new Map<string, Lesson[]>();
    filteredLessons.forEach((l) => {
      const list = groups.get(l.module) ?? [];
      list.push(l);
      groups.set(l.module, list);
    });
    return Array.from(groups.entries());
  }, [filteredLessons]);

  const currentLessonIndex = allLessons.findIndex((l) => l.id === lesson.id);
  const hasNextLesson = currentLessonIndex >= 0 && currentLessonIndex < allLessons.length - 1;
  const connectedDevice = midiDevices.find((d) => d.id === selectedDeviceId);
  const connectedOutput = outputDevices.find((d) => d.id === selectedOutputId && d.state === 'connected');

  const liveChord = useMemo(() => {
    if (activeNotes.size < 2) return null;
    return detectChordName(Array.from(activeNotes), Boolean(lesson.useFlats));
  }, [activeNotes, lesson.useFlats]);

  const showFallingNotes =
    activeSection === 'practice' &&
    mode !== 'freeplay' &&
    (notationView === 'both' || notationView === 'highway');

  const showMusicSheet =
    activeSection === 'practice' &&
    (mode === 'freeplay' || notationView === 'both' || notationView === 'sheet');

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
      {/* Top Bar */}
      <header
        style={{
          height: '42px',
          flexShrink: 0,
          padding: '0 12px',
          borderBottom: '1px solid var(--border-subtle)',
          background: 'rgba(12, 16, 24, 0.92)',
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
          <button
            onClick={() => setSidebarOpen((v) => !v)}
            title="Toggle Lesson & Drill Library"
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

          <div
            style={{ display: 'flex', alignItems: 'center', gap: '7px' }}
            title={`DIY Key Studio — MIDI Practice & Music Theory (${allLessons.length} Sessions)`}
          >
            <div
              style={{
                width: '26px',
                height: '26px',
                borderRadius: '7px',
                background: 'linear-gradient(135deg, #0284c7, #f59e0b)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#fff',
              }}
            >
              <GraduationCap size={15} />
            </div>
            <span style={{ fontSize: '14px', fontWeight: 800, letterSpacing: '-0.01em', whiteSpace: 'nowrap' }}>
              DIY Key Studio
            </span>
          </div>

          {/* Section Switcher: Practice & Songs vs Music Theory & Chords */}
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
              onClick={() => {
                stopAllOutgoingNotes();
                setActiveSection('practice');
              }}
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
              <Music size={13} />
              <span>Practice &amp; Songs</span>
            </button>
            <button
              onClick={() => {
                stopTimedSession();
                stopAllOutgoingNotes();
                setActiveSection('theory');
              }}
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
              <span>Theory, Chords &amp; Scales</span>
            </button>
          </div>
        </div>

        {/* Right Controls */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
          {/* Live session streak & reps pill */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: '4px 9px',
              borderRadius: '7px',
              background: 'var(--bg-panel)',
              border: '1px solid var(--border-subtle)',
              fontSize: '11.5px',
              color: 'var(--text-secondary)',
            }}
          >
            <span
              title="Consecutive notes/chords hit accurately without a wrong key or miss (resets on mistake)"
              style={{ display: 'flex', alignItems: 'center', gap: '3px', color: '#fbbf24', fontWeight: 700, cursor: 'help' }}
            >
              <Flame size={13} />
              Streak: {currentStreak}
            </span>
            <span style={{ opacity: 0.3 }}>|</span>
            <span
              title="Full repetitions of the current lesson or drill completed in this session"
              style={{ color: '#6ee7b7', fontWeight: 700, cursor: 'help' }}
            >
              Reps: {sessionReps}
            </span>
          </div>

          <button
            onClick={() => setAudioOutputMode((m) => (m === 'midi' ? 'synth' : 'midi'))}
            title="Switch Demo & screen key output between your MIDI keyboard speakers and the browser Web Synth"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
              padding: '4px 9px',
              borderRadius: '7px',
              border: '1px solid var(--border-strong)',
              background:
                audioOutputMode === 'midi' && connectedOutput
                  ? 'rgba(16, 185, 129, 0.14)'
                  : 'var(--bg-panel)',
              color:
                audioOutputMode === 'midi' && connectedOutput ? '#6ee7b7' : 'var(--text-primary)',
              fontSize: '11.5px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {audioOutputMode === 'midi' && connectedOutput ? <Volume2 size={13} /> : <VolumeX size={13} />}
            <span>
              {audioOutputMode === 'midi'
                ? connectedOutput
                  ? 'Sound: MIDI Out'
                  : 'Sound: Auto (Web)'
                : 'Sound: Web Synth'}
            </span>
          </button>

          <button
            onClick={() => setRangeMode((r) => (r === 'focused' ? 'full_61' : 'focused'))}
            title="Switch between full 61-key layout and zoomed lesson keys"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
              padding: '4px 9px',
              borderRadius: '7px',
              border: '1px solid var(--border-strong)',
              background: 'var(--bg-panel)',
              color: 'var(--text-primary)',
              fontSize: '11.5px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <Sliders size={13} color="#38bdf8" />
            <span>{rangeMode === 'full_61' ? '61 Keys (Full)' : 'Zoomed Keys'}</span>
          </button>

          <button
            onClick={() =>
              setLabelMode((m) => (m === 'all' ? 'c_only' : m === 'c_only' ? 'none' : 'all'))
            }
            title="Cycle key labels: All Notes -> C Notes Only -> Hidden"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
              padding: '4px 9px',
              borderRadius: '7px',
              border: '1px solid var(--border-strong)',
              background: 'var(--bg-panel)',
              color: 'var(--text-primary)',
              fontSize: '11.5px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <Eye size={13} color="#f59e0b" />
            <span>
              Labels: {labelMode === 'all' ? 'All' : labelMode === 'c_only' ? 'C Only' : 'Off'}
            </span>
          </button>

          <button
            onClick={() => setShowFingering((v) => !v)}
            title="Show or hide suggested piano finger numbers (1–5) on keys, falling notes, and sheet music"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
              padding: '4px 9px',
              borderRadius: '7px',
              border: `1px solid ${showFingering ? 'rgba(56, 189, 248, 0.5)' : 'var(--border-strong)'}`,
              background: showFingering ? 'rgba(56, 189, 248, 0.14)' : 'var(--bg-panel)',
              color: showFingering ? '#38bdf8' : 'var(--text-secondary)',
              fontSize: '11.5px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <span>Fingering: {showFingering ? 'ON' : 'OFF'}</span>
          </button>

          <button
            onClick={() => {
              setDraftUrl(syncConfig.url);
              setDraftUserId(syncConfig.userId || '');
              setDraftPassword('');
              setSyncMessage('');
              setSyncModalOpen(true);
            }}
            title="Google Sheets Sync & Practice History"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
              padding: '4px 9px',
              borderRadius: '7px',
              border: `1px solid ${isSyncConfigured(syncConfig) ? 'rgba(56, 189, 248, 0.5)' : 'var(--border-strong)'
                }`,
              background: isSyncConfigured(syncConfig)
                ? 'rgba(56, 189, 248, 0.14)'
                : 'var(--bg-panel)',
              color: isSyncConfigured(syncConfig) ? '#38bdf8' : 'var(--text-primary)',
              fontSize: '11.5px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <Cloud size={13} />
            <span>
              {syncStatus === 'syncing'
                ? 'Syncing...'
                : isSyncConfigured(syncConfig)
                  ? `Synced: ${syncConfig.userId}`
                  : 'Sync'}
            </span>
          </button>

          <button
            onClick={() => setMidiModalOpen(true)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
              padding: '4px 10px',
              borderRadius: '7px',
              border: `1px solid ${connectedDevice ? 'rgba(16, 185, 129, 0.5)' : 'rgba(245, 158, 11, 0.5)'
                }`,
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
                  ? 'MIDI: Use Chrome/Edge'
                  : 'Connect MIDI'}
            </span>
          </button>
        </div>
      </header>

      {/* Main Content Layout */}
      <div style={{ flex: 1, display: 'flex', minHeight: 0, overflow: 'hidden' }}>
        {/* Left Practice Library Sidebar */}
        {activeSection === 'practice' && sidebarOpen && (
          <aside
            style={{
              width: '300px',
              flexShrink: 0,
              minHeight: 0,
              overflowY: 'auto',
              borderRight: '1px solid var(--border-subtle)',
              background: 'rgba(15, 20, 24, 0.92)',
              backdropFilter: 'blur(8px)',
              display: 'flex',
              flexDirection: 'column',
              gap: '9px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#e2e8f0', fontSize: '12px', fontWeight: 700 }}>
                <BookOpen size={14} color="#38bdf8" />
                Practice Library
              </div>
              <span style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 600 }}>
                {filteredLessons.length} sessions
              </span>
            </div>

            {/* Add / Import Song + Open Folder */}
            <div style={{ display: 'flex', gap: '6px' }}>
              <button
                onClick={() => setAddSongOpen(true)}
                style={{
                  flex: 1,
                  padding: '9px 10px',
                  borderRadius: '9px',
                  border: '1px dashed rgba(56, 189, 248, 0.55)',
                  background: 'rgba(56, 189, 248, 0.09)',
                  color: '#7dd3fc',
                  fontSize: '12px',
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  cursor: 'pointer',
                }}
              >
                <Plus size={15} />
                <span>Add / Import Song</span>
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
                    padding: '9px 10px',
                    borderRadius: '9px',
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
                  {authUserEmail ? <LogOut size={15} /> : <LogIn size={15} />}
                </button>
              )}
            </div>

            {/* Quick Launch: Infinite Practice across 3 levels */}
            <div
              style={{
                padding: '9px 10px',
                borderRadius: '10px',
                border: mode === 'infinite' ? '1px solid rgba(56, 189, 248, 0.65)' : '1px solid var(--border-subtle)',
                background: mode === 'infinite' ? 'rgba(56, 189, 248, 0.12)' : 'var(--bg-panel)',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '11.5px', fontWeight: 700, color: '#f8fafc' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: '5px', color: '#38bdf8' }}>
                  <InfinityIcon size={14} />
                  Infinite Practice
                </span>
                <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>Endless Sight-Read</span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '4px' }}>
                {(['Beginner', 'Intermediate', 'Expert'] as const).map((lvl) => {
                  const isActive = mode === 'infinite' && infiniteLevel === lvl;
                  const c = LEVEL_COLORS[lvl];
                  return (
                    <button
                      key={lvl}
                      onClick={() => handleConfigureInfinite(lvl, infiniteHand, infinitePace)}
                      style={{
                        padding: '5px 4px',
                        borderRadius: '6px',
                        border: isActive ? `1px solid ${c.text}` : '1px solid var(--border-subtle)',
                        background: isActive ? c.bg : 'var(--bg-elevated)',
                        color: isActive ? c.text : 'var(--text-secondary)',
                        fontSize: '10.5px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {lvl === 'Intermediate' ? 'Interm.' : lvl}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Level Filter Tabs */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '3px', background: 'var(--bg-app)', padding: '4px', borderRadius: '9px', border: '1px solid var(--border-subtle)' }}>
              {(['All', 'Beginner', 'Intermediate', 'Expert', 'Imported'] as const).map((lvl) => {
                const active = levelFilter === lvl;
                return (
                  <button
                    key={lvl}
                    onClick={() => setLevelFilter(lvl)}
                    style={{
                      padding: '5px 2px',
                      borderRadius: '6px',
                      border: 'none',
                      background: active ? 'var(--bg-elevated)' : 'transparent',
                      color: active ? '#f8fafc' : 'var(--text-muted)',
                      fontSize: '10.5px',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {lvl === 'Beginner' ? 'Beg.' : lvl === 'Intermediate' ? 'Interm.' : lvl === 'Imported' ? 'Import' : lvl}
                  </button>
                );
              })}
            </div>

            {/* Hand Filter Tabs */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '4px', background: 'var(--bg-app)', padding: '4px', borderRadius: '9px', border: '1px solid var(--border-subtle)' }}>
              {(
                [
                  { id: 'all', label: 'All Hands' },
                  { id: 'right', label: 'Right' },
                  { id: 'left', label: 'Left' },
                  { id: 'both', label: '2 Hands' },
                ] as const
              ).map((h) => {
                const active = handFilter === h.id;
                return (
                  <button
                    key={h.id}
                    onClick={() => setHandFilter(h.id)}
                    style={{
                      padding: '5px 4px',
                      borderRadius: '6px',
                      border: 'none',
                      background: active ? 'rgba(167, 139, 250, 0.22)' : 'transparent',
                      color: active ? '#ddd6fe' : 'var(--text-muted)',
                      fontSize: '10.5px',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {h.label}
                  </button>
                );
              })}
            </div>

            {groupedLessons.map(([moduleName, moduleLessons]) => (
              <div key={moduleName} style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <div style={{ fontSize: '11px', fontWeight: 700, color: '#94a3b8', paddingLeft: '4px', marginTop: '4px' }}>
                  {moduleName}
                </div>
                {moduleLessons.map((item) => {
                  const active = item.id === lesson.id && mode !== 'freeplay';
                  const lvlStyle = LEVEL_COLORS[item.level];
                  return (
                    <button
                      key={item.id}
                      onClick={() => handleSelectLesson(item.id)}
                      style={{
                        textAlign: 'left',
                        padding: '9px 11px',
                        borderRadius: '10px',
                        border: active
                          ? '1px solid rgba(56, 189, 248, 0.6)'
                          : '1px solid var(--border-subtle)',
                        background: active ? 'rgba(56, 189, 248, 0.13)' : 'var(--bg-panel)',
                        color: 'var(--text-primary)',
                        cursor: 'pointer',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '4px',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '6px' }}>
                        <span style={{ fontSize: '12.5px', fontWeight: 700, lineHeight: 1.25 }}>
                          {item.title}
                        </span>
                        {item.level === 'Imported' && canManageSong(item) && (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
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
                                borderRadius: '5px',
                                color: '#7dd3fc',
                                background: 'rgba(56, 189, 248, 0.12)',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                cursor: 'pointer',
                              }}
                            >
                              <Pencil size={12} />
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
                                borderRadius: '5px',
                                color: '#fca5a5',
                                background: 'rgba(239, 68, 68, 0.12)',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                cursor: 'pointer',
                              }}
                            >
                              <Trash2 size={12} />
                            </span>
                          </span>
                        )}
                      </div>
                      <span style={{ fontSize: '11px', color: 'var(--text-secondary)', lineHeight: 1.3 }}>
                        {item.subtitle}
                      </span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '2px' }}>
                        <span
                          style={{
                            fontSize: '9.5px',
                            fontWeight: 700,
                            padding: '1px 6px',
                            borderRadius: '999px',
                            background: lvlStyle.bg,
                            color: lvlStyle.text,
                          }}
                        >
                          {item.level}
                        </span>
                        <span
                          style={{
                            fontSize: '9.5px',
                            fontWeight: 600,
                            padding: '1px 6px',
                            borderRadius: '999px',
                            background: 'rgba(148, 163, 184, 0.12)',
                            color: '#cbd5e1',
                          }}
                        >
                          {item.category}
                        </span>
                        <span
                          style={{
                            fontSize: '9.5px',
                            fontWeight: 700,
                            padding: '1px 6px',
                            borderRadius: '999px',
                            background:
                              item.hand === 'left'
                                ? 'rgba(167, 139, 250, 0.2)'
                                : item.hand === 'both'
                                  ? 'rgba(245, 158, 11, 0.18)'
                                  : 'rgba(56, 189, 248, 0.14)',
                            color:
                              item.hand === 'left'
                                ? '#ddd6fe'
                                : item.hand === 'both'
                                  ? '#fcd34d'
                                  : '#7dd3fc',
                          }}
                        >
                          {item.hand === 'left' ? 'LH' : item.hand === 'both' ? '2H' : 'RH'}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            ))}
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
              {/* Compact Lesson Header + Action Buttons */}
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                <div style={{ minWidth: 0, flex: '1 1 260px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'nowrap', minWidth: 0 }}>
                    <h1
                      title={mode === 'freeplay' ? 'Free Play & Chord Explorer' : `${lesson.title} — ${lesson.subtitle}`}
                      style={{
                        margin: 0,
                        fontSize: '15.5px',
                        fontWeight: 800,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {mode === 'freeplay' ? 'Free Play & Chord Explorer' : lesson.title}
                    </h1>
                    {mode !== 'freeplay' && (
                      <>
                        <span
                          style={{
                            fontSize: '10.5px',
                            fontWeight: 700,
                            padding: '1px 7px',
                            borderRadius: '999px',
                            background: LEVEL_COLORS[lesson.level].bg,
                            color: LEVEL_COLORS[lesson.level].text,
                            flexShrink: 0,
                          }}
                        >
                          {lesson.level}
                        </span>
                        <span
                          style={{
                            fontSize: '10.5px',
                            fontWeight: 600,
                            padding: '1px 7px',
                            borderRadius: '999px',
                            background: 'rgba(245, 158, 11, 0.14)',
                            color: '#fcd34d',
                            flexShrink: 0,
                          }}
                        >
                          {lesson.category} • {lesson.hand === 'both' ? 'Both Hands' : lesson.hand === 'left' ? 'Left Hand' : 'Right Hand'}
                        </span>
                        <span
                          style={{
                            fontSize: '11.5px',
                            color: 'var(--text-muted)',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          — {lesson.subtitle}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                {/* Practice Controls: Infinite Level/Pace, Hands, View, Loop, Start/Stop, Reset */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' }}>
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
                                padding: '4px 8px',
                                borderRadius: '6px',
                                border: 'none',
                                background: active ? LEVEL_COLORS[lvl].bg : 'transparent',
                                color: active ? LEVEL_COLORS[lvl].text : 'var(--text-secondary)',
                                fontSize: '11px',
                                fontWeight: 700,
                                cursor: 'pointer',
                              }}
                            >
                              {lvl === 'Intermediate' ? 'Interm.' : lvl}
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
                            { id: 'metronome', label: 'Beat Flow' },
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
                              padding: '4px 8px',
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
                              { id: 'both', label: 'Both Hands' },
                              { id: 'left', label: 'Left Only' },
                              { id: 'right', label: 'Right Only' },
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
                                  padding: '5px 8px',
                                  borderRadius: '6px',
                                  border: 'none',
                                  background: selectedHand ? 'rgba(167, 139, 250, 0.25)' : 'transparent',
                                  color: selectedHand ? '#ddd6fe' : 'var(--text-secondary)',
                                  fontSize: '11.5px',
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
                            { id: 'both', label: 'Sheet + Fall' },
                            { id: 'sheet', label: 'Sheet Only' },
                            { id: 'highway', label: 'Fall Only' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            onClick={() => setNotationView(opt.id)}
                            style={{
                              padding: '5px 9px',
                              borderRadius: '6px',
                              border: 'none',
                              background: notationView === opt.id ? 'var(--bg-elevated)' : 'transparent',
                              color: notationView === opt.id ? '#38bdf8' : 'var(--text-secondary)',
                              fontSize: '11.5px',
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>

                      {/* Loop Drill Toggle (hidden in Infinite since Infinite never ends) */}
                      {mode !== 'infinite' && (
                        <button
                          onClick={() => setLoopEnabled((v) => !v)}
                          title="Auto-repeat this drill with a count-in bar before every repeat"
                          style={{
                            padding: '5px 9px',
                            borderRadius: '7px',
                            border: `1px solid ${loopEnabled ? 'rgba(16, 185, 129, 0.55)' : 'var(--border-strong)'}`,
                            background: loopEnabled ? 'rgba(16, 185, 129, 0.16)' : 'var(--bg-panel)',
                            color: loopEnabled ? '#6ee7b7' : 'var(--text-secondary)',
                            fontWeight: 700,
                            fontSize: '11.5px',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '5px',
                            cursor: 'pointer',
                          }}
                        >
                          <Repeat size={13} />
                          <span>Loop: {loopEnabled ? 'ON' : 'OFF'}</span>
                        </button>
                      )}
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

              {/* 5 Practice Modes Strip (compact single-row pills) */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                {MODE_META.map((m) => {
                  const selected = mode === m.id;
                  return (
                    <button
                      key={m.id}
                      onClick={() => handleSelectMode(m.id)}
                      title={m.shortDesc}
                      style={{
                        flex: '1 1 120px',
                        padding: '4px 8px',
                        borderRadius: '7px',
                        border: selected
                          ? '1px solid rgba(56, 189, 248, 0.7)'
                          : '1px solid var(--border-subtle)',
                        background: selected ? 'rgba(56, 189, 248, 0.16)' : 'var(--bg-panel)',
                        color: selected ? '#f8fafc' : 'var(--text-secondary)',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '5px',
                      }}
                    >
                      <span style={{ display: 'inline-flex', color: selected ? '#38bdf8' : 'var(--text-muted)' }}>
                        {m.icon}
                      </span>
                      <span style={{ fontSize: '11px', fontWeight: 700, color: selected ? '#38bdf8' : 'var(--text-primary)', whiteSpace: 'nowrap' }}>
                        {m.label}
                      </span>
                    </button>
                  );
                })}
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
                      <button
                        onClick={() =>
                          setDemoSustainMode((m) => (m === 'auto' ? 'on' : m === 'on' ? 'off' : 'auto'))
                        }
                        title="Control sustain pedal during playback: Auto (uses MIDI CC64), Always ON (re-pedals per bar), or OFF"
                        style={{
                          padding: '3px 8px',
                          borderRadius: '6px',
                          border: `1px solid ${demoSustainMode === 'on'
                            ? 'rgba(16, 185, 129, 0.55)'
                            : demoSustainMode === 'auto'
                              ? 'rgba(56, 189, 248, 0.45)'
                              : 'var(--border-strong)'
                            }`,
                          background:
                            demoSustainMode === 'on'
                              ? 'rgba(16, 185, 129, 0.16)'
                              : demoSustainMode === 'auto'
                                ? 'rgba(56, 189, 248, 0.14)'
                                : 'var(--bg-elevated)',
                          color:
                            demoSustainMode === 'on'
                              ? '#6ee7b7'
                              : demoSustainMode === 'auto'
                                ? '#7dd3fc'
                                : 'var(--text-muted)',
                          fontSize: '10.5px',
                          fontWeight: 700,
                          cursor: 'pointer',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        Sustain: {demoSustainMode === 'auto' ? 'Auto' : demoSustainMode === 'on' ? 'ON' : 'OFF'}
                      </button>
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

              {/* Music Sheet (Grand Staff Score) + Vertical Slider */}
              {showMusicSheet && (
                <div>
                  <div style={{ display: 'flex', alignItems: 'stretch', gap: '8px' }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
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
                    </div>
                    <VerticalHeightSlider
                      label="Sheet"
                      value={effectiveSheetHeight}
                      min={125}
                      max={360}
                      accentColor="#38bdf8"
                      isExpanded={expandedPanel === 'sheet'}
                      onChange={handleSetSheetHeight}
                      onToggleExpand={() => toggleExpandPanel('sheet')}
                    />
                  </div>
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
                    borderRadius: '12px',
                    padding: '16px 20px',
                    display: 'flex',
                    flexWrap: 'wrap',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '12px',
                  }}
                >
                  <div>
                    <div style={{ fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-muted)', fontWeight: 700 }}>
                      Live Chord &amp; Note Detector
                    </div>
                    <div style={{ fontSize: '28px', fontWeight: 800, color: liveChord ? '#34d399' : '#38bdf8' }}>
                      {liveChord
                        ? liveChord
                        : activeNotes.size > 0
                          ? Array.from(activeNotes)
                            .sort((a, b) => a - b)
                            .map((n) => midiToNoteName(n, Boolean(lesson.useFlats)))
                            .join('  •  ')
                          : 'Play your MIDI Keyboard'}
                    </div>
                  </div>
                  <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)', maxWidth: '460px' }}>
                    Try pressing C4 + E4 + G4 for <strong>C Major</strong>, or D3 + F4 + A4 + C5 + E5 for{' '}
                    <strong>Dm9</strong>. Watch every note appear live on the Grand Staff above.
                  </div>
                </div>
              )}

              {/* Live Feedback Banner */}
              <div
                style={{
                  padding: '6px 12px',
                  borderRadius: '8px',
                  background: feedbackColors.bg,
                  border: `1px solid ${feedbackColors.border}`,
                  color: feedbackColors.text,
                  fontSize: '12px',
                  fontWeight: 600,
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '10px',
                  flexWrap: 'wrap',
                }}
              >
                <span>{feedbackBanner.text}</span>
                {mode !== 'freeplay' && targetNotes.length > 0 && (
                  <span style={{ fontSize: '12px', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                    Target:{' '}
                    <strong style={{ color: '#38bdf8' }}>
                      {targetNotes.map((n) => midiToNoteName(n, Boolean(lesson.useFlats))).join(' + ')}
                    </strong>
                    {showFingering && targetFingers && targetFingers.some((f) => f !== undefined) && (
                      <>
                        {' '}• Finger{' '}
                        <strong style={{ color: '#f8fafc' }}>
                          {targetFingers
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
                            })}
                        </strong>
                      </>
                    )}
                  </span>
                )}
              </div>
            </>
          )}

          {/* Falling Notes Waterfall + Interactive Piano Keyboard + Vertical Sliders */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
            {showFallingNotes && (
              <>
                <div style={{ display: 'flex', alignItems: 'stretch', gap: '8px' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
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
                  </div>
                  <VerticalHeightSlider
                    label="Fall"
                    value={effectiveWaterfallHeight}
                    min={110}
                    max={440}
                    accentColor="#a78bfa"
                    isExpanded={expandedPanel === 'waterfall'}
                    onChange={handleSetWaterfallHeight}
                    onToggleExpand={() => toggleExpandPanel('waterfall')}
                  />
                </div>
                <HorizontalSplitHandle
                  label="Falling Notes"
                  onDragDelta={(dy) => handleSetWaterfallHeight(effectiveWaterfallHeight + dy)}
                />
              </>
            )}

            <div style={{ display: 'flex', alignItems: 'stretch', gap: '8px' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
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
              </div>
              <VerticalHeightSlider
                label="Keys"
                value={effectivePianoHeight}
                min={88}
                max={240}
                accentColor="#10b981"
                isExpanded={expandedPanel === 'piano'}
                onChange={handleSetPianoHeight}
                onToggleExpand={() => toggleExpandPanel('piano')}
              />
            </div>
            <HorizontalSplitHandle
              label="Piano Keyboard"
              onDragDelta={(dy) => handleSetPianoHeight(effectivePianoHeight + dy)}
            />

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '10.5px', color: 'var(--text-muted)', padding: '2px 4px 0', flexWrap: 'wrap', gap: '6px' }}>
              <span>
                Finger guide: <strong>1</strong>=Thumb • <strong>2</strong>=Index • <strong>3</strong>=Middle • <strong>4</strong>=Ring • <strong>5</strong>=Pinky
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  onClick={() => toggleExpandPanel('piano')}
                  style={{
                    padding: '2px 7px',
                    borderRadius: '5px',
                    border: '1px solid var(--border-strong)',
                    background: expandedPanel === 'piano' ? 'rgba(16, 185, 129, 0.16)' : 'var(--bg-panel)',
                    color: expandedPanel === 'piano' ? '#6ee7b7' : 'var(--text-secondary)',
                    fontSize: '10px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {expandedPanel === 'piano' ? 'Restore Keys' : 'Expand Keys'}
                </button>
                {hasCustomLayoutSizes && (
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
                )}
                <span>
                  No MIDI cable handy? Click keys above or use QWERTY keys <strong>A–L</strong> (C4–D5) &amp; <strong>W E T Y U O P</strong> (sharps)
                </span>
              </div>
            </div>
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
