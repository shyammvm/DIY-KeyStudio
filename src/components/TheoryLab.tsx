import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  BookOpen,
  CheckCircle2,
  Ear,
  Flame,
  HelpCircle,
  Layers,
  Lightbulb,
  Music,
  Play,
  RefreshCw,
  Square,
  Target,
  TrendingUp,
} from 'lucide-react';
import {
  CIRCLE_OF_FIFTHS,
  CHORD_DEFINITIONS,
  DIATONIC_MAJOR_CHORDS,
  INTERVAL_DEFINITIONS,
  PROGRESSIONS,
  ROOT_NAMES_FLAT,
  ROOT_NAMES_SHARP,
  SCALE_DEFINITIONS,
} from '../data/theoryData';
import type { Lesson, LessonNoteEvent } from '../types/music';
import {
  detectChordName,
  isAccidental,
  midiToDiatonicStep,
  midiToNoteName,
} from '../utils/musicTheory';

export type TheoryTab =
  | 'basics'
  | 'chords'
  | 'scales'
  | 'intervals'
  | 'reading'
  | 'progressions';

interface TheoryLabProps {
  activeNotes: Set<number>;
  onPlayNote: (midi: number, velocity?: number) => void;
  onStopNote: (midi: number) => void;
  onStopAll: () => void;
  onTargetNotesChange: (notes: number[]) => void;
  onLaunchPracticeLesson: (lesson: Lesson) => void;
}

function buildInvertedChord(rootMidi: number, intervals: number[], inversion: number): number[] {
  const notes = intervals.map((iv) => rootMidi + iv);
  const inv = Math.min(inversion, Math.max(0, notes.length - 1));
  for (let i = 0; i < inv; i++) {
    notes[i] += 12;
  }
  return notes.sort((a, b) => a - b);
}

function MiniGrandStaff({
  notes,
  playedNotes,
  useFlats,
}: {
  notes: number[];
  playedNotes: number[];
  useFlats: boolean;
}) {
  const trebleSteps = [30, 32, 34, 36, 38];
  const bassSteps = [18, 20, 22, 24, 26];
  const stepPx = 5;
  const trebleE4Y = 66;
  const bassA3Y = 112;

  const getY = (midi: number) => {
    const step = midiToDiatonicStep(midi, useFlats);
    if (midi >= 60) {
      return { y: trebleE4Y - (step - 30) * stepPx, clef: 'treble' as const, step };
    }
    return { y: bassA3Y + (26 - step) * stepPx, clef: 'bass' as const, step };
  };

  const getLedgers = (step: number, clef: 'treble' | 'bass') => {
    const ys: number[] = [];
    if (clef === 'treble') {
      for (let s = 28; s >= step; s -= 2) ys.push(trebleE4Y - (s - 30) * stepPx);
      for (let s = 40; s <= step; s += 2) ys.push(trebleE4Y - (s - 30) * stepPx);
    } else {
      for (let s = 28; s <= step; s += 2) ys.push(bassA3Y + (26 - s) * stepPx);
      for (let s = 16; s >= step; s -= 2) ys.push(bassA3Y + (26 - s) * stepPx);
    }
    return ys;
  };

  const renderGroup = (list: number[], xBase: number, color: string, keyPrefix: string) => {
    const sorted = [...list].sort((a, b) => a - b);
    return sorted.map((midi, i) => {
      const { y, clef, step } = getY(midi);
      const ledgers = getLedgers(step, clef);
      const prev = i > 0 ? sorted[i - 1] : null;
      const sameClefPrev = prev !== null && (prev >= 60 ? 'treble' : 'bass') === clef;
      const offset =
        sameClefPrev &&
        prev !== null &&
        Math.abs(step - midiToDiatonicStep(prev, useFlats)) <= 1
          ? 12
          : 0;
      const cx = xBase + offset;

      return (
        <g key={`${keyPrefix}-${midi}`}>
          {ledgers.map((ly, li) => (
            <line key={li} x1={cx - 11} x2={cx + 11} y1={ly} y2={ly} stroke="#94a3b8" strokeWidth={1.2} />
          ))}
          {isAccidental(midi) && (
            <text x={cx - 15} y={y + 3.5} fill={color} fontSize="12" fontWeight="700">
              {useFlats ? '♭' : '♯'}
            </text>
          )}
          <ellipse
            cx={cx}
            cy={y}
            rx={6}
            ry={4.3}
            transform={`rotate(-18 ${cx} ${y})`}
            fill={color}
            stroke="#0f172a"
            strokeWidth={1}
          />
        </g>
      );
    });
  };

  return (
    <svg viewBox="0 0 240 165" style={{ width: '100%', maxWidth: '240px', height: '155px' }}>
      <line x1={12} y1={26} x2={12} y2={152} stroke="#64748b" strokeWidth={2.2} />
      {trebleSteps.map((s) => {
        const y = trebleE4Y - (s - 30) * stepPx;
        return <line key={`t-${s}`} x1={12} x2={228} y1={y} y2={y} stroke="rgba(148,163,184,0.35)" strokeWidth={1} />;
      })}
      {bassSteps.map((s) => {
        const y = bassA3Y + (26 - s) * stepPx;
        return <line key={`b-${s}`} x1={12} x2={228} y1={y} y2={y} stroke="rgba(148,163,184,0.35)" strokeWidth={1} />;
      })}
      <text x={16} y={61} fill="#cbd5e1" fontSize="38" fontFamily="serif">
        𝄞
      </text>
      <text x={17} y={143} fill="#94a3b8" fontSize="30" fontFamily="serif">
        𝄢
      </text>
      {renderGroup(notes, 108, '#38bdf8', 'target')}
      {renderGroup(playedNotes, 168, '#f59e0b', 'played')}
    </svg>
  );
}

function PlainEnglishBanner({
  title,
  body,
  analogy,
}: {
  title: string;
  body: string;
  analogy?: string;
}) {
  return (
    <div
      style={{
        background: 'linear-gradient(135deg, rgba(56, 189, 248, 0.1), rgba(245, 158, 11, 0.08))',
        border: '1px solid rgba(56, 189, 248, 0.28)',
        borderRadius: '12px',
        padding: '12px 15px',
        display: 'flex',
        flexDirection: 'column',
        gap: '4px',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '7px', fontSize: '13.5px', fontWeight: 800, color: '#7dd3fc' }}>
        <Lightbulb size={15} color="#fbbf24" />
        <span>{title}</span>
      </div>
      <div style={{ fontSize: '12.5px', color: 'var(--text-primary)', lineHeight: 1.5 }}>{body}</div>
      {analogy && (
        <div style={{ fontSize: '12px', color: '#fcd34d', marginTop: '2px' }}>
          <strong>Real-world connection:</strong> {analogy}
        </div>
      )}
    </div>
  );
}

