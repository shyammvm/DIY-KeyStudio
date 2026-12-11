export interface ChordDefinition {
  id: string;
  name: string;
  symbolSuffix: string;
  intervals: number[];
  formula: string;
  mood: string;
  exampleUse: string;
}

export interface ScaleDefinition {
  id: string;
  name: string;
  intervals: number[];
  stepPattern: string;
  degrees: string[];
  mood: string;
  tip: string;
}

export interface IntervalDefinition {
  semitones: number;
  name: string;
  shortName: string;
  quality: string;
  songCue: string;
}

export interface ProgressionDefinition {
  id: string;
  name: string;
  numerals: string[];
  /** Semitone offsets from key root + chord quality id */
  steps: Array<{ degreeLabel: string; offset: number; qualityId: string }>;
  vibe: string;
}

export interface CircleKeyInfo {
  pitchClass: number;
  majorName: string;
  relativeMinor: string;
  accidentals: string;
  useFlats: boolean;
}

export const ROOT_NAMES_SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
export const ROOT_NAMES_FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'] as const;

export const CHORD_DEFINITIONS: ChordDefinition[] = [
  {
    id: 'major',
    name: 'Major Triad',
    symbolSuffix: '',
    intervals: [0, 4, 7],
    formula: '1 – 3 – 5 (Root + 4 st + 3 st)',
    mood: 'Bright, stable, joyful',
    exampleUse: 'Foundation of pop, rock, and classical music.',
  },
  {
    id: 'minor',
    name: 'Minor Triad',
    symbolSuffix: 'm',
    intervals: [0, 3, 7],
    formula: '1 – ♭3 – 5 (Root + 3 st + 4 st)',
    mood: 'Emotional, reflective, serious',
    exampleUse: 'Lower the middle note of a Major triad by 1 key.',
  },
  {
    id: 'diminished',
    name: 'Diminished Triad',
    symbolSuffix: '°',
    intervals: [0, 3, 6],
    formula: '1 – ♭3 – ♭5 (Root + 3 st + 3 st)',
    mood: 'Tense, dramatic, suspenseful',
    exampleUse: 'Naturally occurs on degree vii° of a Major key; resolves strongly.',
  },
  {
    id: 'augmented',
    name: 'Augmented Triad',
    symbolSuffix: '+',
    intervals: [0, 4, 8],
    formula: '1 – 3 – ♯5 (Root + 4 st + 4 st)',
    mood: 'Dreamy, mysterious, unresolved',
    exampleUse: 'Raise the 5th of a Major chord by 1 semitone.',
  },
  {
    id: 'sus2',
    name: 'Suspended 2nd',
    symbolSuffix: 'sus2',
    intervals: [0, 2, 7],
    formula: '1 – 2 – 5 (Root + 2 st + 5 st)',
    mood: 'Open, airy, modern',
    exampleUse: 'Replaces the 3rd with the 2nd; great for shimmering intros.',
  },
  {
    id: 'sus4',
    name: 'Suspended 4th',
    symbolSuffix: 'sus4',
    intervals: [0, 5, 7],
    formula: '1 – 4 – 5 (Root + 5 st + 2 st)',
    mood: 'Expectant, lifting — wants to resolve to Major',
    exampleUse: 'Commonly resolves sus4 → Major on the V chord.',
  },
  {
    id: 'maj7',
    name: 'Major 7th',
    symbolSuffix: 'maj7',
    intervals: [0, 4, 7, 11],
    formula: '1 – 3 – 5 – 7',
    mood: 'Lush, warm, nostalgic, jazzy',
    exampleUse: 'Used constantly in lo-fi, neo-soul, jazz, and ballads.',
  },
  {
    id: 'dom7',
    name: 'Dominant 7th',
    symbolSuffix: '7',
    intervals: [0, 4, 7, 10],
    formula: '1 – 3 – 5 – ♭7',
    mood: 'Bluesy, energetic — pulls strongly home to I',
    exampleUse: 'The classic V7 turnaround chord in blues, jazz, and classical.',
  },
  {
    id: 'min7',
    name: 'Minor 7th',
    symbolSuffix: 'm7',
    intervals: [0, 3, 7, 10],
    formula: '1 – ♭3 – 5 – ♭7',
    mood: 'Smooth, soulful, relaxed',
    exampleUse: 'Essential ii7 and vi7 voicing in R&B and jazz.',
  },
  {
    id: 'm7b5',
    name: 'Half-Diminished 7th',
    symbolSuffix: 'm7♭5',
    intervals: [0, 3, 6, 10],
    formula: '1 – ♭3 – ♭5 – ♭7',
    mood: 'Bittersweet, cinematic tension',
    exampleUse: 'Used as the ii chord in minor-key ii–V–i progressions.',
  },
  {
    id: 'maj9',
    name: 'Major 9th',
    symbolSuffix: 'maj9',
    intervals: [0, 4, 7, 11, 14],
    formula: '1 – 3 – 5 – 7 – 9',
    mood: 'Rich, floating, sophisticated',
    exampleUse: 'Adds the 9th (2nd an octave up) for wide modern color.',
  },
];

