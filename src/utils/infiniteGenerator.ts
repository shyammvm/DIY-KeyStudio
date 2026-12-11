import type { FingerNumber, Hand, Lesson, LessonNoteEvent, SkillLevel } from '../types/music';

interface ScaleKeyTemplate {
  name: string;
  rootMidi: number;
  scaleIntervals: number[];
  /** Scale degree indices (0-based in scaleIntervals) for 4-bar chord progressions */
  progressions: number[][];
}

const BEGINNER_KEYS: ScaleKeyTemplate[] = [
  {
    name: 'C Major',
    rootMidi: 60, // C4
    scaleIntervals: [0, 2, 4, 5, 7], // 5-finger C–D–E–F–G
    progressions: [
      [0, 4, 3, 0], // C - G - F - C
      [0, 2, 3, 4], // C - Em - F - G
      [0, 3, 4, 0], // C - F - G - C
    ],
  },
];

const INTERMEDIATE_KEYS: ScaleKeyTemplate[] = [
  {
    name: 'C Major',
    rootMidi: 60,
    scaleIntervals: [0, 2, 4, 5, 7, 9, 11],
    progressions: [
      [0, 4, 5, 3], // I - V - vi - IV
      [0, 3, 4, 0], // I - IV - V - I
      [5, 3, 0, 4], // vi - IV - I - V
    ],
  },
  {
    name: 'G Major',
    rootMidi: 67, // G4
    scaleIntervals: [0, 2, 4, 5, 7, 9, 11],
    progressions: [
      [0, 4, 5, 3],
      [0, 3, 1, 4],
    ],
  },
  {
    name: 'A Minor',
    rootMidi: 57, // A3
    scaleIntervals: [0, 2, 3, 5, 7, 8, 10],
    progressions: [
      [0, 5, 2, 6], // Am - F - C - G
      [0, 3, 4, 0], // Am - Dm - Em - Am
    ],
  },
  {
    name: 'E Minor',
    rootMidi: 64, // E4
    scaleIntervals: [0, 2, 3, 5, 7, 8, 10],
    progressions: [
      [0, 5, 2, 6],
      [0, 3, 6, 0],
    ],
  },
];

const EXPERT_KEYS: ScaleKeyTemplate[] = [
  ...INTERMEDIATE_KEYS,
  {
    name: 'D Major',
    rootMidi: 62, // D4
    scaleIntervals: [0, 2, 4, 5, 7, 9, 11],
    progressions: [
      [0, 4, 5, 3],
      [1, 4, 0, 5], // ii - V - I - vi
    ],
  },
  {
    name: 'A Major',
    rootMidi: 57,
    scaleIntervals: [0, 2, 4, 5, 7, 9, 11],
    progressions: [
      [1, 4, 0, 3],
      [0, 5, 1, 4],
    ],
  },
];

const LEVEL_SETTINGS: Record<
  SkillLevel,
  {
    defaultBpm: number;
    minBpm: number;
    maxBpm: number;
    focusBoth: [number, number];
    focusRight: [number, number];
    focusLeft: [number, number];
    rhythmPatterns: number[][];
  }
> = {
  Beginner: {
    defaultBpm: 72,
    minBpm: 45,
    maxBpm: 120,
    focusBoth: [48, 72],
    focusRight: [60, 72],
    focusLeft: [48, 60],
    rhythmPatterns: [
      [1, 1, 1, 1],
      [1, 1, 2],
      [2, 1, 1],
      [2, 2],
    ],
  },
  Intermediate: {
    defaultBpm: 88,
    minBpm: 50,
    maxBpm: 150,
    focusBoth: [43, 79],
    focusRight: [57, 79],
    focusLeft: [41, 62],
    rhythmPatterns: [
      [1, 0.5, 0.5, 1, 1],
      [0.5, 0.5, 1, 0.5, 0.5, 1],
      [1.5, 0.5, 1, 1],
      [0.5, 0.5, 0.5, 0.5, 2],
      [1, 1, 0.5, 0.5, 1],
    ],
  },
  Expert: {
    defaultBpm: 108,
    minBpm: 60,
    maxBpm: 185,
    focusBoth: [38, 84],
    focusRight: [55, 84],
    focusLeft: [36, 64],
    rhythmPatterns: [
      [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5],
      [0.5, 0.5, 1, 0.5, 1, 0.5],
      [1.5, 0.5, 0.5, 0.5, 1],
      [0.5, 1, 0.5, 0.5, 0.5, 1],
      [0.5, 0.5, 0.5, 0.5, 1, 1],
    ],
  },
};

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function getScaleMidi(
  key: ScaleKeyTemplate,
  degreeIndex: number,
  octaveOffset = 0
): number {
  const len = key.scaleIntervals.length;
  const wrappedOctaves = Math.floor(degreeIndex / len);
  const idx = ((degreeIndex % len) + len) % len;
  return key.rootMidi + (wrappedOctaves + octaveOffset) * 12 + key.scaleIntervals[idx];
}

