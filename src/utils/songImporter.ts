import type { Hand, Lesson, LessonNoteEvent, LessonLevel } from '../types/music';
import { assignFingeringToEvents } from './fingering';
import { KEYBOARD_61_MAX_MIDI, KEYBOARD_61_MIN_MIDI, noteNameToMidi } from './musicTheory';

export interface CustomSongOptions {
  title: string;
  subtitle?: string;
  level: LessonLevel;
  bpm: number;
  timeSignature: [number, number];
  useFlats?: boolean;
}

function computeFocusRange(events: LessonNoteEvent[]): [number, number] {
  const allNotes = events.flatMap((e) => e.notes);
  if (allNotes.length === 0) return [55, 76];
  const min = Math.max(KEYBOARD_61_MIN_MIDI, Math.min(...allNotes) - 3);
  const max = Math.min(KEYBOARD_61_MAX_MIDI, Math.max(...allNotes) + 3);
  return [min, Math.max(min + 12, max)];
}

function detectOverallHand(events: LessonNoteEvent[]): Hand {
  const hasLeft = events.some((e) => e.hand === 'left' || e.hand === 'both');
  const hasRight = events.some((e) => e.hand === 'right' || e.hand === 'both');
  if (hasLeft && hasRight) return 'both';
  return hasLeft ? 'left' : 'right';
}

/**
 * Parses simple space/bar-separated note text into a playable Lesson.
 * Syntax examples:
 *   "C4 D4 E4 C4 | C4 E4 G4:2 | C4+E4+G4:2 | R:1"
 */
export function parseSimpleSongText(
  text: string,
  options: CustomSongOptions
): { lesson: Lesson | null; error?: string } {
  const cleaned = text.replace(/\|/g, ' ').trim();
  if (!cleaned) {
    return { lesson: null, error: 'Enter at least one note (e.g., C4 D4 E4 G4:2).' };
  }

  const tokens = cleaned.split(/\s+/);
  const id = `custom-${Date.now()}`;
  const events: LessonNoteEvent[] = [];
  let beat = 0;

  for (let i = 0; i < tokens.length; i++) {
    const raw = tokens[i];
    const [pitchPart, durPart] = raw.split(':');
    const dur = durPart ? Number(durPart) : 1;

    if (!Number.isFinite(dur) || dur <= 0 || dur > 8) {
      return { lesson: null, error: `Invalid duration in token "${raw}". Use e.g. C4:0.5, C4:1, C4:2.` };
    }

    if (/^(R|REST|_)$/i.test(pitchPart)) {
      beat += dur;
      continue;
    }

    const noteTokens = pitchPart.split('+').filter(Boolean);
    if (noteTokens.length === 0) {
      return { lesson: null, error: `Could not parse token "${raw}".` };
    }

    const notes: number[] = [];
    for (const nt of noteTokens) {
      const midi = noteNameToMidi(nt);
      if (midi === null) {
        return {
          lesson: null,
          error: `Unknown note "${nt}" in "${raw}". Use format like C4, F#4, Bb3, or R for rest.`,
        };
      }
      notes.push(midi);
    }

    const minN = Math.min(...notes);
    const maxN = Math.max(...notes);
    const hand: Hand = minN < 60 && maxN >= 60 ? 'both' : maxN < 60 ? 'left' : 'right';

    events.push({
      id: `${id}-${events.length}`,
      notes,
      startBeat: beat,
      durationBeats: dur,
      hand,
    });
    beat += dur;
  }

  if (events.length === 0) {
    return { lesson: null, error: 'Song contains only rests — add some playable notes.' };
  }

  const lesson: Lesson = {
    id,
    level: options.level,
    category: 'Repertoire',
    module: 'Custom Songs',
    title: options.title.trim() || 'My Custom Song',
    subtitle: options.subtitle?.trim() || `${events.length} steps • Custom practice piece`,
    hand: detectOverallHand(events),
    timeSignature: options.timeSignature,
    defaultBpm: options.bpm,
    minBpm: 40,
    maxBpm: 180,
    focusRange: computeFocusRange(events),
    useFlats: options.useFlats,
    tip: 'Custom song loaded for this session. Try Wait Mode first, then Metronome Flow!',
    events: assignFingeringToEvents(events),
  };

  return { lesson };
}

function quantizeBeat(beat: number): number {
  return Math.round(beat * 4) / 4; // Quarter-beat (16th-note) grid
}

