import type { FingerNumber, Hand, LessonNoteEvent } from '../types/music';

function clampFinger(n: number): FingerNumber {
  if (n <= 1) return 1;
  if (n >= 5) return 5;
  return n as FingerNumber;
}

const MAX_ONE_HAND_CHORD_SPAN = 14; // Major 9th — anything wider cannot be played by one hand simultaneously

function estimateCompactChordFingers(sortedMidis: number[], hand: 'left' | 'right'): FingerNumber[] {
  const count = sortedMidis.length;
  if (count === 0) return [];
  if (count === 1) return [hand === 'right' ? 1 : 5];

  if (count === 2) {
    const span = sortedMidis[1] - sortedMidis[0];
    if (hand === 'right') {
      if (span <= 2) return [1, 2];
      if (span <= 4) return [1, 3];
      if (span <= 6) return [1, 4];
      return [1, 5];
    } else {
      if (span <= 2) return [2, 1];
      if (span <= 4) return [3, 1];
      if (span <= 6) return [4, 1];
      return [5, 1];
    }
  }

  if (count === 3) {
    const lowGap = sortedMidis[1] - sortedMidis[0];
    const highGap = sortedMidis[2] - sortedMidis[1];
    if (hand === 'right') {
      if (highGap >= 5 && lowGap <= 4) return [1, 2, 5];
      return [1, 3, 5];
    } else {
      if (lowGap >= 5 && highGap <= 4) return [5, 2, 1];
      return [5, 3, 1];
    }
  }

  if (count === 4) {
    return hand === 'right' ? [1, 2, 3, 5] : [5, 3, 2, 1];
  }

  return hand === 'right' ? [1, 2, 3, 4, 5] : [5, 4, 3, 2, 1];
}

function estimateChordFingers(
  sortedMidis: number[],
  hand: 'left' | 'right'
): Array<FingerNumber | undefined> {
  const count = sortedMidis.length;
  if (count === 0) return [];
  if (count <= 5 && sortedMidis[count - 1] - sortedMidis[0] <= MAX_ONE_HAND_CHORD_SPAN) {
    return estimateCompactChordFingers(sortedMidis, hand);
  }

  // Dense or wide transcribed chord: finger the largest playable cluster (<= 5 notes, <= 12 semitones)
  let bestStart = 0;
  let bestEnd = 0;
  for (let i = 0; i < count; i++) {
    let j = i;
    while (j + 1 < count && j + 1 - i < 5 && sortedMidis[j + 1] - sortedMidis[i] <= 12) {
      j++;
    }
    if (j - i > bestEnd - bestStart) {
      bestStart = i;
      bestEnd = j;
    }
  }

  const clusterFingers = estimateCompactChordFingers(
    sortedMidis.slice(bestStart, bestEnd + 1),
    hand
  );
  return sortedMidis.map((_, idx) =>
    idx >= bestStart && idx <= bestEnd ? clusterFingers[idx - bestStart] : undefined
  );
}

function offsetToFingerRight(semitonesFromThumb: number): FingerNumber {
  if (semitonesFromThumb <= 0) return 1;
  if (semitonesFromThumb <= 2) return 2;
  if (semitonesFromThumb <= 4) return 3;
  if (semitonesFromThumb <= 6) return 4;
  return 5;
}

function offsetToFingerLeft(semitonesBelowThumb: number): FingerNumber {
  if (semitonesBelowThumb <= 0) return 1;
  if (semitonesBelowThumb <= 2) return 2;
  if (semitonesBelowThumb <= 4) return 3;
  if (semitonesBelowThumb <= 6) return 4;
  return 5;
}

/**
 * Estimates ergonomic piano fingerings (1-5) for a sequence of LessonNoteEvents.
 * Preserves any event that already has explicit `fingers` matching its `notes` length.
 */