export const SCALE_DEFINITIONS: ScaleDefinition[] = [
  {
    id: 'major',
    name: 'Major (Ionian)',
    intervals: [0, 2, 4, 5, 7, 9, 11],
    stepPattern: 'W – W – H – W – W – W – H',
    degrees: ['1', '2', '3', '4', '5', '6', '7'],
    mood: 'Bright, uplifting, consonant',
    tip: 'Notice the half steps (no key between) sit at 3→4 and 7→8.',
  },
  {
    id: 'natural_minor',
    name: 'Natural Minor (Aeolian)',
    intervals: [0, 2, 3, 5, 7, 8, 10],
    stepPattern: 'W – H – W – W – H – W – W',
    degrees: ['1', '2', '♭3', '4', '5', '♭6', '♭7'],
    mood: 'Melancholic, cinematic, soulful',
    tip: 'Every Major scale shares its notes with its relative minor starting on the 6th degree (e.g. C Major ↔ A Minor).',
  },
  {
    id: 'harmonic_minor',
    name: 'Harmonic Minor',
    intervals: [0, 2, 3, 5, 7, 8, 11],
    stepPattern: 'W – H – W – W – H – 1.5 – H',
    degrees: ['1', '2', '♭3', '4', '5', '♭6', '7'],
    mood: 'Dramatic, classical, exotic tension',
    tip: 'Raises the 7th degree by 1 semitone so V becomes a strong Major/7th chord.',
  },
  {
    id: 'pentatonic_major',
    name: 'Major Pentatonic',
    intervals: [0, 2, 4, 7, 9],
    stepPattern: 'W – W – 1.5 – W – 1.5',
    degrees: ['1', '2', '3', '5', '6'],
    mood: 'Open, folk/pop, zero clash notes',
    tip: 'Removes the 4th and 7th degrees — almost any melody you improvise will sound good!',
  },
  {
    id: 'pentatonic_minor',
    name: 'Minor Pentatonic',
    intervals: [0, 3, 5, 7, 10],
    stepPattern: '1.5 – W – W – 1.5 – W',
    degrees: ['1', '♭3', '4', '5', '♭7'],
    mood: 'Rock, pop, blues improvisation staple',
    tip: 'The easiest scale for soloing over minor or blues grooves.',
  },
  {
    id: 'blues',
    name: 'Blues Scale',
    intervals: [0, 3, 5, 6, 7, 10],
    stepPattern: '1.5 – W – H – H – 1.5 – W',
    degrees: ['1', '♭3', '4', '♭5', '5', '♭7'],
    mood: 'Gritty, expressive, classic blues & jazz',
    tip: 'Adds the crunchy ♭5 "blue note" between 4 and 5.',
  },
  {
    id: 'dorian',
    name: 'Dorian Mode',
    intervals: [0, 2, 3, 5, 7, 9, 10],
    stepPattern: 'W – H – W – W – W – H – W',
    degrees: ['1', '2', '♭3', '4', '5', '6', '♭7'],
    mood: 'Cool, jazzy, funky minor',
    tip: 'Natural Minor with a raised natural 6th — favorite of jazz & funk pianists.',
  },
  {
    id: 'mixolydian',
    name: 'Mixolydian Mode',
    intervals: [0, 2, 4, 5, 7, 9, 10],
    stepPattern: 'W – W – H – W – W – H – W',
    degrees: ['1', '2', '3', '4', '5', '6', '♭7'],
    mood: 'Upbeat rock, funk, and dominant-7th groove',
    tip: 'Major scale with a lowered ♭7 — matches Dominant 7th chords perfectly.',
  },
];