function clampToRange(midi: number, minMidi: number, maxMidi: number): number {
  let m = midi;
  while (m < minMidi) m += 12;
  while (m > maxMidi) m -= 12;
  return m;
}

function buildChordTriad(
  key: ScaleKeyTemplate,
  rootDeg: number,
  minMidi: number,
  maxMidi: number,
  addSeventh = false
): number[] {
  const degs = addSeventh ? [rootDeg, rootDeg + 2, rootDeg + 4, rootDeg + 6] : [rootDeg, rootDeg + 2, rootDeg + 4];
  const raw = degs.map((d) => getScaleMidi(key, d, 0));
  const base = clampToRange(raw[0], minMidi, maxMidi - 10);
  const shift = base - raw[0];
  return Array.from(new Set(raw.map((n) => Math.max(minMidi, Math.min(maxMidi, n + shift))))).sort((a, b) => a - b);
}

let phraseSeqCounter = 0;

/**
 * Generates a fresh 4-bar (16-beat) musical phrase continuing seamlessly from `fromBeat`.
 */
export function generateInfinitePhrase(
  level: SkillLevel,
  hand: Hand,
  fromBeat: number,
  barsCount = 4
): LessonNoteEvent[] {
  phraseSeqCounter += 1;
  const phraseId = phraseSeqCounter;
  const settings = LEVEL_SETTINGS[level];
  const keys =
    level === 'Beginner' ? BEGINNER_KEYS : level === 'Intermediate' ? INTERMEDIATE_KEYS : EXPERT_KEYS;
  const key = pick(keys);
  const progression = pick(key.progressions);

  const rhMin = level === 'Beginner' ? 60 : level === 'Intermediate' ? 58 : 57;
  const rhMax = level === 'Beginner' ? 67 : level === 'Intermediate' ? 79 : 84;
  const lhMin = level === 'Beginner' ? 48 : level === 'Intermediate' ? 41 : 36;
  const lhMax = level === 'Beginner' ? 55 : level === 'Intermediate' ? 57 : 60;

  // Track melodic position smoothly across bars (voice-leading)
  let currentRhDeg = progression[0];
  let currentLhDeg = progression[0];
  const rawSubEvents: Array<{
    startBeat: number;
    durationBeats: number;
    notes: number[];
    fingers?: FingerNumber[];
    side: 'right' | 'left';
    hint?: string;
  }> = [];

  for (let bar = 0; bar < barsCount; bar++) {
    const chordDeg = progression[bar % progression.length];
    const barStart = fromBeat + bar * 4;
    const rhythm =
      bar === barsCount - 1 && Math.random() < 0.7
        ? level === 'Beginner'
          ? [1, 1, 2]
          : [0.5, 0.5, 1, 2]
        : pick(settings.rhythmPatterns);

    // RIGHT HAND events for this bar (if right or both)
    if (hand === 'right' || hand === 'both') {
      let beatCursor = barStart;
      rhythm.forEach((dur, stepIdx) => {
        const isBarDownbeat = stepIdx === 0;
        const isLastNote = bar === barsCount - 1 && stepIdx === rhythm.length - 1;

        if (isBarDownbeat) {
          // Anchor smoothly to a chord tone near current voice position
          const chordToneOffsets = [0, 2, 4];
          const targetBase = chordDeg + pick(chordToneOffsets);
          currentRhDeg = targetBase;
        } else if (isLastNote) {
          currentRhDeg = progression[0];
        } else if (level === 'Beginner') {
          const move = pick([-1, 1, -1, 1, 2, -2, 0]);
          currentRhDeg = Math.max(0, Math.min(4, currentRhDeg + move));
        } else if (level === 'Intermediate') {
          const move = pick([-1, 1, -2, 2, 1, -1]);
          currentRhDeg += move;
        } else {
          const move = pick([-2, -1, 1, 2, 3, -3, 1, -1]);
          currentRhDeg += move;
        }

        const melodyMidi = clampToRange(getScaleMidi(key, currentRhDeg, 0), rhMin, rhMax);
        let notes: number[] = [melodyMidi];
        let fingers: FingerNumber[] | undefined;

        if (level === 'Beginner') {
          const cPosFingerMap: Record<number, FingerNumber> = {
            60: 1,
            62: 2,
            64: 3,
            65: 4,
            67: 5,
          };
          if (cPosFingerMap[melodyMidi]) {
            fingers = [cPosFingerMap[melodyMidi]];
          }
        } else if (level === 'Intermediate' && isBarDownbeat && Math.random() < 0.45) {
          const harmonyMidi = clampToRange(getScaleMidi(key, currentRhDeg - 2, 0), rhMin - 3, melodyMidi - 2);
          if (harmonyMidi < melodyMidi) {
            notes = [harmonyMidi, melodyMidi];
          }
        } else if (level === 'Expert' && isBarDownbeat && Math.random() < 0.72) {
          const voicing = buildChordTriad(key, chordDeg, rhMin, rhMax, Math.random() < 0.45);
          if (voicing.length >= 2) {
            notes = voicing.slice(0, 3);
          }
        } else if (level === 'Expert' && !isBarDownbeat && dur >= 1 && Math.random() < 0.35) {
          const sixth = clampToRange(getScaleMidi(key, currentRhDeg - 4, 0), rhMin - 4, melodyMidi - 3);
          if (sixth < melodyMidi) notes = [sixth, melodyMidi];
        }

        rawSubEvents.push({
          startBeat: beatCursor,
          durationBeats: dur,
          notes,
          fingers,
          side: 'right',
          hint: isBarDownbeat ? `${key.name} phrase • Bar ${Math.floor(barStart / 4) + 1}` : undefined,
        });
        beatCursor += dur;
      });
    }

    // LEFT HAND events for this bar (if left or both)
    if (hand === 'left' || hand === 'both') {
      if (hand === 'left') {
        // Standalone LH gets full rhythmic melodic/bass practice!
        let beatCursor = barStart;
        const lhRhythm =
          level === 'Beginner'
            ? pick([
                [1, 1, 1, 1],
                [1, 1, 2],
                [2, 2],
              ])
            : rhythm;
        lhRhythm.forEach((dur, stepIdx) => {
          if (stepIdx === 0) {
            currentLhDeg = chordDeg;
          } else if (level === 'Beginner') {
            currentLhDeg = Math.max(0, Math.min(4, currentLhDeg + pick([-1, 1, 2, -2])));
          } else {
            currentLhDeg += pick([-2, -1, 1, 2]);
          }
          const bassMidi = clampToRange(getScaleMidi(key, currentLhDeg, -1), lhMin, lhMax);
          let notes = [bassMidi];
          let fingers: FingerNumber[] | undefined;

          if (level === 'Beginner') {
            const lhFingerMap: Record<number, FingerNumber> = {
              48: 5,
              50: 4,
              52: 3,
              53: 2,
              55: 1,
            };
            if (lhFingerMap[bassMidi]) fingers = [lhFingerMap[bassMidi]];
          } else if (level === 'Expert' && stepIdx === 0 && Math.random() < 0.65) {
            notes = buildChordTriad(key, chordDeg, lhMin, lhMax, Math.random() < 0.35).slice(0, 3);
          }

          rawSubEvents.push({
            startBeat: beatCursor,
            durationBeats: dur,
            notes,
            fingers,
            side: 'left',
            hint: stepIdx === 0 ? `LH ${key.name} • Bar ${Math.floor(barStart / 4) + 1}` : undefined,
          });
          beatCursor += dur;
        });
      } else {
        // BOTH HANDS accompaniment in LH scaled cleanly to level
        if (level === 'Beginner') {
          // Simple whole or half bass roots on beat 1 (and beat 3)
          const bassRoot = clampToRange(getScaleMidi(key, chordDeg, -1), lhMin, lhMax);
          if (Math.random() < 0.5) {
            rawSubEvents.push({
              startBeat: barStart,
              durationBeats: 4,
              notes: [bassRoot],
              side: 'left',
            });
          } else {
            const fifth = clampToRange(getScaleMidi(key, chordDeg + 4, -1), lhMin, lhMax + 4);
            rawSubEvents.push({ startBeat: barStart, durationBeats: 2, notes: [bassRoot], side: 'left' });
            rawSubEvents.push({ startBeat: barStart + 2, durationBeats: 2, notes: [fifth], side: 'left' });
          }
        } else if (level === 'Intermediate') {
          // Broken chord / Alberti or quarter-note bass groove
          const root = clampToRange(getScaleMidi(key, chordDeg, -1), lhMin, lhMax - 5);
          const fifth = clampToRange(getScaleMidi(key, chordDeg + 4, -1), root + 4, lhMax);
          const third = clampToRange(getScaleMidi(key, chordDeg + 2, -1), root + 2, fifth);
          const pattern = pick([
            [
              { offset: 0, dur: 1, n: root },
              { offset: 1, dur: 1, n: fifth },
              { offset: 2, dur: 1, n: third },
              { offset: 3, dur: 1, n: fifth },
            ],
            [
              { offset: 0, dur: 2, n: root },
              { offset: 2, dur: 2, n: fifth },
            ],
          ]);
          pattern.forEach((p) => {
            rawSubEvents.push({
              startBeat: barStart + p.offset,
              durationBeats: p.dur,
              notes: [p.n],
              side: 'left',
            });
          });
        } else {
          // Expert: rich 8th-note arpeggiated / root-5th-octave + bass chord voicings
          const root = clampToRange(getScaleMidi(key, chordDeg, -2), lhMin, lhMax - 12);
          const fifth = root + 7;
          const octave = root + 12;
          const tenth = Math.min(lhMax, root + (key.scaleIntervals[2] === 3 ? 15 : 16));
          const groove = pick([
            [
              { offset: 0, dur: 1, n: [root] },
              { offset: 1, dur: 1, n: [fifth, octave] },
              { offset: 2, dur: 1, n: [root] },
              { offset: 3, dur: 1, n: [fifth, tenth] },
            ],
            [
              { offset: 0, dur: 0.5, n: [root] },
              { offset: 0.5, dur: 0.5, n: [fifth] },
              { offset: 1, dur: 0.5, n: [octave] },
              { offset: 1.5, dur: 0.5, n: [tenth] },
              { offset: 2, dur: 1, n: [fifth, octave] },
              { offset: 3, dur: 1, n: [root, fifth] },
            ],
          ]);
          groove.forEach((g) => {
            rawSubEvents.push({
              startBeat: barStart + g.offset,
              durationBeats: g.dur,
              notes: g.n,
              side: 'left',
            });
          });
        }
      }
    }
  }

  // Merge events that share the same beat onset cleanly into combined LessonNoteEvents
  const byBeat = new Map<
    number,
    {
      durationBeats: number;
      notes: number[];
      fingers?: FingerNumber[];
      hasLeft: boolean;
      hasRight: boolean;
      hint?: string;
    }
  >();

  for (const item of rawSubEvents) {
    const keyBeat = Math.round(item.startBeat * 1000) / 1000;
    const existing = byBeat.get(keyBeat);
    if (!existing) {
      byBeat.set(keyBeat, {
        durationBeats: item.durationBeats,
        notes: [...item.notes],
        fingers: item.fingers ? [...item.fingers] : undefined,
        hasLeft: item.side === 'left',
        hasRight: item.side === 'right',
        hint: item.hint,
      });
    } else {
      existing.durationBeats = Math.min(existing.durationBeats, item.durationBeats);
      existing.notes = Array.from(new Set([...existing.notes, ...item.notes])).sort((a, b) => a - b);
      existing.fingers = undefined;
      existing.hasLeft = existing.hasLeft || item.side === 'left';
      existing.hasRight = existing.hasRight || item.side === 'right';
      if (!existing.hint && item.hint) existing.hint = item.hint;
    }
  }

  return Array.from(byBeat.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([startBeat, data], idx) => ({
      id: `inf-${level.toLowerCase()}-${phraseId}-${idx}`,
      notes: data.notes,
      startBeat,
      durationBeats: data.durationBeats,
      fingers: data.fingers,
      hand: data.hasLeft && data.hasRight ? 'both' : data.hasLeft ? 'left' : 'right',
      hint: data.hint,
    }));
}