export const TheoryLab: React.FC<TheoryLabProps> = ({
  activeNotes,
  onPlayNote,
  onStopNote,
  onStopAll,
  onTargetNotesChange,
  onLaunchPracticeLesson,
}) => {
  const [tab, setTab] = useState<TheoryTab>('basics');
  const [rootPc, setRootPc] = useState<number>(0); // 0 = C
  const [useFlats, setUseFlats] = useState<boolean>(false);
  const [chordId, setChordId] = useState<string>('major');
  const [inversion, setInversion] = useState<number>(0);
  const [scaleId, setScaleId] = useState<string>('major');
  const [progressionId, setProgressionId] = useState<string>('pop-1564');
  const [selectedCirclePc, setSelectedCirclePc] = useState<number>(0);
  const [isAutoPlaying, setIsAutoPlaying] = useState<boolean>(false);
  const [activeProgStep, setActiveProgStep] = useState<number | null>(null);
  const [basicsHighlightNotes, setBasicsHighlightNotes] = useState<number[]>([60, 64, 67]);
  const [basicsFeedback, setBasicsFeedback] = useState<string>(
    'Click any "Hear It" button below — watch the blue keys light up on your keyboard and try pressing them yourself!'
  );

  // Interactive Quiz / Practice States
  const [quizStreak, setQuizStreak] = useState<number>(0);
  const [quizFeedback, setQuizFeedback] = useState<string>('Play the target on your MIDI keyboard (or click keys below)!');
  const [intervalQuizMode, setIntervalQuizMode] = useState<'play' | 'ear'>('play');
  const [targetInterval, setTargetInterval] = useState(() => ({
    baseMidi: 60,
    semitones: 4,
  }));
  const [earGuessResult, setEarGuessResult] = useState<'idle' | 'correct' | 'wrong'>('idle');
  const [sightReadNote, setSightReadNote] = useState<number>(64);
  const [sightReadClef, setSightReadClef] = useState<'treble' | 'bass' | 'both'>('treble');

  const timersRef = useRef<number[]>([]);

  const clearScheduledPlayback = useCallback(() => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
    setIsAutoPlaying(false);
    setActiveProgStep(null);
    onStopAll();
  }, [onStopAll]);

  useEffect(() => {
    return () => clearScheduledPlayback();
  }, [clearScheduledPlayback]);

  const rootNames = useFlats ? ROOT_NAMES_FLAT : ROOT_NAMES_SHARP;
  const rootMidi = 60 + rootPc;

  const selectedChord = useMemo(
    () => CHORD_DEFINITIONS.find((c) => c.id === chordId) ?? CHORD_DEFINITIONS[0],
    [chordId]
  );

  const chordNotes = useMemo(
    () => buildInvertedChord(rootMidi, selectedChord.intervals, inversion),
    [rootMidi, selectedChord, inversion]
  );

  const selectedScale = useMemo(
    () => SCALE_DEFINITIONS.find((s) => s.id === scaleId) ?? SCALE_DEFINITIONS[0],
    [scaleId]
  );

  const scaleNotes = useMemo(
    () => [...selectedScale.intervals.map((iv) => rootMidi + iv), rootMidi + 12],
    [rootMidi, selectedScale]
  );

  const selectedProgression = useMemo(
    () => PROGRESSIONS.find((p) => p.id === progressionId) ?? PROGRESSIONS[0],
    [progressionId]
  );

  // Sync highlighted keys on the shared PianoKeyboard
  useEffect(() => {
    if (tab === 'basics') {
      onTargetNotesChange(basicsHighlightNotes);
    } else if (tab === 'chords') {
      onTargetNotesChange(chordNotes);
    } else if (tab === 'scales') {
      onTargetNotesChange(scaleNotes);
    } else if (tab === 'intervals') {
      onTargetNotesChange(intervalQuizMode === 'play' ? [targetInterval.baseMidi] : []);
    } else if (tab === 'reading') {
      onTargetNotesChange([]);
    } else if (tab === 'progressions') {
      if (activeProgStep !== null) {
        const step = selectedProgression.steps[activeProgStep];
        const qual = CHORD_DEFINITIONS.find((c) => c.id === step.qualityId) ?? CHORD_DEFINITIONS[0];
        const stepRoot = 48 + ((rootPc + step.offset) % 12);
        onTargetNotesChange([stepRoot, ...qual.intervals.map((iv) => 60 + ((rootPc + step.offset) % 12) + iv)]);
      } else {
        onTargetNotesChange([]);
      }
    }
  }, [
    tab,
    basicsHighlightNotes,
    chordNotes,
    scaleNotes,
    intervalQuizMode,
    targetInterval,
    activeProgStep,
    selectedProgression,
    rootPc,
    onTargetNotesChange,
  ]);

  const scheduleSequence = useCallback(
    (steps: Array<{ notes: number[]; durationMs: number; onStart?: () => void }>) => {
      clearScheduledPlayback();
      setIsAutoPlaying(true);

      let elapsed = 0;
      steps.forEach((step) => {
        const tStart = window.setTimeout(() => {
          step.onStart?.();
          step.notes.forEach((n) => onPlayNote(n, 90));
        }, elapsed);
        const tStop = window.setTimeout(() => {
          step.notes.forEach((n) => onStopNote(n));
        }, elapsed + Math.max(120, step.durationMs - 55));
        timersRef.current.push(tStart, tStop);
        elapsed += step.durationMs;
      });

      const tDone = window.setTimeout(() => {
        setIsAutoPlaying(false);
        setActiveProgStep(null);
      }, elapsed + 60);
      timersRef.current.push(tDone);
    },
    [clearScheduledPlayback, onPlayNote, onStopNote]
  );

  // Play helpers
  const handlePlayChord = (arpeggiate = false) => {
    if (!arpeggiate) {
      scheduleSequence([{ notes: chordNotes, durationMs: 1100 }]);
    } else {
      scheduleSequence([
        ...chordNotes.map((n) => ({ notes: [n], durationMs: 260 })),
        { notes: chordNotes, durationMs: 900 },
      ]);
    }
  };

  const handlePlayScale = () => {
    const upDown = [...scaleNotes, ...[...scaleNotes].slice(0, -1).reverse()];
    scheduleSequence(
      upDown.map((n, i) => ({
        notes: [n],
        durationMs: i === scaleNotes.length - 1 || i === upDown.length - 1 ? 520 : 280,
      }))
    );
  };

  const handlePlayInterval = (base: number, semitones: number, melodic = true) => {
    if (melodic) {
      scheduleSequence([
        { notes: [base], durationMs: 420 },
        { notes: [base + semitones], durationMs: 520 },
        { notes: [base, base + semitones], durationMs: 750 },
      ]);
    } else {
      scheduleSequence([{ notes: [base, base + semitones], durationMs: 900 }]);
    }
  };

  const handlePlayProgression = () => {
    const steps = selectedProgression.steps.map((step, idx) => {
      const qual = CHORD_DEFINITIONS.find((c) => c.id === step.qualityId) ?? CHORD_DEFINITIONS[0];
      const chordRootPc = (rootPc + step.offset) % 12;
      const bassNote = 48 + chordRootPc;
      const rhNotes = qual.intervals.map((iv) => 60 + chordRootPc + iv);
      return {
        notes: [bassNote, ...rhNotes],
        durationMs: 1100,
        onStart: () => setActiveProgStep(idx),
      };
    });
    scheduleSequence(steps);
  };

  // Practice Drill Launchers (sends dynamic Lesson into the main Trainer)
  const practiceSkipTrickChords = () => {
    const id = `basics-skip-${Date.now()}`;
    const events: LessonNoteEvent[] = [
      { id: `${id}-0`, notes: [60, 64, 67], startBeat: 0, durationBeats: 2, fingers: [1, 3, 5], hand: 'right', hint: 'C Major: C4 + E4 + G4 (skip D and F!)' },
      { id: `${id}-1`, notes: [62, 65, 69], startBeat: 2, durationBeats: 2, fingers: [1, 3, 5], hand: 'right', hint: 'Shift 1 white key right → D Minor (D4 + F4 + A4)' },
      { id: `${id}-2`, notes: [65, 69, 72], startBeat: 4, durationBeats: 2, fingers: [1, 3, 5], hand: 'right', hint: 'F Major: F4 + A4 + C5' },
      { id: `${id}-3`, notes: [67, 71, 74], startBeat: 6, durationBeats: 2, fingers: [1, 3, 5], hand: 'right', hint: 'G Major: G4 + B4 + D5' },
      { id: `${id}-4`, notes: [60, 64, 67], startBeat: 8, durationBeats: 4, fingers: [1, 3, 5], hand: 'right', hint: 'Back home to C Major!' },
    ];
    onLaunchPracticeLesson({
      id,
      level: 'Beginner',
      category: 'Practice Drill',
      module: 'Theory Practice',
      title: 'The Skip-a-Key Chord Drill (C → Dm → F → G → C)',
      subtitle: 'Use the exact same 1-3-5 hand claw shape to play 4 real chords',
      hand: 'right',
      timeSignature: [4, 4],
      defaultBpm: 60,
      minBpm: 40,
      maxBpm: 110,
      focusRange: [57, 76],
      tip: 'Freeze your fingers in a 1-3-5 claw (thumb, middle, pinky) and slide your whole hand up and down the white keys!',
      events,
    });
  };

  const practiceOctavesFinder = () => {
    const id = `basics-oct-${Date.now()}`;
    const events: LessonNoteEvent[] = [
      { id: `${id}-0`, notes: [48], startBeat: 0, durationBeats: 1, hand: 'left', hint: 'Find C3 (left of the 2 black keys)' },
      { id: `${id}-1`, notes: [60], startBeat: 1, durationBeats: 1, hand: 'right', hint: 'Jump 12 keys up to Middle C (C4)' },
      { id: `${id}-2`, notes: [72], startBeat: 2, durationBeats: 1, hand: 'right', hint: 'Jump 12 keys up to High C (C5)' },
      { id: `${id}-3`, notes: [60], startBeat: 3, durationBeats: 1, hand: 'right', hint: 'Back to Middle C (C4)' },
      { id: `${id}-4`, notes: [48, 60], startBeat: 4, durationBeats: 2, hand: 'both', hint: 'Play C3 + C4 together (an Octave!)' },
      { id: `${id}-5`, notes: [60, 72], startBeat: 6, durationBeats: 2, hand: 'right', hint: 'Play C4 + C5 together!' },
    ];
    onLaunchPracticeLesson({
      id,
      level: 'Beginner',
      category: 'Practice Drill',
      module: 'Theory Practice',
      title: 'Octave Explorer: Finding Every C',
      subtitle: 'Train your eyes to spot the 2-black-key landmark across the keyboard',
      hand: 'both',
      timeSignature: [4, 4],
      defaultBpm: 60,
      minBpm: 40,
      maxBpm: 110,
      focusRange: [45, 76],
      tip: 'Every C sits immediately to the left of a group of 2 black keys. Same note, higher or lower floor!',
      events,
    });
  };

  const practiceCurrentChordInversions = () => {
    const id = `theory-chord-${Date.now()}`;
    const inv0 = buildInvertedChord(rootMidi, selectedChord.intervals, 0);
    const inv1 = buildInvertedChord(rootMidi, selectedChord.intervals, 1);
    const inv2 = buildInvertedChord(rootMidi, selectedChord.intervals, 2);
    const label = `${rootNames[rootPc]}${selectedChord.symbolSuffix}`;

    const events: LessonNoteEvent[] = [
      { id: `${id}-0`, notes: inv0, startBeat: 0, durationBeats: 2, hand: 'right', hint: `${label} Root Position` },
      { id: `${id}-1`, notes: inv1, startBeat: 2, durationBeats: 2, hand: 'right', hint: `${label} 1st Inversion (bottom note flipped to top)` },
      { id: `${id}-2`, notes: inv2, startBeat: 4, durationBeats: 2, hand: 'right', hint: `${label} 2nd Inversion` },
      { id: `${id}-3`, notes: inv1, startBeat: 6, durationBeats: 2, hand: 'right', hint: `Back to 1st Inversion` },
      { id: `${id}-4`, notes: inv0, startBeat: 8, durationBeats: 4, hand: 'right', hint: `Home to Root Position` },
    ];

    onLaunchPracticeLesson({
      id,
      level: 'Intermediate',
      category: 'Practice Drill',
      module: 'Theory Practice',
      title: `${label} Chord & Inversions Drill`,
      subtitle: `Practice flipping ${label} smoothly without jumping`,
      hand: 'right',
      timeSignature: [4, 4],
      defaultBpm: 65,
      minBpm: 40,
      maxBpm: 120,
      focusRange: [Math.max(36, Math.min(...inv0) - 3), Math.min(96, Math.max(...inv2) + 3)],
      useFlats,
      tip: `Inversions rearrange the exact same notes (${selectedChord.formula}) so your hand glides smoothly instead of leaping.`,
      events,
    });
  };

  const practiceCurrentScale = () => {
    const id = `theory-scale-${Date.now()}`;
    const upDown = [...scaleNotes, ...[...scaleNotes].slice(0, -1).reverse()];
    let b = 0;
    const events: LessonNoteEvent[] = upDown.map((n, idx) => {
      const dur = idx === scaleNotes.length - 1 || idx === upDown.length - 1 ? 2 : 1;
      const ev: LessonNoteEvent = {
        id: `${id}-${idx}`,
        notes: [n],
        startBeat: b,
        durationBeats: dur,
        hand: 'right',
      };
      b += dur;
      return ev;
    });

    onLaunchPracticeLesson({
      id,
      level: scaleId === 'major' && rootPc === 0 ? 'Beginner' : 'Intermediate',
      category: 'Practice Drill',
      module: 'Theory Practice',
      title: `${rootNames[rootPc]} ${selectedScale.name} Scale`,
      subtitle: `Step pattern: ${selectedScale.stepPattern}`,
      hand: 'right',
      timeSignature: [4, 4],
      defaultBpm: 76,
      minBpm: 40,
      maxBpm: 150,
      focusRange: [Math.max(36, rootMidi - 3), Math.min(96, rootMidi + 15)],
      useFlats,
      tip: selectedScale.tip,
      events,
    });
  };

  const practiceCurrentProgression = () => {
    const id = `theory-prog-${Date.now()}`;
    const events: LessonNoteEvent[] = [];
    let beat = 0;
    selectedProgression.steps.forEach((step, idx) => {
      const qual = CHORD_DEFINITIONS.find((c) => c.id === step.qualityId) ?? CHORD_DEFINITIONS[0];
      const chordRootPc = (rootPc + step.offset) % 12;
      const bass = 48 + chordRootPc;
      const rh = qual.intervals.map((iv) => 60 + chordRootPc + iv);
      const chordLabel = `${rootNames[chordRootPc]}${qual.symbolSuffix}`;
      events.push({
        id: `${id}-${idx}-a`,
        notes: [bass, ...rh],
        startBeat: beat,
        durationBeats: 2,
        hand: 'both',
        hint: `${step.degreeLabel} (${chordLabel})`,
      });
      events.push({
        id: `${id}-${idx}-b`,
        notes: [bass, ...rh],
        startBeat: beat + 2,
        durationBeats: 2,
        hand: 'both',
        hint: `${step.degreeLabel} (${chordLabel})`,
      });
      beat += 4;
    });

    const allN = events.flatMap((e) => e.notes);
    onLaunchPracticeLesson({
      id,
      level: 'Intermediate',
      category: 'Practice Drill',
      module: 'Theory Practice',
      title: `${selectedProgression.name} in ${rootNames[rootPc]}`,
      subtitle: selectedProgression.vibe,
      hand: 'both',
      timeSignature: [4, 4],
      defaultBpm: 72,
      minBpm: 45,
      maxBpm: 130,
      focusRange: [Math.max(36, Math.min(...allN) - 2), Math.min(96, Math.max(...allN) + 2)],
      useFlats,
      tip: 'Left hand plays the single bass root note; Right hand plays the chord!',
      events,
    });
  };

  const nextIntervalChallenge = useCallback(() => {
    const roots = [60, 62, 64, 65, 67, 69];
    const baseMidi = roots[Math.floor(Math.random() * roots.length)];
    const iv = INTERVAL_DEFINITIONS[Math.floor(Math.random() * INTERVAL_DEFINITIONS.length)];
    setTargetInterval({ baseMidi, semitones: iv.semitones });
    setEarGuessResult('idle');
    setQuizFeedback(
      intervalQuizMode === 'play'
        ? `Play ${midiToNoteName(baseMidi, useFlats)} + a ${iv.name} above it (${iv.semitones} keys right = ${midiToNoteName(baseMidi + iv.semitones, useFlats)})!`
        : 'Click "Hear Mystery Interval" then pick the interval below!'
    );
    if (intervalQuizMode === 'ear') {
      handlePlayInterval(baseMidi, iv.semitones, true);
    }
  }, [intervalQuizMode, useFlats]);

  const nextSightReadNote = useCallback(() => {
    const pool =
      sightReadClef === 'treble'
        ? [60, 62, 64, 65, 67, 69, 71, 72, 74, 76, 77, 79]
        : sightReadClef === 'bass'
          ? [48, 50, 52, 53, 55, 57, 59, 60]
          : [48, 50, 52, 53, 55, 57, 59, 60, 62, 64, 65, 67, 69, 71, 72, 74, 76];
    let candidate = pool[Math.floor(Math.random() * pool.length)];
    if (candidate === sightReadNote) {
      candidate = pool[(pool.indexOf(candidate) + 1) % pool.length];
    }
    setSightReadNote(candidate);
  }, [sightReadClef, sightReadNote]);

  // Live MIDI detection for Theory Lab quizzes
  useEffect(() => {
    if (activeNotes.size === 0) return;

    if (tab === 'intervals' && intervalQuizMode === 'play') {
      const targetUpper = targetInterval.baseMidi + targetInterval.semitones;
      if (activeNotes.has(targetUpper)) {
        setQuizStreak((s) => s + 1);
        setQuizFeedback(
          `Nice! ${midiToNoteName(targetInterval.baseMidi, useFlats)} → ${midiToNoteName(targetUpper, useFlats)} is a ${INTERVAL_DEFINITIONS.find((x) => x.semitones === targetInterval.semitones)?.name}!`
        );
        const timer = window.setTimeout(() => nextIntervalChallenge(), 650);
        return () => window.clearTimeout(timer);
      }
    }

    if (tab === 'reading') {
      if (activeNotes.has(sightReadNote)) {
        setQuizStreak((s) => s + 1);
        nextSightReadNote();
      }
    }
  }, [
    activeNotes,
    tab,
    intervalQuizMode,
    targetInterval,
    sightReadNote,
    useFlats,
    nextIntervalChallenge,
    nextSightReadNote,
  ]);

  const activeNotesArr = useMemo(() => Array.from(activeNotes).sort((a, b) => a - b), [activeNotes]);
  const liveDetectedChord = useMemo(() => detectChordName(activeNotesArr, useFlats), [activeNotesArr, useFlats]);

  const chordMatched = useMemo(() => {
    if (tab !== 'chords') return false;
    return chordNotes.every((n) => activeNotes.has(n)) && activeNotes.size === chordNotes.length;
  }, [tab, chordNotes, activeNotes]);

  const currentCircleInfo =
    CIRCLE_OF_FIFTHS.find((c) => c.pitchClass === selectedCirclePc) ?? CIRCLE_OF_FIFTHS[0];

  const tabItems: Array<{ id: TheoryTab; label: string; icon: React.ReactNode }> = [
    { id: 'basics', label: 'Start Here: Plain-English Basics', icon: <HelpCircle size={15} /> },
    { id: 'chords', label: 'Chords & Inversions', icon: <Layers size={15} /> },
    { id: 'scales', label: 'Scales & Keys', icon: <TrendingUp size={15} /> },
    { id: 'intervals', label: 'Intervals & Ear Quiz', icon: <Ear size={15} /> },
    { id: 'reading', label: 'Read Sheet Music', icon: <BookOpen size={15} /> },
    { id: 'progressions', label: 'Songs & Circle of 5ths', icon: <Music size={15} /> },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {/* Theory Sub-navigation */}
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          {tabItems.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => {
                  clearScheduledPlayback();
                  setTab(t.id);
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '8px 12px',
                  borderRadius: '9px',
                  border: active
                    ? '1px solid rgba(56, 189, 248, 0.7)'
                    : '1px solid var(--border-subtle)',
                  background: active ? 'rgba(56, 189, 248, 0.15)' : 'var(--bg-panel)',
                  color: active ? '#7dd3fc' : 'var(--text-secondary)',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {t.icon}
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          {tab !== 'basics' && (
            <button
              onClick={() => setUseFlats((v) => !v)}
              style={{
                padding: '6px 10px',
                borderRadius: '8px',
                border: '1px solid var(--border-strong)',
                background: 'var(--bg-panel)',
                color: 'var(--text-secondary)',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Spelling: {useFlats ? 'Flats (♭)' : 'Sharps (♯)'}
            </button>
          )}

          {isAutoPlaying && (
            <button
              onClick={clearScheduledPlayback}
              style={{
                padding: '6px 11px',
                borderRadius: '8px',
                border: 'none',
                background: '#e11d48',
                color: '#fff',
                fontSize: '12px',
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                cursor: 'pointer',
              }}
            >
              <Square size={12} fill="currentColor" />
              Stop Sound
            </button>
          )}
        </div>
      </div>

      {/* =====================================================================
          TAB 0: START HERE — MUSIC THEORY IN PLAIN ENGLISH
         ===================================================================== */}
      {tab === 'basics' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <PlainEnglishBanner
            title="You don't need complicated jargon to understand music!"
            body="Music theory is just a small set of simple patterns that explain why certain keys sound happy, sad, tense, or finished together. Click any card's Hear It button below to listen through your keyboard and watch the exact keys light up."
            analogy="Think of music theory like cooking: once you know why salt, sweet, and sour balance each other, you can invent your own meals instead of memorizing every recipe."
          />

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))', gap: '12px' }}>
            {/* Card 1: Why the 2 & 3 Black Keys Pattern + Octaves */}
            <div style={{ background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)', borderRadius: '12px', padding: '14px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ fontSize: '14.5px', fontWeight: 800, color: '#38bdf8' }}>
                1. Why Black Keys Come in Groups of 2 &amp; 3 (Octaves)
              </div>
              <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                A piano only has <strong>7 letter names (A–B–C–D–E–F–G)</strong> that repeat over and over. The 2-and-3 black key pattern is your visual map! Every white key just left of a 2-black-key pair is <strong>C</strong>. Climb 12 keys (7 white + 5 black) and you land on the exact same note, just higher—called an <strong>Octave</strong>.
              </div>
              <div style={{ fontSize: '12px', color: '#fcd34d' }}>
                <strong>Real life:</strong> Like an apartment building where Room C on Floor 3, Floor 4, and Floor 5 are stacked directly above each other—or an adult and a child singing the same word at different pitches.
              </div>
              <div style={{ display: 'flex', gap: '7px', flexWrap: 'wrap', marginTop: 'auto', paddingTop: '4px' }}>
                <button
                  onClick={() => {
                    setBasicsHighlightNotes([48, 60, 72]);
                    setBasicsFeedback('Listen: C3 → C4 → C5. Same letter "C", three different heights (octaves)!');
                    scheduleSequence([
                      { notes: [48], durationMs: 480 },
                      { notes: [60], durationMs: 480 },
                      { notes: [72], durationMs: 650 },
                      { notes: [48, 60, 72], durationMs: 900 },
                    ]);
                  }}
                  style={{ padding: '7px 11px', borderRadius: '7px', border: 'none', background: '#0284c7', color: '#fff', fontSize: '12px', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '5px' }}
                >
                  <Play size={13} fill="currentColor" /> Hear C3 → C4 → C5
                </button>
                <button
                  onClick={practiceOctavesFinder}
                  style={{ padding: '7px 11px', borderRadius: '7px', border: 'none', background: '#10b981', color: '#052e16', fontSize: '12px', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '5px' }}
                >
                  <Target size={13} /> Practice Finding Cs
                </button>
              </div>
            </div>

            {/* Card 2: Half Steps vs Whole Steps */}
            <div style={{ background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)', borderRadius: '12px', padding: '14px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ fontSize: '14.5px', fontWeight: 800, color: '#38bdf8' }}>
                2. Half Steps &amp; Whole Steps (Music&apos;s Measuring Tape)
              </div>
              <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                To measure distance on a piano, we count <strong>keys</strong> (including black keys!):<br />
                • <strong>Half Step (1 key):</strong> Moving to the very next key touching it (e.g. <code>E → F</code> or <code>C → C♯</code>).<br />
                • <strong>Whole Step (2 keys):</strong> Skipping one key in between (e.g. <code>C → D</code> skips <code>C♯</code>).
              </div>
              <div style={{ fontSize: '12px', color: '#fcd34d' }}>
                <strong>Real life:</strong> Half step = walking 1 stair at a time (sounds tense, like the <em>Jaws</em> shark theme!). Whole step = taking stairs two at a time (sounds smooth and open).
              </div>
              <div style={{ display: 'flex', gap: '7px', flexWrap: 'wrap', marginTop: 'auto', paddingTop: '4px' }}>
                <button
                  onClick={() => {
                    setBasicsHighlightNotes([64, 65]);
                    setBasicsFeedback('Half step (E4 → F4): Notice the tense "Jaws" shark sound when two keys touch directly!');
                    scheduleSequence([
                      { notes: [64], durationMs: 420 },
                      { notes: [65], durationMs: 420 },
                      { notes: [64], durationMs: 360 },
                      { notes: [65], durationMs: 360 },
                      { notes: [64], durationMs: 260 },
                      { notes: [65], durationMs: 550 },
                    ]);
                  }}
                  style={{ padding: '7px 11px', borderRadius: '7px', border: 'none', background: '#0284c7', color: '#fff', fontSize: '12px', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '5px' }}
                >
                  <Play size={13} fill="currentColor" /> Hear Half Step (Jaws!)
                </button>
                <button
                  onClick={() => {
                    setBasicsHighlightNotes([60, 62, 64]);
                    setBasicsFeedback('Whole steps (C4 → D4 → E4): Each jump skips 1 black key in between, sounding smooth and bright.');
                    scheduleSequence([
                      { notes: [60], durationMs: 420 },
                      { notes: [62], durationMs: 420 },
                      { notes: [64], durationMs: 650 },
                    ]);
                  }}
                  style={{ padding: '7px 11px', borderRadius: '7px', border: '1px solid var(--border-strong)', background: 'var(--bg-elevated)', color: 'var(--text-primary)', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                >
                  Hear Whole Steps
                </button>
              </div>
            </div>

            {/* Card 3: Scales (Mood Palettes) */}
            <div style={{ background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)', borderRadius: '12px', padding: '14px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ fontSize: '14.5px', fontWeight: 800, color: '#38bdf8' }}>
                3. What Is a Scale? (A Song&apos;s Color Palette)
              </div>
              <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                A <strong>Scale</strong> is simply the team of ~7 keys a song agrees to use so nothing clashes. Changing which step distances you pick changes the emotion:<br />
                • <strong>Major Scale:</strong> Sounds sunny, triumphant (<em>Do–Re–Mi</em>).<br />
                • <strong>Minor Scale:</strong> Sounds moody, emotional, or dramatic.
              </div>
              <div style={{ fontSize: '12px', color: '#fcd34d' }}>
                <strong>Real life:</strong> Just like movies use warm golden lighting for happy flashbacks and cool blue lighting for sad scenes—scales set the emotional lighting of a song.
              </div>
              <div style={{ display: 'flex', gap: '7px', flexWrap: 'wrap', marginTop: 'auto', paddingTop: '4px' }}>
                <button
                  onClick={() => {
                    const cMaj = [60, 62, 64, 65, 67, 69, 71, 72];
                    setBasicsHighlightNotes(cMaj);
                    setBasicsFeedback('C Major Scale (all white keys from C4 to C5) — bright, happy, "Do-Re-Mi"!');
                    scheduleSequence(cMaj.map((n) => ({ notes: [n], durationMs: 280 })));
                  }}
                  style={{ padding: '7px 11px', borderRadius: '7px', border: 'none', background: '#0284c7', color: '#fff', fontSize: '12px', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '5px' }}
                >
                  <Play size={13} fill="currentColor" /> Hear Happy (Major)
                </button>
                <button
                  onClick={() => {
                    const aMin = [57, 59, 60, 62, 64, 65, 67, 69];
                    setBasicsHighlightNotes(aMin);
                    setBasicsFeedback('A Minor Scale (still all white keys, just starting on A!) — moody and cinematic!');
                    scheduleSequence(aMin.map((n) => ({ notes: [n], durationMs: 280 })));
                  }}
                  style={{ padding: '7px 11px', borderRadius: '7px', border: '1px solid var(--border-strong)', background: 'var(--bg-elevated)', color: 'var(--text-primary)', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                >
                  Hear Moody (Minor)
                </button>
              </div>
            </div>

            {/* Card 4: Chords (The Skip-a-Key Trick) */}
            <div style={{ background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)', borderRadius: '12px', padding: '14px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ fontSize: '14.5px', fontWeight: 800, color: '#38bdf8' }}>
                4. What Is a Chord? (The &ldquo;Skip-a-Key&rdquo; Trick)
              </div>
              <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                Playing 1 note is a melody (a solo singer). Playing <strong>3+ notes together</strong> is a <strong>Chord</strong> (a full backup band!). Try this instant magic trick on your keyboard: press <strong>C4</strong>, skip a white key, press <strong>E4</strong>, skip a white key, press <strong>G4</strong>. That&apos;s a <strong>C Major chord</strong>!
              </div>
              <div style={{ fontSize: '12px', color: '#fcd34d' }}>
                <strong>Real life:</strong> Slide that exact frozen 1–3–5 finger claw one white key to the right and you instantly get <strong>D Minor</strong>, then <strong>E Minor</strong>, then <strong>F Major</strong>!
              </div>
              <div style={{ display: 'flex', gap: '7px', flexWrap: 'wrap', marginTop: 'auto', paddingTop: '4px' }}>
                <button
                  onClick={() => {
                    setBasicsHighlightNotes([60, 64, 67]);
                    setBasicsFeedback('C Major (C4+E4+G4) → D Minor (D4+F4+A4) → F Major → G Major: same skip-a-key hand shape!');
                    scheduleSequence([
                      { notes: [60, 64, 67], durationMs: 750 },
                      { notes: [62, 65, 69], durationMs: 750 },
                      { notes: [65, 69, 72], durationMs: 750 },
                      { notes: [67, 71, 74], durationMs: 750 },
                      { notes: [60, 64, 67], durationMs: 1000 },
                    ]);
                  }}
                  style={{ padding: '7px 11px', borderRadius: '7px', border: 'none', background: '#0284c7', color: '#fff', fontSize: '12px', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '5px' }}
                >
                  <Play size={13} fill="currentColor" /> Hear Skip-a-Key Chords
                </button>
                <button
                  onClick={practiceSkipTrickChords}
                  style={{ padding: '7px 11px', borderRadius: '7px', border: 'none', background: '#10b981', color: '#052e16', fontSize: '12px', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '5px' }}
                >
                  <Target size={13} /> Practice These Chords
                </button>
              </div>
            </div>

            {/* Card 5: Tension & Release (Why Songs Move) */}
            <div style={{ background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)', borderRadius: '12px', padding: '14px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ fontSize: '14.5px', fontWeight: 800, color: '#38bdf8' }}>
                5. Tension &amp; Home (Why Chords Tell a Story)
              </div>
              <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                Every good song takes you on a trip away from <strong>Home (the I chord, e.g. C)</strong>, builds suspense on a <strong>Tension chord (the V7 chord, e.g. G7)</strong>, and then brings you safely back <strong>Home</strong>.
              </div>
              <div style={{ fontSize: '12px', color: '#fcd34d' }}>
                <strong>Real life:</strong> Stopping on G7 feels like someone saying &ldquo;Wait until I tell you what happened...&rdquo; and leaving the room. Playing C feels like finishing the punchline!
              </div>
              <div style={{ display: 'flex', gap: '7px', flexWrap: 'wrap', marginTop: 'auto', paddingTop: '4px' }}>
                <button
                  onClick={() => {
                    setBasicsHighlightNotes([55, 65, 67, 71]);
                    setBasicsFeedback('Hear that cliffhanger on G7? Your brain wants it to resolve back to C Major!');
                    scheduleSequence([
                      { notes: [48, 60, 64, 67], durationMs: 650 },
                      { notes: [53, 65, 69, 72], durationMs: 650 },
                      { notes: [55, 65, 67, 71], durationMs: 1400 },
                    ]);
                  }}
                  style={{ padding: '7px 11px', borderRadius: '7px', border: '1px solid rgba(245,158,11,0.5)', background: 'rgba(245,158,11,0.16)', color: '#fcd34d', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                >
                  Hear Suspense (Cliffhanger)
                </button>
                <button
                  onClick={() => {
                    setBasicsHighlightNotes([48, 60, 64, 67]);
                    setBasicsFeedback('Ahhh — Home! Landing on C Major after G7 resolves all the tension.');
                    scheduleSequence([
                      { notes: [55, 65, 67, 71], durationMs: 750 },
                      { notes: [48, 60, 64, 67], durationMs: 1200 },
                    ]);
                  }}
                  style={{ padding: '7px 11px', borderRadius: '7px', border: 'none', background: '#0284c7', color: '#fff', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                >
                  Resolve Home (G7 → C)
                </button>
              </div>
            </div>

            {/* Card 6: Rhythm, Beats & BPM */}
            <div style={{ background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)', borderRadius: '12px', padding: '14px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ fontSize: '14.5px', fontWeight: 800, color: '#38bdf8' }}>
                6. Rhythm, BPM &amp; Time Signatures (The Heartbeat)
              </div>
              <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                • <strong>BPM (Beats Per Minute):</strong> Simply how fast the beat ticks (60 BPM = once per second; 120 BPM = twice per second).<br />
                • <strong>4/4 Time:</strong> Count <em>1-2-3-4</em> (almost all pop, rock, and marches).<br />
                • <strong>3/4 Time:</strong> Count <em>1-2-3</em> (a swaying waltz, like <em>Happy Birthday</em>).
              </div>
              <div style={{ fontSize: '12px', color: '#fcd34d' }}>
                <strong>Real life:</strong> Walk left-right-left-right = 4/4 feel. Swaying side-to-side at a wedding dance (1-2-3, 1-2-3) = 3/4 waltz!
              </div>
              <div style={{ display: 'flex', gap: '7px', flexWrap: 'wrap', marginTop: 'auto', paddingTop: '4px' }}>
                <button
                  onClick={() => {
                    setBasicsHighlightNotes([48, 60, 64, 67]);
                    setBasicsFeedback('4/4 Groove: STRONG-2-3-4 (Oom-pah-pah-pah) — steady walking beat!');
                    scheduleSequence([
                      { notes: [48, 60, 64, 67], durationMs: 480 },
                      { notes: [60, 64, 67], durationMs: 480 },
                      { notes: [60, 64, 67], durationMs: 480 },
                      { notes: [60, 64, 67], durationMs: 480 },
                      { notes: [48, 60, 64, 67], durationMs: 680 },
                    ]);
                  }}
                  style={{ padding: '7px 11px', borderRadius: '7px', border: 'none', background: '#0284c7', color: '#fff', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                >
                  Hear 4/4 Beat
                </button>
                <button
                  onClick={() => {
                    setBasicsHighlightNotes([48, 60, 64, 67]);
                    setBasicsFeedback('3/4 Waltz: ONE-two-three, ONE-two-three (like a spinning dance)!');
                    scheduleSequence([
                      { notes: [48], durationMs: 450 },
                      { notes: [64, 67], durationMs: 450 },
                      { notes: [64, 67], durationMs: 450 },
                      { notes: [48], durationMs: 450 },
                      { notes: [64, 67], durationMs: 450 },
                      { notes: [64, 67], durationMs: 450 },
                    ]);
                  }}
                  style={{ padding: '7px 11px', borderRadius: '7px', border: '1px solid var(--border-strong)', background: 'var(--bg-elevated)', color: 'var(--text-primary)', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                >
                  Hear 3/4 Waltz
                </button>
              </div>
            </div>
          </div>

          <div style={{ padding: '9px 13px', borderRadius: '9px', background: 'rgba(56, 189, 248, 0.09)', border: '1px solid rgba(56, 189, 248, 0.25)', fontSize: '13px', color: '#bae6fd', fontWeight: 600 }}>
            {basicsFeedback}
          </div>
        </div>
      )}

      {/* Shared Root Key Selector (for Chords, Scales, Progressions) */}
      {(tab === 'chords' || tab === 'scales' || tab === 'progressions') && (
        <div
          style={{
            background: 'var(--bg-panel)',
            border: '1px solid var(--border-subtle)',
            borderRadius: '12px',
            padding: '10px 14px',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <span style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em', marginRight: '4px' }}>
            Starting Note (Root):
          </span>
          {rootNames.map((name, idx) => {
            const active = rootPc === idx;
            return (
              <button
                key={name}
                onClick={() => setRootPc(idx)}
                style={{
                  minWidth: '36px',
                  padding: '6px 9px',
                  borderRadius: '7px',
                  border: active
                    ? '1px solid rgba(245, 158, 11, 0.7)'
                    : '1px solid var(--border-subtle)',
                  background: active ? 'rgba(245, 158, 11, 0.2)' : 'var(--bg-panel-alt)',
                  color: active ? '#fcd34d' : 'var(--text-primary)',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {name}
              </button>
            );
          })}
        </div>
      )}

      {/* =====================================================================
          TAB 1: CHORDS & INVERSIONS
         ===================================================================== */}
      {tab === 'chords' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <PlainEnglishBanner
            title="Chords & Inversions Explained Simply"
            body="A chord is a team of 3+ keys pressed together to create harmony. Every chord recipe is just a fixed spacing pattern (for example, Major = start key, count up 4 keys, then count up 3 keys). Flipping the bottom note to the top gives you an Inversion."
            analogy="Inversions are like rearranging the same 3 pieces of furniture in a room: C–E–G, E–G–C, and G–C–E are the exact same C Major chord, just stacked differently so your hand glides smoothly between chords without huge jumps."
          />

          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(280px, 1.4fr) minmax(240px, 1fr)', gap: '14px' }}>
            <div
              style={{
                background: 'var(--bg-panel)',
                border: '1px solid var(--border-subtle)',
                borderRadius: '12px',
                padding: '16px',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
              }}
            >
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {CHORD_DEFINITIONS.map((c) => {
                  const active = c.id === chordId;
                  return (
                    <button
                      key={c.id}
                      onClick={() => {
                        setChordId(c.id);
                        setInversion(0);
                      }}
                      style={{
                        padding: '6px 10px',
                        borderRadius: '8px',
                        border: active
                          ? '1px solid rgba(56, 189, 248, 0.7)'
                          : '1px solid var(--border-subtle)',
                        background: active ? 'rgba(56, 189, 248, 0.16)' : 'var(--bg-panel-alt)',
                        color: active ? '#7dd3fc' : 'var(--text-secondary)',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {rootNames[rootPc]}{c.symbolSuffix} ({c.name})
                    </button>
                  );
                })}
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', paddingTop: '4px' }}>
                <div>
                  <div style={{ fontSize: '24px', fontWeight: 800, color: '#38bdf8' }}>
                    {rootNames[rootPc]}{selectedChord.symbolSuffix}{' '}
                    <span style={{ fontSize: '15px', fontWeight: 600, color: 'var(--text-secondary)' }}>
                      — {selectedChord.name}
                    </span>
                  </div>
                  <div style={{ fontSize: '12.5px', color: '#fcd34d', fontWeight: 600, marginTop: '2px' }}>
                    Recipe: {selectedChord.formula}
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '6px' }}>
                  {[0, 1, 2].map((inv) => (
                    <button
                      key={inv}
                      onClick={() => setInversion(inv)}
                      style={{
                        padding: '5px 9px',
                        borderRadius: '7px',
                        border: inversion === inv ? '1px solid #38bdf8' : '1px solid var(--border-subtle)',
                        background: inversion === inv ? 'rgba(56, 189, 248, 0.16)' : 'var(--bg-panel-alt)',
                        color: inversion === inv ? '#f8fafc' : 'var(--text-secondary)',
                        fontSize: '11.5px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {inv === 0 ? 'Root Pos' : inv === 1 ? '1st Inv' : '2nd Inv'}
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ background: 'var(--bg-panel-alt)', borderRadius: '10px', padding: '12px', fontSize: '13px', display: 'flex', flexDirection: 'column', gap: '5px' }}>
                <div>
                  <strong style={{ color: '#f8fafc' }}>Keys to press together:</strong>{' '}
                  <span style={{ color: '#7dd3fc', fontWeight: 700 }}>
                    {chordNotes.map((n) => midiToNoteName(n, useFlats)).join('  +  ')}
                  </span>
                </div>
                <div style={{ color: 'var(--text-secondary)' }}>
                  <strong style={{ color: '#f8fafc' }}>How it feels:</strong> {selectedChord.mood}
                </div>
                <div style={{ color: 'var(--text-secondary)' }}>
                  <strong style={{ color: '#f8fafc' }}>Where you hear it:</strong> {selectedChord.exampleUse}
                </div>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                <button
                  onClick={() => handlePlayChord(false)}
                  style={{
                    padding: '8px 14px',
                    borderRadius: '8px',
                    border: 'none',
                    background: '#0284c7',
                    color: '#fff',
                    fontWeight: 700,
                    fontSize: '12.5px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    cursor: 'pointer',
                  }}
                >
                  <Play size={14} fill="currentColor" />
                  Play Chord
                </button>
                <button
                  onClick={() => handlePlayChord(true)}
                  style={{
                    padding: '8px 14px',
                    borderRadius: '8px',
                    border: '1px solid var(--border-strong)',
                    background: 'var(--bg-elevated)',
                    color: 'var(--text-primary)',
                    fontWeight: 600,
                    fontSize: '12.5px',
                    cursor: 'pointer',
                  }}
                >
                  Hear One Note at a Time
                </button>
                <button
                  onClick={practiceCurrentChordInversions}
                  style={{
                    padding: '8px 14px',
                    borderRadius: '8px',
                    border: 'none',
                    background: '#10b981',
                    color: '#052e16',
                    fontWeight: 800,
                    fontSize: '12.5px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    cursor: 'pointer',
                  }}
                >
                  <Target size={14} />
                  Practice Inversions in Trainer
                </button>
              </div>
            </div>

            <div
              style={{
                background: 'var(--bg-panel)',
                border: `1px solid ${chordMatched ? 'rgba(16,185,129,0.6)' : 'var(--border-subtle)'}`,
                borderRadius: '12px',
                padding: '14px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
              }}
            >
              <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-secondary)' }}>
                  Sheet Music &amp; Live Keyboard Check
                </span>
                {chordMatched && (
                  <span style={{ fontSize: '12px', fontWeight: 800, color: '#34d399', display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <CheckCircle2 size={14} /> Matched!
                  </span>
                )}
              </div>

              <MiniGrandStaff notes={chordNotes} playedNotes={activeNotesArr} useFlats={useFlats} />

              <div style={{ width: '100%', textAlign: 'center', fontSize: '12.5px', color: chordMatched ? '#6ee7b7' : 'var(--text-secondary)', background: 'var(--bg-panel-alt)', padding: '8px 10px', borderRadius: '8px' }}>
                {chordMatched
                  ? `Awesome! You played ${rootNames[rootPc]}${selectedChord.symbolSuffix} cleanly!`
                  : liveDetectedChord
                    ? `You're playing: ${liveDetectedChord}`
                    : 'Press the blue highlighted keys together on your keyboard to test yourself!'}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 2: SCALES & KEYS STUDIO
         ===================================================================== */}
      {tab === 'scales' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <PlainEnglishBanner
            title="Scales & Musical Keys Explained Simply"
            body="A scale is the menu of notes that belong together in a song ('in the key of C' means your song draws its notes and chords from the C scale). Every note in a scale can also sprout its own matching chord using ONLY the keys inside that scale—so all 7 chords in a key naturally harmonize!"
            analogy="Think of 'W' (Whole Step) as skipping 1 key and 'H' (Half Step) as moving to the very next key. Major is always W-W-H-W-W-W-H no matter which starting key you choose—just like any staircase still works if you start on a higher floor."
          />

          <div
            style={{
              background: 'var(--bg-panel)',
              border: '1px solid var(--border-subtle)',
              borderRadius: '12px',
              padding: '16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
            }}
          >
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              {SCALE_DEFINITIONS.map((s) => {
                const active = s.id === scaleId;
                return (
                  <button
                    key={s.id}
                    onClick={() => setScaleId(s.id)}
                    style={{
                      padding: '6px 11px',
                      borderRadius: '8px',
                      border: active ? '1px solid rgba(56, 189, 248, 0.7)' : '1px solid var(--border-subtle)',
                      background: active ? 'rgba(56, 189, 248, 0.16)' : 'var(--bg-panel-alt)',
                      color: active ? '#7dd3fc' : 'var(--text-secondary)',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {s.name}
                  </button>
                );
              })}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '12px' }}>
              <div style={{ background: 'var(--bg-panel-alt)', borderRadius: '10px', padding: '14px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ fontSize: '20px', fontWeight: 800, color: '#38bdf8' }}>
                  {rootNames[rootPc]} {selectedScale.name}
                </div>
                <div style={{ fontSize: '12.5px', color: '#fcd34d', fontWeight: 700 }}>
                  Step Formula: {selectedScale.stepPattern}
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '2px' }}>
                  {scaleNotes.map((n, i) => (
                    <div
                      key={`${n}-${i}`}
                      style={{
                        padding: '5px 9px',
                        borderRadius: '7px',
                        background: activeNotes.has(n) ? 'rgba(16,185,129,0.25)' : 'var(--bg-app)',
                        border: `1px solid ${activeNotes.has(n) ? '#10b981' : 'var(--border-subtle)'}`,
                        textAlign: 'center',
                      }}
                    >
                      <div style={{ fontSize: '13px', fontWeight: 800, color: '#f8fafc' }}>
                        {midiToNoteName(n, useFlats)}
                      </div>
                      <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                        {i < selectedScale.degrees.length ? `#${selectedScale.degrees[i]}` : '#8 (Oct)'}
                      </div>
                    </div>
                  ))}
                </div>
                <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)', marginTop: '4px' }}>
                  <strong>Vibe &amp; Tip:</strong> {selectedScale.mood}. {selectedScale.tip}
                </div>
              </div>

              <div style={{ background: 'var(--bg-panel-alt)', borderRadius: '10px', padding: '14px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ fontSize: '13px', fontWeight: 700, color: '#f8fafc' }}>
                  The 7 Chords That Belong to {rootNames[rootPc]} Major (Click to hear!)
                </div>
                <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                  Notice why songs in {rootNames[rootPc]} Major almost always use the I, IV, V, and vi chords:
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(84px, 1fr))', gap: '6px' }}>
                  {DIATONIC_MAJOR_CHORDS.map((dc) => {
                    const qual = CHORD_DEFINITIONS.find((c) => c.id === dc.qualityId)!;
                    const pc = (rootPc + dc.offset) % 12;
                    const notes = qual.intervals.map((iv) => 60 + pc + iv);
                    return (
                      <button
                        key={dc.numeral}
                        onClick={() => scheduleSequence([{ notes, durationMs: 900 }])}
                        style={{
                          padding: '8px 6px',
                          borderRadius: '8px',
                          border: '1px solid var(--border-strong)',
                          background: 'var(--bg-app)',
                          color: 'var(--text-primary)',
                          cursor: 'pointer',
                          textAlign: 'center',
                        }}
                      >
                        <div style={{ fontSize: '10.5px', color: '#38bdf8', fontWeight: 700 }}>{dc.numeral}</div>
                        <div style={{ fontSize: '13px', fontWeight: 800 }}>
                          {rootNames[pc]}{qual.symbolSuffix}
                        </div>
                      </button>
                    );
                  })}
                </div>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: 'auto', paddingTop: '6px' }}>
                  <button
                    onClick={handlePlayScale}
                    style={{
                      padding: '8px 14px',
                      borderRadius: '8px',
                      border: 'none',
                      background: '#0284c7',
                      color: '#fff',
                      fontWeight: 700,
                      fontSize: '12.5px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      cursor: 'pointer',
                    }}
                  >
                    <Play size={14} fill="currentColor" />
                    Listen to Scale
                  </button>
                  <button
                    onClick={practiceCurrentScale}
                    style={{
                      padding: '8px 14px',
                      borderRadius: '8px',
                      border: 'none',
                      background: '#10b981',
                      color: '#052e16',
                      fontWeight: 800,
                      fontSize: '12.5px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      cursor: 'pointer',
                    }}
                  >
                    <Target size={14} />
                    Practice Scale in Trainer
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 3: INTERVALS & EAR / KEYBOARD QUIZ
         ===================================================================== */}
      {tab === 'intervals' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <PlainEnglishBanner
            title="Intervals: How Your Ear Recognizes Any Song"
            body="An 'interval' is simply the distance between any two notes. Your brain actually recognizes songs by the gaps between notes—not the exact starting key! That's why anyone can sing 'Happy Birthday' higher or lower and everyone still recognizes the tune instantly."
            analogy="Think of intervals like landmarks on a map: each distance has its own recognizable personality, like the scary 1-key step in Jaws or the heroic 7-key leap in Star Wars."
          />

          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(300px, 1.3fr) minmax(260px, 1fr)', gap: '14px' }}>
            <div
              style={{
                background: 'var(--bg-panel)',
                border: '1px solid var(--border-subtle)',
                borderRadius: '12px',
                padding: '14px',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
              }}
            >
              <div style={{ fontSize: '14px', fontWeight: 800 }}>
                Famous Song Cues for Every Interval (Click to hear from C4)
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(175px, 1fr))', gap: '7px' }}>
                {INTERVAL_DEFINITIONS.map((iv) => (
                  <button
                    key={iv.semitones}
                    onClick={() => handlePlayInterval(60, iv.semitones, true)}
                    style={{
                      textAlign: 'left',
                      padding: '8px 10px',
                      borderRadius: '9px',
                      border: '1px solid var(--border-subtle)',
                      background: 'var(--bg-panel-alt)',
                      color: 'var(--text-primary)',
                      cursor: 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '2px',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12.5px', fontWeight: 800 }}>
                      <span style={{ color: '#38bdf8' }}>{iv.name}</span>
                      <span style={{ color: '#fcd34d' }}>{iv.semitones} keys</span>
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>{iv.songCue}</div>
                  </button>
                ))}
              </div>
            </div>

            <div
              style={{
                background: 'var(--bg-panel)',
                border: '1px solid var(--border-subtle)',
                borderRadius: '12px',
                padding: '16px',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '14px', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Award size={16} color="#fbbf24" />
                  Interval Practice Quiz
                </span>
                <span style={{ fontSize: '12px', fontWeight: 700, color: '#fbbf24', display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <Flame size={14} /> Streak: {quizStreak}
                </span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', background: 'var(--bg-app)', padding: '4px', borderRadius: '8px' }}>
                <button
                  onClick={() => {
                    setIntervalQuizMode('play');
                    setEarGuessResult('idle');
                  }}
                  style={{
                    padding: '6px',
                    borderRadius: '6px',
                    border: 'none',
                    background: intervalQuizMode === 'play' ? 'var(--bg-elevated)' : 'transparent',
                    color: intervalQuizMode === 'play' ? '#38bdf8' : 'var(--text-secondary)',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Play on Keyboard
                </button>
                <button
                  onClick={() => {
                    setIntervalQuizMode('ear');
                    setEarGuessResult('idle');
                  }}
                  style={{
                    padding: '6px',
                    borderRadius: '6px',
                    border: 'none',
                    background: intervalQuizMode === 'ear' ? 'var(--bg-elevated)' : 'transparent',
                    color: intervalQuizMode === 'ear' ? '#38bdf8' : 'var(--text-secondary)',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Ear Training
                </button>
              </div>

              <div style={{ background: 'var(--bg-panel-alt)', borderRadius: '10px', padding: '12px', fontSize: '13px', fontWeight: 600, color: earGuessResult === 'correct' ? '#6ee7b7' : earGuessResult === 'wrong' ? '#fda4af' : '#bae6fd' }}>
                {intervalQuizMode === 'play'
                  ? quizFeedback
                  : 'Listen to the two notes and guess which song-cue distance it is:'}
              </div>

              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  onClick={() => handlePlayInterval(targetInterval.baseMidi, targetInterval.semitones, true)}
                  style={{
                    flex: 1,
                    padding: '8px 12px',
                    borderRadius: '8px',
                    border: 'none',
                    background: '#0284c7',
                    color: '#fff',
                    fontWeight: 700,
                    fontSize: '12.5px',
                    cursor: 'pointer',
                  }}
                >
                  {intervalQuizMode === 'ear' ? 'Hear Mystery Interval' : 'Hear Example'}
                </button>
                <button
                  onClick={nextIntervalChallenge}
                  style={{
                    padding: '8px 12px',
                    borderRadius: '8px',
                    border: '1px solid var(--border-strong)',
                    background: 'var(--bg-elevated)',
                    color: 'var(--text-primary)',
                    fontWeight: 600,
                    fontSize: '12.5px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '5px',
                    cursor: 'pointer',
                  }}
                >
                  <RefreshCw size={13} />
                  New
                </button>
              </div>

              {intervalQuizMode === 'ear' && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px' }}>
                  {INTERVAL_DEFINITIONS.map((iv) => (
                    <button
                      key={`guess-${iv.semitones}`}
                      onClick={() => {
                        if (iv.semitones === targetInterval.semitones) {
                          setEarGuessResult('correct');
                          setQuizStreak((s) => s + 1);
                          window.setTimeout(() => nextIntervalChallenge(), 700);
                        } else {
                          setEarGuessResult('wrong');
                          setQuizStreak(0);
                        }
                      }}
                      style={{
                        padding: '6px',
                        borderRadius: '7px',
                        border: '1px solid var(--border-subtle)',
                        background: 'var(--bg-app)',
                        color: 'var(--text-primary)',
                        fontSize: '11.5px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {iv.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 4: SHEET MUSIC & RHYTHM GUIDE + LIVE FLASHCARDS
         ===================================================================== */}
      {tab === 'reading' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <PlainEnglishBanner
            title="Sheet Music Is Just a Map of Pitch (Up/Down) & Time (Left-to-Right)"
            body="Imagine turning your keyboard sideways so low keys are at the bottom and high keys are at the top. That's literally what the Grand Staff is! Reading from left to right tells you WHEN to play; reading higher or lower on the lines tells you WHICH key to press."
            analogy="Middle C (C4) sits on its own little floating line right in the middle—serving as the bridge between your Left Hand (lower Bass Clef) and Right Hand (upper Treble Clef)."
          />

          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(280px, 1.2fr) minmax(260px, 1fr)', gap: '14px' }}>
            <div
              style={{
                background: 'var(--bg-panel)',
                border: '1px solid var(--border-subtle)',
                borderRadius: '12px',
                padding: '16px',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
                fontSize: '13px',
                lineHeight: 1.5,
              }}
            >
              <div style={{ fontSize: '15px', fontWeight: 800 }}>Memory Shortcuts for Sheet Music</div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div style={{ background: 'var(--bg-panel-alt)', padding: '11px', borderRadius: '10px' }}>
                  <div style={{ fontWeight: 800, color: '#38bdf8', marginBottom: '4px' }}>Treble Clef 𝄞 (Right Hand)</div>
                  <div style={{ color: 'var(--text-secondary)', fontSize: '12px' }}>
                    <strong>5 Lines (bottom → top):</strong> E – G – B – D – F<br />
                    (<em>&ldquo;Every Good Boy Does Fine&rdquo;</em>)<br />
                    <strong>4 Spaces (bottom → top):</strong> F – A – C – E<br />
                    (<em>literally spells &ldquo;FACE&rdquo;!</em>)
                  </div>
                </div>
                <div style={{ background: 'var(--bg-panel-alt)', padding: '11px', borderRadius: '10px' }}>
                  <div style={{ fontWeight: 800, color: '#a78bfa', marginBottom: '4px' }}>Bass Clef 𝄢 (Left Hand)</div>
                  <div style={{ color: 'var(--text-secondary)', fontSize: '12px' }}>
                    <strong>5 Lines (bottom → top):</strong> G – B – D – F – A<br />
                    (<em>&ldquo;Good Boys Do Fine Always&rdquo;</em>)<br />
                    <strong>4 Spaces (bottom → top):</strong> A – C – E – G<br />
                    (<em>&ldquo;All Cows Eat Grass&rdquo;</em>)
                  </div>
                </div>
              </div>

              <div style={{ background: 'var(--bg-panel-alt)', padding: '11px', borderRadius: '10px' }}>
                <div style={{ fontWeight: 800, color: '#fcd34d', marginBottom: '4px' }}>How Long to Hold Each Note Shape</div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: '6px', fontSize: '12px', color: 'var(--text-secondary)' }}>
                  <div><strong>Whole (4 beats):</strong> Empty circle, no stick</div>
                  <div><strong>Half (2 beats):</strong> Empty circle + stick</div>
                  <div><strong>Quarter (1 beat):</strong> Solid black dot + stick</div>
                  <div><strong>Eighth (½ beat):</strong> Solid dot + stick + flag</div>
                  <div><strong>♯ Sharp:</strong> Nudges 1 key right (black key)</div>
                  <div><strong>♭ Flat:</strong> Nudges 1 key left (black key)</div>
                </div>
              </div>
            </div>

            <div
              style={{
                background: 'var(--bg-panel)',
                border: '1px solid var(--border-subtle)',
                borderRadius: '12px',
                padding: '16px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '10px',
              }}
            >
              <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '14px', fontWeight: 800 }}>Sight-Reading Flashcards</span>
                <span style={{ fontSize: '12px', fontWeight: 700, color: '#fbbf24', display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <Flame size={14} /> Streak: {quizStreak}
                </span>
              </div>

              <div style={{ display: 'flex', gap: '6px' }}>
                {(['treble', 'bass', 'both'] as const).map((c) => (
                  <button
                    key={c}
                    onClick={() => setSightReadClef(c)}
                    style={{
                      padding: '5px 10px',
                      borderRadius: '7px',
                      border: sightReadClef === c ? '1px solid #38bdf8' : '1px solid var(--border-subtle)',
                      background: sightReadClef === c ? 'rgba(56,189,248,0.16)' : 'var(--bg-panel-alt)',
                      color: sightReadClef === c ? '#7dd3fc' : 'var(--text-secondary)',
                      fontSize: '11.5px',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {c === 'treble' ? 'Treble Clef' : c === 'bass' ? 'Bass Clef' : 'Both Clefs'}
                  </button>
                ))}
              </div>

              <MiniGrandStaff notes={[sightReadNote]} playedNotes={activeNotesArr} useFlats={useFlats} />

              <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'var(--bg-panel-alt)', padding: '9px 12px', borderRadius: '8px', fontSize: '12.5px', gap: '8px' }}>
                <span style={{ color: 'var(--text-secondary)' }}>
                  Find this blue note on your keyboard!
                </span>
                <button
                  onClick={nextSightReadNote}
                  style={{
                    padding: '5px 10px',
                    borderRadius: '6px',
                    border: '1px solid var(--border-strong)',
                    background: 'var(--bg-elevated)',
                    color: 'var(--text-primary)',
                    fontSize: '11.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                >
                  Hint: {midiToNoteName(sightReadNote, useFlats)} (Skip)
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 5: SONG PROGRESSIONS & CIRCLE OF FIFTHS
         ===================================================================== */}
      {tab === 'progressions' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <PlainEnglishBanner
            title="Why Roman Numerals & the Circle of Fifths Are Songwriting Superpowers"
            body="Musicians number the 7 chords of a key with Roman numerals (UPPERCASE = happy Major like I, IV, V; lowercase = moody minor like ii, vi) so a song pattern works in ANY key! Meanwhile, the Circle of Fifths is just a 'color wheel' showing which keys share the most notes and blend smoothly together."
            analogy="Just like a recipe that says '1 cup flour, 2 eggs' works whether you double or halve it, 'I – V – vi – IV' works in C, G, F, or any key—and powers hundreds of hit pop songs."
          />

          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(290px, 1.3fr) minmax(260px, 1fr)', gap: '14px' }}>
            <div
              style={{
                background: 'var(--bg-panel)',
                border: '1px solid var(--border-subtle)',
                borderRadius: '12px',
                padding: '16px',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
              }}
            >
              <div style={{ fontSize: '14px', fontWeight: 800 }}>
                Famous Song Chord Loops in {rootNames[rootPc]}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {PROGRESSIONS.map((p) => {
                  const active = p.id === progressionId;
                  return (
                    <button
                      key={p.id}
                      onClick={() => setProgressionId(p.id)}
                      style={{
                        padding: '6px 10px',
                        borderRadius: '8px',
                        border: active ? '1px solid rgba(56,189,248,0.7)' : '1px solid var(--border-subtle)',
                        background: active ? 'rgba(56,189,248,0.16)' : 'var(--bg-panel-alt)',
                        color: active ? '#7dd3fc' : 'var(--text-secondary)',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {p.name}
                    </button>
                  );
                })}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px' }}>
                {selectedProgression.steps.map((step, idx) => {
                  const qual = CHORD_DEFINITIONS.find((c) => c.id === step.qualityId) ?? CHORD_DEFINITIONS[0];
                  const pc = (rootPc + step.offset) % 12;
                  const chordName = `${rootNames[pc]}${qual.symbolSuffix}`;
                  const isLit = activeProgStep === idx;
                  return (
                    <button
                      key={`${step.degreeLabel}-${idx}`}
                      onClick={() => {
                        setActiveProgStep(idx);
                        scheduleSequence([
                          {
                            notes: [48 + pc, ...qual.intervals.map((iv) => 60 + pc + iv)],
                            durationMs: 950,
                          },
                        ]);
                      }}
                      style={{
                        padding: '12px 8px',
                        borderRadius: '10px',
                        border: isLit ? '1.5px solid #38bdf8' : '1px solid var(--border-strong)',
                        background: isLit ? 'rgba(56,189,248,0.22)' : 'var(--bg-panel-alt)',
                        color: 'var(--text-primary)',
                        cursor: 'pointer',
                        textAlign: 'center',
                      }}
                    >
                      <div style={{ fontSize: '11px', color: '#38bdf8', fontWeight: 700 }}>{step.degreeLabel}</div>
                      <div style={{ fontSize: '17px', fontWeight: 800 }}>{chordName}</div>
                    </button>
                  );
                })}
              </div>

              <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)' }}>
                {selectedProgression.vibe}
              </div>

              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  onClick={handlePlayProgression}
                  style={{
                    padding: '8px 14px',
                    borderRadius: '8px',
                    border: 'none',
                    background: '#0284c7',
                    color: '#fff',
                    fontWeight: 700,
                    fontSize: '12.5px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    cursor: 'pointer',
                  }}
                >
                  <Play size={14} fill="currentColor" />
                  Play Progression
                </button>
                <button
                  onClick={practiceCurrentProgression}
                  style={{
                    padding: '8px 14px',
                    borderRadius: '8px',
                    border: 'none',
                    background: '#10b981',
                    color: '#052e16',
                    fontWeight: 800,
                    fontSize: '12.5px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    cursor: 'pointer',
                  }}
                >
                  <Target size={14} />
                  Practice Progression in Trainer
                </button>
              </div>
            </div>

            <div
              style={{
                background: 'var(--bg-panel)',
                border: '1px solid var(--border-subtle)',
                borderRadius: '12px',
                padding: '16px',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
              }}
            >
              <div style={{ fontSize: '14px', fontWeight: 800 }}>
                Circle of Fifths (Music&apos;s Key Color Wheel)
              </div>
              <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                Neighbors share 6 out of 7 notes! Click any key to see its black keys and relative minor partner:
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px' }}>
                {CIRCLE_OF_FIFTHS.map((ck) => {
                  const active = ck.pitchClass === selectedCirclePc;
                  return (
                    <button
                      key={ck.majorName}
                      onClick={() => {
                        setSelectedCirclePc(ck.pitchClass);
                        setRootPc(ck.pitchClass);
                        setUseFlats(ck.useFlats);
                      }}
                      style={{
                        padding: '8px 6px',
                        borderRadius: '8px',
                        border: active ? '1px solid #f59e0b' : '1px solid var(--border-subtle)',
                        background: active ? 'rgba(245,158,11,0.18)' : 'var(--bg-panel-alt)',
                        color: active ? '#fcd34d' : 'var(--text-primary)',
                        cursor: 'pointer',
                        textAlign: 'center',
                      }}
                    >
                      <div style={{ fontSize: '13.5px', fontWeight: 800 }}>{ck.majorName}</div>
                      <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>{ck.relativeMinor}</div>
                    </button>
                  );
                })}
              </div>
              <div style={{ background: 'var(--bg-panel-alt)', padding: '10px 12px', borderRadius: '9px', fontSize: '12.5px', color: 'var(--text-secondary)' }}>
                <strong style={{ color: '#f8fafc' }}>{currentCircleInfo.majorName} Major</strong> • Minor Partner:{' '}
                <strong style={{ color: '#7dd3fc' }}>{currentCircleInfo.relativeMinor}</strong> • Black Keys Used:{' '}
                <strong style={{ color: '#fcd34d' }}>{currentCircleInfo.accidentals}</strong>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
