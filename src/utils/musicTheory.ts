export const KEYBOARD_61_MIN_MIDI = 36; // C2
export const KEYBOARD_61_MAX_MIDI = 96; // C7

const NOTE_NAMES_SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
const NOTE_NAMES_FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'] as const;

export function isBlackKey(midi: number): boolean {
  const pitchClass = ((midi % 12) + 12) % 12;
  return pitchClass === 1 || pitchClass === 3 || pitchClass === 6 || pitchClass === 8 || pitchClass === 10;
}

export function midiToNoteName(midi: number, useFlats = false): string {
  const pitchClass = ((midi % 12) + 12) % 12;
  const octave = Math.floor(midi / 12) - 1;
  const name = useFlats ? NOTE_NAMES_FLAT[pitchClass] : NOTE_NAMES_SHARP[pitchClass];
  return `${name}${octave}`;
}

export function midiToPitchClassName(midi: number, useFlats = false): string {
  const pitchClass = ((midi % 12) + 12) % 12;
  return useFlats ? NOTE_NAMES_FLAT[pitchClass] : NOTE_NAMES_SHARP[pitchClass];
}

export function midiToFrequency(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

const PITCH_NAME_TO_SEMITONE: Record<string, number> = {
  C: 0,
  'B#': 0,
  'C#': 1,
  DB: 1,
  D: 2,
  'D#': 3,
  EB: 3,
  E: 4,
  FB: 4,
  'E#': 5,
  F: 5,
  'F#': 6,
  GB: 6,
  G: 7,
  'G#': 8,
  AB: 8,
  A: 9,
  'A#': 10,
  BB: 10,
  B: 11,
  CB: 11,
};

/**
 * Parses a note name like "C4", "F#5", "Bb3" into a MIDI note number (0..127), or null if invalid.
 */
export function noteNameToMidi(token: string): number | null {
  const match = token.trim().match(/^([A-Ga-g])([#b♯♭]?)(-?\d)$/);
  if (!match) return null;
  const letter = match[1].toUpperCase();
  const accidental = match[2].replace('♯', '#').replace('♭', 'b').toUpperCase();
  const octave = Number(match[3]);
  const semitone = PITCH_NAME_TO_SEMITONE[`${letter}${accidental}`];
  if (semitone === undefined) return null;
  const midi = (octave + 1) * 12 + semitone;
  if (midi < 0 || midi > 127) return null;
  return midi;
}

/**
 * Counts white keys between C0 (midi 12) and a given MIDI note,
 * used for Grand Staff vertical placement (diatonic step index).
 * C4 (midi 60) -> diatonic step 28 (4 * 7 + 0).
 */
const DIATONIC_OFFSETS_SHARP = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6];
const DIATONIC_OFFSETS_FLAT = [0, 1, 1, 2, 2, 3, 4, 4, 5, 5, 6, 6];

export function midiToDiatonicStep(midi: number, useFlats = false): number {
  const octave = Math.floor(midi / 12) - 1;
  const pitchClass = ((midi % 12) + 12) % 12;
  const offsets = useFlats ? DIATONIC_OFFSETS_FLAT : DIATONIC_OFFSETS_SHARP;
  return octave * 7 + offsets[pitchClass];
}

export function isAccidental(midi: number): boolean {
  return isBlackKey(midi);
}

/**
 * Generates a helpful directional hint when a beginner presses a wrong key.
 */
export function getDirectionalHint(playedMidi: number, targetNotes: number[], useFlats = false): string {
  if (targetNotes.length === 0) return '';
  let closest = targetNotes[0];
  let minDiff = Math.abs(playedMidi - closest);
  for (const t of targetNotes) {
    const d = Math.abs(playedMidi - t);
    if (d < minDiff) {
      minDiff = d;
      closest = t;
    }
  }
  const playedName = midiToNoteName(playedMidi, useFlats);
  const targetName = midiToNoteName(closest, useFlats);
  const diff = closest - playedMidi;
  if (diff === 0) return `Nice! ${targetName}`;
  const direction = diff > 0 ? 'right (higher)' : 'left (lower)';
  const steps = Math.abs(diff);
  const unit = steps === 1 ? 'semitone' : 'semitones';
  return `You pressed ${playedName}. Move ${steps} ${unit} ${direction} to ${targetName}.`;
}

interface ChordPattern {
  name: string;
  intervals: number[];
}

const CHORD_PATTERNS: ChordPattern[] = [
  { name: 'Major', intervals: [0, 4, 7] },
  { name: 'Minor', intervals: [0, 3, 7] },
  { name: 'Diminished', intervals: [0, 3, 6] },
  { name: 'Augmented', intervals: [0, 4, 8] },
  { name: 'Sus2', intervals: [0, 2, 7] },
  { name: 'Sus4', intervals: [0, 5, 7] },
  { name: 'Major 7', intervals: [0, 4, 7, 11] },
  { name: 'Dominant 7', intervals: [0, 4, 7, 10] },
  { name: 'Minor 7', intervals: [0, 3, 7, 10] },
  { name: 'Half-Dim 7', intervals: [0, 3, 6, 10] },
  { name: 'Major 9 (no 5)', intervals: [0, 2, 4, 11] },
  { name: 'Major 9', intervals: [0, 2, 4, 7, 11] },
  { name: 'Minor 9', intervals: [0, 2, 3, 7, 10] },
  { name: 'Dominant 9', intervals: [0, 2, 4, 7, 10] },
  { name: 'Power (5)', intervals: [0, 7] },
];

/**
 * Identifies common chords from currently held MIDI notes (supports inversions).
 */
export function detectChordName(notes: number[], useFlats = false): string | null {
  if (notes.length < 2) return null;
  const uniquePitchClasses = Array.from(new Set(notes.map((n) => ((n % 12) + 12) % 12))).sort((a, b) => a - b);
  if (uniquePitchClasses.length < 2) return null;

  const names = useFlats ? NOTE_NAMES_FLAT : NOTE_NAMES_SHARP;

  for (const root of uniquePitchClasses) {
    const intervals = uniquePitchClasses
      .map((pc) => (pc - root + 12) % 12)
      .sort((a, b) => a - b);

    for (const pattern of CHORD_PATTERNS) {
      if (
        intervals.length === pattern.intervals.length &&
        intervals.every((val, idx) => val === pattern.intervals[idx])
      ) {
        const rootName = names[root];
        const lowestNote = Math.min(...notes);
        const bassPc = ((lowestNote % 12) + 12) % 12;
        if (bassPc !== root) {
          return `${rootName} ${pattern.name} / ${names[bassPc]}`;
        }
        return `${rootName} ${pattern.name}`;
      }
    }
  }
  return null;
}

/**
 * QWERTY keyboard mapping centered around Middle C (C4 = 60) so users can test without MIDI connected.
 */
export const QWERTY_TO_MIDI: Record<string, number> = {
  a: 60, // C4
  w: 61, // C#4
  s: 62, // D4
  e: 63, // D#4
  d: 64, // E4
  f: 65, // F4
  t: 66, // F#4
  g: 67, // G4
  y: 68, // G#4
  h: 69, // A4
  u: 70, // A#4
  j: 71, // B4
  k: 72, // C5
  o: 73, // C#5
  l: 74, // D5
  p: 75, // D#5
  ';': 76, // E5
  z: 48, // C3
  x: 50, // D3
  c: 52, // E3
  v: 53, // F3
  b: 55, // G3
  n: 57, // A3
  m: 59, // B3
};