export function createInfiniteLesson(level: SkillLevel, hand: Hand): Lesson {
  const settings = LEVEL_SETTINGS[level];
  const focusRange =
    hand === 'left' ? settings.focusLeft : hand === 'right' ? settings.focusRight : settings.focusBoth;

  const phrase1 = generateInfinitePhrase(level, hand, 0, 4);
  const phrase2 = generateInfinitePhrase(level, hand, 16, 4);

  return {
    id: `infinite-${level.toLowerCase()}-${hand}`,
    level,
    category: 'Practice Drill',
    module: 'Infinite Practice',
    title: `Infinite Practice (${level})`,
    subtitle:
      level === 'Beginner'
        ? 'Endless C Major 5-finger melodies, intervals, and steady quarter/half patterns'
        : level === 'Intermediate'
          ? 'Endless multi-key phrases, eighth-note runs, and broken-chord accompaniment'
          : 'Endless 7th voicings, arpeggio sweeps, syncopation, and two-hand coordination',
    hand,
    timeSignature: [4, 4],
    defaultBpm: settings.defaultBpm,
    minBpm: settings.minBpm,
    maxBpm: settings.maxBpm,
    focusRange,
    useFlats: false,
    tip: 'Notes generate continuously ahead of you — play endlessly in Step Wait or Steady Beat Flow!',
    events: [...phrase1, ...phrase2],
  };
}