function quantizeDuration(beats: number): number {
  const allowed = [0.5, 1, 1.5, 2, 3, 4];
  let best = 1;
  let minDiff = Infinity;
  for (const a of allowed) {
    const d = Math.abs(beats - a);
    if (d < minDiff) {
      minDiff = d;
      best = a;
    }
  }
  return best;
}

/**
 * Parses a Standard MIDI File (.mid / .midi) ArrayBuffer (Format 0 or 1) into a playable Lesson.
 */
export function parseMidiFile(
  buffer: ArrayBuffer,
  options: CustomSongOptions & { maxEvents?: number }
): { lesson: Lesson | null; error?: string } {
  const bytes = new Uint8Array(buffer);
  let pos = 0;

  const readStr = (len: number) => {
    let s = '';
    for (let i = 0; i < len && pos + i < bytes.length; i++) {
      s += String.fromCharCode(bytes[pos + i]);
    }
    pos += len;
    return s;
  };
  const readU32 = () => {
    const v =
      (bytes[pos] << 24) |
      (bytes[pos + 1] << 16) |
      (bytes[pos + 2] << 8) |
      bytes[pos + 3];
    pos += 4;
    return v >>> 0;
  };
  const readU16 = () => {
    const v = (bytes[pos] << 8) | bytes[pos + 1];
    pos += 2;
    return v;
  };

  if (bytes.length < 14 || readStr(4) !== 'MThd') {
    return { lesson: null, error: 'Not a valid Standard MIDI (.mid) file.' };
  }

  const headerLen = readU32();
  const format = readU16();
  const numTracks = readU16();
  const division = readU16();
  pos = 8 + headerLen;

  if (format > 1 || (division & 0x8000) !== 0) {
    return {
      lesson: null,
      error: 'Unsupported MIDI timing format (SMPTE or Format 2). Use a standard Format 0 or 1 .mid file.',
    };
  }

  const ppq = division || 480;
  let detectedBpm = options.bpm;
  let detectedTimeSig: [number, number] = options.timeSignature;
  let foundMetaTempo = false;
  let foundMetaTimeSig = false;

  interface RawNote {
    midi: number;
    startTick: number;
    endTick: number;
    sustain: boolean;
  }

  const rawNotes: RawNote[] = [];
  const globalPedalEvents: Array<{ tick: number; down: boolean }> = [];

  for (let t = 0; t < numTracks && pos + 8 <= bytes.length; t++) {
    const chunkId = readStr(4);
    const trackLen = readU32();
    const trackEnd = Math.min(bytes.length, pos + trackLen);

    if (chunkId !== 'MTrk') {
      pos = trackEnd;
      continue;
    }

    const readVarLen = () => {
      let val = 0;
      while (pos < trackEnd) {
        const b = bytes[pos++];
        val = (val << 7) | (b & 0x7f);
        if ((b & 0x80) === 0) break;
      }
      return val;
    };

    let tick = 0;
    let runningStatus = 0;
    const activeStarts = new Map<string, { startTick: number; sustain: boolean }>();
    const pedalDownByChannel = new Map<number, boolean>();
    const sustainedPendingOff = new Map<string, { midi: number; startTick: number }>();

    while (pos < trackEnd) {
      const delta = readVarLen();
      tick += delta;
      if (pos >= trackEnd) break;

      let status = bytes[pos];
      if (status < 0x80) {
        status = runningStatus;
      } else {
        pos++;
        if (status < 0xf0) {
          runningStatus = status;
        }
      }

      if (status === 0xff) {
        const metaType = bytes[pos++];
        const len = readVarLen();
        if (metaType === 0x51 && len === 3 && !foundMetaTempo && pos + 3 <= trackEnd) {
          const usPerBeat = (bytes[pos] << 16) | (bytes[pos + 1] << 8) | bytes[pos + 2];
          if (usPerBeat > 0) {
            detectedBpm = Math.max(40, Math.min(180, Math.round(60_000_000 / usPerBeat)));
            foundMetaTempo = true;
          }
        } else if (metaType === 0x58 && len >= 2 && !foundMetaTimeSig && pos + 2 <= trackEnd) {
          const num = bytes[pos];
          const den = Math.pow(2, bytes[pos + 1]);
          if (num > 0 && den > 0) {
            detectedTimeSig = [num, den];
            foundMetaTimeSig = true;
          }
        }
        pos = Math.min(trackEnd, pos + len);
      } else if (status === 0xf0 || status === 0xf7) {
        const len = readVarLen();
        pos = Math.min(trackEnd, pos + len);
      } else {
        const cmd = status & 0xf0;
        const ch = status & 0x0f;
        const d1 = bytes[pos++];
        const d2 = cmd === 0xc0 || cmd === 0xd0 ? 0 : bytes[pos++];

        if (ch === 9) continue;

        const key = `${ch}:${d1}`;
        const pedalDown = pedalDownByChannel.get(ch) ?? false;

        if (cmd === 0xb0 && d1 === 64) {
          const nextDown = d2 >= 64;
          pedalDownByChannel.set(ch, nextDown);
          globalPedalEvents.push({ tick, down: nextDown });
          if (!nextDown) {
            sustainedPendingOff.forEach((pending, sKey) => {
              if (sKey.startsWith(`${ch}:`)) {
                sustainedPendingOff.delete(sKey);
                rawNotes.push({
                  midi: pending.midi,
                  startTick: pending.startTick,
                  endTick: Math.max(pending.startTick + ppq / 4, tick),
                  sustain: true,
                });
              }
            });
          }
        } else if (cmd === 0x90 && d2 > 0) {
          const prevSustained = sustainedPendingOff.get(key);
          if (prevSustained) {
            sustainedPendingOff.delete(key);
            rawNotes.push({
              midi: prevSustained.midi,
              startTick: prevSustained.startTick,
              endTick: Math.max(prevSustained.startTick + ppq / 4, tick),
              sustain: true,
            });
          }
          if (!activeStarts.has(key)) {
            activeStarts.set(key, { startTick: tick, sustain: pedalDown });
          }
        } else if (cmd === 0x80 || (cmd === 0x90 && d2 === 0)) {
          const active = activeStarts.get(key);
          if (active !== undefined) {
            activeStarts.delete(key);
            if (pedalDown) {
              sustainedPendingOff.set(key, { midi: d1, startTick: active.startTick });
            } else {
              rawNotes.push({
                midi: d1,
                startTick: active.startTick,
                endTick: Math.max(active.startTick + ppq / 4, tick),
                sustain: active.sustain,
              });
            }
          }
        }
      }
    }

    // Flush any trailing open or sustained notes at end of track
    activeStarts.forEach((active, key) => {
      const midi = Number(key.split(':')[1]);
      rawNotes.push({
        midi,
        startTick: active.startTick,
        endTick: Math.max(active.startTick + ppq / 2, tick),
        sustain: active.sustain,
      });
    });
    sustainedPendingOff.forEach((pending) => {
      rawNotes.push({
        midi: pending.midi,
        startTick: pending.startTick,
        endTick: Math.max(pending.startTick + ppq / 4, tick),
        sustain: true,
      });
    });

    pos = trackEnd;
  }

  // Apply global CC64 sustain timeline if pedal was on another Format 1 track
  if (globalPedalEvents.length > 0) {
    globalPedalEvents.sort((a, b) => a.tick - b.tick);
    for (const rn of rawNotes) {
      if (rn.sustain) continue;
      let isPedalAtEnd = false;
      let releaseTick = rn.endTick;
      for (const pe of globalPedalEvents) {
        if (pe.tick <= rn.endTick) {
          isPedalAtEnd = pe.down;
        } else if (isPedalAtEnd && !pe.down) {
          releaseTick = pe.tick;
          break;
        }
      }
      if (isPedalAtEnd) {
        rn.sustain = true;
        rn.endTick = Math.max(rn.endTick, releaseTick);
      }
    }
  }

  if (rawNotes.length === 0) {
    return { lesson: null, error: 'No pitched piano notes were found in this MIDI file.' };
  }

  // Group notes into quantized beat buckets (simultaneous notes become chords)
  const minTick = Math.min(...rawNotes.map((n) => n.startTick));
  const grouped = new Map<number, { notes: Set<number>; maxDurBeats: number; sustain: boolean }>();

  for (const rn of rawNotes) {
    const startBeat = quantizeBeat((rn.startTick - minTick) / ppq);
    const durBeats = quantizeDuration((rn.endTick - rn.startTick) / ppq);

    // Clamp into 61-key range by octave shifting if needed
    let midi = rn.midi;
    while (midi < KEYBOARD_61_MIN_MIDI) midi += 12;
    while (midi > KEYBOARD_61_MAX_MIDI) midi -= 12;

    const bucket = grouped.get(startBeat) ?? {
      notes: new Set<number>(),
      maxDurBeats: durBeats,
      sustain: rn.sustain,
    };
    bucket.notes.add(midi);
    bucket.maxDurBeats = Math.max(bucket.maxDurBeats, durBeats);
    bucket.sustain = bucket.sustain || rn.sustain;
    grouped.set(startBeat, bucket);
  }

  const sortedBeats = Array.from(grouped.keys()).sort((a, b) => a - b);
  const limitedBeats = options.maxEvents ? sortedBeats.slice(0, options.maxEvents) : sortedBeats;

  const id = `midi-${Date.now()}`;
  const events: LessonNoteEvent[] = limitedBeats.map((beat, idx) => {
    const entry = grouped.get(beat)!;
    const notes = Array.from(entry.notes).sort((a, b) => a - b);
    const minN = Math.min(...notes);
    const maxN = Math.max(...notes);
    const hand: Hand = minN < 60 && maxN >= 60 ? 'both' : maxN < 60 ? 'left' : 'right';
    return {
      id: `${id}-${idx}`,
      notes,
      startBeat: beat,
      durationBeats: entry.maxDurBeats,
      hand,
      sustain: entry.sustain,
    };
  });

  const lesson: Lesson = {
    id,
    level: options.level,
    category: 'Repertoire',
    module: 'Custom Songs',
    title: options.title.trim() || 'Imported MIDI Song',
    subtitle: options.subtitle?.trim() || `${events.length} steps • Imported from .mid`,
    hand: detectOverallHand(events),
    timeSignature: detectedTimeSig,
    defaultBpm: foundMetaTempo ? detectedBpm : options.bpm,
    minBpm: 40,
    maxBpm: 180,
    focusRange: computeFocusRange(events),
    useFlats: options.useFlats,
    tip: 'Imported MIDI song ready for practice. Start with Wait Mode to learn the notes, then try Metronome Flow!',
    events: assignFingeringToEvents(events),
  };

  return { lesson };
}