export const INTERVAL_DEFINITIONS: IntervalDefinition[] = [
  { semitones: 1, name: 'Minor 2nd', shortName: 'm2', quality: 'Dissonant', songCue: 'Jaws theme' },
  { semitones: 2, name: 'Major 2nd', shortName: 'M2', quality: 'Stepwise', songCue: 'Happy Birthday (1st step)' },
  { semitones: 3, name: 'Minor 3rd', shortName: 'm3', quality: 'Minor / Sad', songCue: 'Greensleeves opening' },
  { semitones: 4, name: 'Major 3rd', shortName: 'M3', quality: 'Major / Bright', songCue: 'When the Saints (1st jump)' },
  { semitones: 5, name: 'Perfect 4th', shortName: 'P4', quality: 'Open / Strong', songCue: 'Here Comes the Bride' },
  { semitones: 6, name: 'Tritone (♭5)', shortName: 'TT', quality: 'Tense', songCue: 'The Simpsons theme' },
  { semitones: 7, name: 'Perfect 5th', shortName: 'P5', quality: 'Power / Stable', songCue: 'Twinkle Twinkle / Star Wars' },
  { semitones: 8, name: 'Minor 6th', shortName: 'm6', quality: 'Bittersweet', songCue: 'The Entertainer (leap)' },
  { semitones: 9, name: 'Major 6th', shortName: 'M6', quality: 'Warm / Soaring', songCue: 'My Bonnie Lies Over the Ocean' },
  { semitones: 10, name: 'Minor 7th', shortName: 'm7', quality: 'Bluesy', songCue: 'Somewhere (West Side Story)' },
  { semitones: 11, name: 'Major 7th', shortName: 'M7', quality: 'Dreamy tension', songCue: 'Take On Me (chorus leap)' },
  { semitones: 12, name: 'Octave', shortName: 'P8', quality: 'Pure unison', songCue: 'Somewhere Over the Rainbow' },
];

export const CIRCLE_OF_FIFTHS: CircleKeyInfo[] = [
  { pitchClass: 0, majorName: 'C', relativeMinor: 'Am', accidentals: '0 sharps / flats', useFlats: false },
  { pitchClass: 7, majorName: 'G', relativeMinor: 'Em', accidentals: '1 sharp (F♯)', useFlats: false },
  { pitchClass: 2, majorName: 'D', relativeMinor: 'Bm', accidentals: '2 sharps (F♯, C♯)', useFlats: false },
  { pitchClass: 9, majorName: 'A', relativeMinor: 'F♯m', accidentals: '3 sharps (F♯, C♯, G♯)', useFlats: false },
  { pitchClass: 4, majorName: 'E', relativeMinor: 'C♯m', accidentals: '4 sharps (F♯, C♯, G♯, D♯)', useFlats: false },
  { pitchClass: 11, majorName: 'B', relativeMinor: 'G♯m', accidentals: '5 sharps', useFlats: false },
  { pitchClass: 6, majorName: 'F♯ / G♭', relativeMinor: 'D♯m / E♭m', accidentals: '6 sharps / 6 flats', useFlats: true },
  { pitchClass: 1, majorName: 'D♭', relativeMinor: 'B♭m', accidentals: '5 flats', useFlats: true },
  { pitchClass: 8, majorName: 'A♭', relativeMinor: 'Fm', accidentals: '4 flats (B♭, E♭, A♭, D♭)', useFlats: true },
  { pitchClass: 3, majorName: 'E♭', relativeMinor: 'Cm', accidentals: '3 flats (B♭, E♭, A♭)', useFlats: true },
  { pitchClass: 10, majorName: 'B♭', relativeMinor: 'Gm', accidentals: '2 flats (B♭, E♭)', useFlats: true },
  { pitchClass: 5, majorName: 'F', relativeMinor: 'Dm', accidentals: '1 flat (B♭)', useFlats: true },
];

