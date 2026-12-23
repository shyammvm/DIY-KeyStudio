export type Hand = 'right' | 'left' | 'both';

export type SkillLevel = 'Beginner' | 'Intermediate' | 'Expert';
export type LessonLevel = SkillLevel | 'Imported';

export type LessonCategory = 'Tutorial' | 'Practice Drill' | 'Repertoire';

export type FingerNumber = 1 | 2 | 3 | 4 | 5;

export type PracticeMode =
  | 'wait' // Pressing the right key(s) proceeds the lesson
  | 'metronome' // Steady metronome flow with beat & timing feedback
  | 'adaptive' // Tempo correction: live rush/drag coach + adaptive BPM
  | 'demo' // Listen & Watch playback
  | 'freeplay' // Free Play & Chord Explorer
  | 'infinite'; // Endless procedural sight-reading & flow across 3 levels

export type KeyLabelMode = 'all' | 'c_only' | 'none';

export type KeyboardRangeMode = 'full_61' | 'focused';

export type NotationViewMode = 'both' | 'sheet' | 'highway';

export type AudioOutputMode = 'midi' | 'synth';

export interface LessonNoteEvent {
  id: string;
  /** MIDI note numbers expected simultaneously (1 for single note, 2+ for chords) */
  notes: number[];
  /** Start beat relative to lesson start (0-indexed) */
  startBeat: number;
  /** Duration in beats (e.g. 1 = quarter, 2 = half, 4 = whole, 0.5 = eighth) */
  durationBeats: number;
  /** Suggested finger numbers matching `notes` array order */
  fingers?: (FingerNumber | undefined)[];
  hand: Hand;
  /** Optional beginner/technique hint for this specific step */
  hint?: string;
  /** Whether sustain pedal (CC64) was active for this event */
  sustain?: boolean;
}

export interface Lesson {
  id: string;
  level: LessonLevel;
  category: LessonCategory;
  module: string;
  title: string;
  subtitle: string;
  hand: Hand;
  timeSignature: [number, number];
  defaultBpm: number;
  minBpm: number;
  maxBpm: number;
  /** Recommended keyboard focus range [minMidi, maxMidi] */
  focusRange: [number, number];
  /** Use flat spelling (Bb, Eb) instead of sharps (A#, D#) on sheet music & labels */
  useFlats?: boolean;
  /** Optional relative path inside src/songs/ for folder-loaded songs */
  sourceRelPath?: string;
  /** Supabase song row ID for cloud-stored songs */
  cloudId?: string;
  /** Supabase Storage object path inside midi-songs bucket */
  storagePath?: string;
  /** Supabase Auth user ID of the uploader */
  ownerId?: string | null;
  tip: string;
  events: LessonNoteEvent[];
}

export interface MidiDeviceInfo {
  id: string;
  name: string;
  manufacturer: string;
  state: string;
  isCasio: boolean;
}

export interface MidiMessageEvent {
  type: 'noteon' | 'noteoff' | 'cc';
  note?: number;
  velocity: number;
  ccNumber?: number;
  ccValue?: number;
  channel: number;
  timestamp: number;
}

export type TimingVerdict = 'perfect' | 'early' | 'late' | 'missed' | 'wrong';

export interface EventPerformance {
  eventId: string;
  verdict: TimingVerdict;
  /** Negative = early (rushing), positive = late (dragging), in ms */
  offsetMs: number;
  playedNotes: number[];
}

export interface SessionSummary {
  lessonId: string;
  lessonTitle: string;
  mode: PracticeMode;
  totalEvents: number;
  hitEvents: number;
  perfectCount: number;
  earlyCount: number;
  lateCount: number;
  missedCount: number;
  wrongNoteCount: number;
  accuracyPercent: number;
  avgOffsetMs: number;
  startBpm: number;
  endBpm: number;
  tendency: 'steady' | 'rushing' | 'dragging';
}