/**
 * Formats a Lesson into a clean TypeScript snippet using note names so users can also paste it into src/data/lessons.ts.
 */
export function formatLessonAsTsSnippet(lesson: Lesson): string {
  return JSON.stringify(lesson, null, 2);
}

export function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary);
}

function writeVarLen(value: number): number[] {
  let v = Math.max(0, Math.floor(value));
  const out = [v & 0x7f];
  while ((v >>= 7) > 0) {
    out.unshift((v & 0x7f) | 0x80);
  }
  return out;
}

/**
 * Encodes a Lesson into a Standard MIDI File (Format 0) base64 string.
 */
export function encodeLessonToMidiBase64(lesson: Lesson): string {
  const ppq = 480;
  const tempoUs = Math.round(60_000_000 / Math.max(30, lesson.defaultBpm || 80));

  interface RawEvt {
    tick: number;
    bytes: number[];
  }
  const rawEvents: RawEvt[] = [
    {
      tick: 0,
      bytes: [0xff, 0x51, 0x03, (tempoUs >> 16) & 0xff, (tempoUs >> 8) & 0xff, tempoUs & 0xff],
    },
  ];

  for (const ev of lesson.events) {
    const startTick = Math.max(0, Math.round(ev.startBeat * ppq));
    const endTick = Math.max(startTick + 60, Math.round((ev.startBeat + ev.durationBeats) * ppq));
    for (const midi of ev.notes) {
      const note = Math.max(21, Math.min(108, midi));
      rawEvents.push({ tick: startTick, bytes: [0x90, note, 88] });
      rawEvents.push({ tick: endTick, bytes: [0x80, note, 0] });
    }
  }

  rawEvents.sort((a, b) => a.tick - b.tick);

  const trackBytes: number[] = [];
  let prevTick = 0;
  for (const re of rawEvents) {
    const delta = Math.max(0, re.tick - prevTick);
    prevTick = re.tick;
    trackBytes.push(...writeVarLen(delta), ...re.bytes);
  }
  trackBytes.push(0x00, 0xff, 0x2f, 0x00); // End of track

  const header = [
    0x4d, 0x54, 0x68, 0x64, // MThd
    0x00, 0x00, 0x00, 0x06, // length 6
    0x00, 0x00, // format 0
    0x00, 0x01, // 1 track
    (ppq >> 8) & 0xff,
    ppq & 0xff,
  ];

  const tLen = trackBytes.length;
  const trackHeader = [
    0x4d, 0x54, 0x72, 0x6b, // MTrk
    (tLen >> 24) & 0xff,
    (tLen >> 16) & 0xff,
    (tLen >> 8) & 0xff,
    tLen & 0xff,
  ];

  const smf = new Uint8Array([...header, ...trackHeader, ...trackBytes]);
  return arrayBufferToBase64(smf.buffer);
}