export function assignFingeringToEvents(events: LessonNoteEvent[]): LessonNoteEvent[] {
  let rhThumbMidi: number | null = null;
  let lhThumbMidi: number | null = null;
  let prevRhMidi: number | null = null;
  let prevRhFinger: FingerNumber | null = null;
  let prevLhMidi: number | null = null;
  let prevLhFinger: FingerNumber | null = null;

  return events.map((ev, evIdx) => {
    if (ev.fingers && ev.fingers.length === ev.notes.length) {
      // Update tracking state from explicit fingerings so subsequent events stay coherent
      ev.notes.forEach((midi, idx) => {
        const f = ev.fingers![idx];
        if (!f) return;
        const isLeft = ev.hand === 'left' || (ev.hand === 'both' && midi < 60);
        if (isLeft) {
          lhThumbMidi = midi + (f - 1) * 2;
          prevLhMidi = midi;
          prevLhFinger = f;
        } else {
          rhThumbMidi = midi - (f - 1) * 2;
          prevRhMidi = midi;
          prevRhFinger = f;
        }
      });
      return ev;
    }

    const rhIndices: number[] = [];
    const lhIndices: number[] = [];

    ev.notes.forEach((midi, idx) => {
      const isLeft: boolean =
        ev.hand === 'left' ? true : ev.hand === 'right' ? false : midi < 60;
      if (isLeft) lhIndices.push(idx);
      else rhIndices.push(idx);
    });

    const resultFingers: Array<FingerNumber | undefined> = new Array(ev.notes.length).fill(undefined);

    // Process Right Hand notes
    if (rhIndices.length > 1) {
      const sorted = [...rhIndices].sort((a, b) => ev.notes[a] - ev.notes[b]);
      const chordFingers = estimateChordFingers(
        sorted.map((i) => ev.notes[i]),
        'right'
      );
      sorted.forEach((origIdx, pos) => {
        resultFingers[origIdx] = chordFingers[pos];
      });
      const firstFingerIdx = chordFingers.findIndex((f) => f !== undefined);
      const lastFingerIdx = chordFingers.length - 1 - [...chordFingers].reverse().findIndex((f) => f !== undefined);
      if (firstFingerIdx >= 0) {
        rhThumbMidi = ev.notes[sorted[firstFingerIdx]];
        prevRhMidi = ev.notes[sorted[lastFingerIdx]];
        prevRhFinger = chordFingers[lastFingerIdx] ?? null;
      }
    } else if (rhIndices.length === 1) {
      const idx = rhIndices[0];
      const midi = ev.notes[idx];

      if (rhThumbMidi === null) {
        // Look ahead slightly to pick a comfortable initial 5-finger anchor
        const lookahead = events
          .slice(evIdx, evIdx + 6)
          .flatMap((e) => e.notes)
          .filter((n) => (ev.hand === 'right' ? true : n >= 60));
        const minAhead = lookahead.length > 0 ? Math.min(...lookahead) : midi;
        rhThumbMidi = Math.min(midi, minAhead);
        if (midi - rhThumbMidi > 8) rhThumbMidi = midi - 2;
      }

      let diff = midi - rhThumbMidi;
      if (diff < 0) {
        // Stepping/jumping down below thumb
        if (prevRhMidi !== null && prevRhMidi - midi <= 3 && prevRhFinger === 1) {
          // Cross finger 2 or 3 over thumb
          const finger: FingerNumber = prevRhMidi - midi <= 2 ? 2 : 3;
          rhThumbMidi = midi - (finger === 2 ? 2 : 4);
          diff = midi - rhThumbMidi;
        } else {
          rhThumbMidi = midi;
          diff = 0;
        }
      } else if (diff > 9) {
        // Stepping/jumping above pinky
        if (prevRhMidi !== null && midi - prevRhMidi <= 3 && prevRhFinger && prevRhFinger >= 4) {
          // Thumb-under shift
          rhThumbMidi = midi;
          diff = 0;
        } else {
          rhThumbMidi = midi - 7;
          diff = 7;
        }
      }

      let finger = offsetToFingerRight(diff);
      if (prevRhMidi !== null && prevRhFinger !== null && midi !== prevRhMidi && finger === prevRhFinger) {
        finger = clampFinger(midi > prevRhMidi ? finger + 1 : finger - 1);
      }

      resultFingers[idx] = finger;
      prevRhMidi = midi;
      prevRhFinger = finger;
    }

    // Process Left Hand notes
    if (lhIndices.length > 1) {
      const sorted = [...lhIndices].sort((a, b) => ev.notes[a] - ev.notes[b]);
      const chordFingers = estimateChordFingers(
        sorted.map((i) => ev.notes[i]),
        'left'
      );
      sorted.forEach((origIdx, pos) => {
        resultFingers[origIdx] = chordFingers[pos];
      });
      const firstFingerIdx = chordFingers.findIndex((f) => f !== undefined);
      const lastFingerIdx = chordFingers.length - 1 - [...chordFingers].reverse().findIndex((f) => f !== undefined);
      if (firstFingerIdx >= 0) {
        lhThumbMidi = ev.notes[sorted[lastFingerIdx]];
        prevLhMidi = ev.notes[sorted[firstFingerIdx]];
        prevLhFinger = chordFingers[firstFingerIdx] ?? null;
      }
    } else if (lhIndices.length === 1) {
      const idx = lhIndices[0];
      const midi = ev.notes[idx];

      if (lhThumbMidi === null) {
        const lookahead = events
          .slice(evIdx, evIdx + 6)
          .flatMap((e) => e.notes)
          .filter((n) => (ev.hand === 'left' ? true : n < 60));
        const maxAhead = lookahead.length > 0 ? Math.max(...lookahead) : midi;
        lhThumbMidi = Math.max(midi, maxAhead);
        if (lhThumbMidi - midi > 8) lhThumbMidi = midi + 2;
      }

      let diff = lhThumbMidi - midi;
      if (diff < 0) {
        if (prevLhMidi !== null && midi - prevLhMidi <= 3 && prevLhFinger === 1) {
          const finger: FingerNumber = midi - prevLhMidi <= 2 ? 2 : 3;
          lhThumbMidi = midi + (finger === 2 ? 2 : 4);
          diff = lhThumbMidi - midi;
        } else {
          lhThumbMidi = midi;
          diff = 0;
        }
      } else if (diff > 9) {
        if (prevLhMidi !== null && prevLhMidi - midi <= 3 && prevLhFinger && prevLhFinger >= 4) {
          lhThumbMidi = midi;
          diff = 0;
        } else {
          lhThumbMidi = midi + 7;
          diff = 7;
        }
      }

      let finger = offsetToFingerLeft(diff);
      if (prevLhMidi !== null && prevLhFinger !== null && midi !== prevLhMidi && finger === prevLhFinger) {
        finger = clampFinger(midi < prevLhMidi ? finger + 1 : finger - 1);
      }

      resultFingers[idx] = finger;
      prevLhMidi = midi;
      prevLhFinger = finger;
    }

    return {
      ...ev,
      fingers: resultFingers,
    };
  });
}

/**
 * Helper to resolve per-note hand ('left' | 'right') for a given event.
 */
export function resolveNoteHands(notes: number[], hand: Hand): Array<'left' | 'right'> {
  return notes.map((midi) => {
    if (hand === 'left') return 'left';
    if (hand === 'right') return 'right';
    return midi < 60 ? 'left' : 'right';
  });
}