export const PROGRESSIONS: ProgressionDefinition[] = [
  {
    id: 'pop-1564',
    name: 'The Pop Anthem (I – V – vi – IV)',
    numerals: ['I', 'V', 'vi', 'IV'],
    steps: [
      { degreeLabel: 'I', offset: 0, qualityId: 'major' },
      { degreeLabel: 'V', offset: 7, qualityId: 'major' },
      { degreeLabel: 'vi', offset: 9, qualityId: 'minor' },
      { degreeLabel: 'IV', offset: 5, qualityId: 'major' },
    ],
    vibe: 'Used in hundreds of pop & rock hits ("Let It Be", "Someone Like You").',
  },
  {
    id: 'jazz-251',
    name: 'Jazz Standard (ii7 – V7 – Imaj7)',
    numerals: ['ii7', 'V7', 'Imaj7', 'Imaj7'],
    steps: [
      { degreeLabel: 'ii7', offset: 2, qualityId: 'min7' },
      { degreeLabel: 'V7', offset: 7, qualityId: 'dom7' },
      { degreeLabel: 'Imaj7', offset: 0, qualityId: 'maj7' },
      { degreeLabel: 'VI7', offset: 9, qualityId: 'dom7' },
    ],
    vibe: 'The single most important harmonic turnaround in jazz piano.',
  },
  {
    id: 'doowop-1645',
    name: '50s Classic (I – vi – IV – V)',
    numerals: ['I', 'vi', 'IV', 'V'],
    steps: [
      { degreeLabel: 'I', offset: 0, qualityId: 'major' },
      { degreeLabel: 'vi', offset: 9, qualityId: 'minor' },
      { degreeLabel: 'IV', offset: 5, qualityId: 'major' },
      { degreeLabel: 'V', offset: 7, qualityId: 'major' },
    ],
    vibe: 'Warm, nostalgic loop ("Stand By Me", "Heart and Soul").',
  },
  {
    id: 'epic-minor',
    name: 'Cinematic Minor (vi – IV – I – V)',
    numerals: ['vi', 'IV', 'I', 'V'],
    steps: [
      { degreeLabel: 'vi', offset: 9, qualityId: 'minor' },
      { degreeLabel: 'IV', offset: 5, qualityId: 'major' },
      { degreeLabel: 'I', offset: 0, qualityId: 'major' },
      { degreeLabel: 'V', offset: 7, qualityId: 'major' },
    ],
    vibe: 'Starts on the minor vi chord for emotional, soundtrack-style lift.',
  },
  {
    id: 'blues-145',
    name: 'Blues / Rock Basics (I7 – IV7 – V7)',
    numerals: ['I7', 'IV7', 'V7', 'I7'],
    steps: [
      { degreeLabel: 'I7', offset: 0, qualityId: 'dom7' },
      { degreeLabel: 'IV7', offset: 5, qualityId: 'dom7' },
      { degreeLabel: 'V7', offset: 7, qualityId: 'dom7' },
      { degreeLabel: 'I7', offset: 0, qualityId: 'dom7' },
    ],
    vibe: 'Dominant 7ths on all three primary chords give instant blues grit.',
  },
];

export const DIATONIC_MAJOR_CHORDS: Array<{ numeral: string; offset: number; qualityId: string }> = [
  { numeral: 'I', offset: 0, qualityId: 'major' },
  { numeral: 'ii', offset: 2, qualityId: 'minor' },
  { numeral: 'iii', offset: 4, qualityId: 'minor' },
  { numeral: 'IV', offset: 5, qualityId: 'major' },
  { numeral: 'V', offset: 7, qualityId: 'major' },
  { numeral: 'vi', offset: 9, qualityId: 'minor' },
  { numeral: 'vii°', offset: 11, qualityId: 'diminished' },
];

