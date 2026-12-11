import React, { useEffect, useMemo, useRef } from 'react';
import type { EventPerformance, Lesson, PracticeMode } from '../types/music';
import { isBlackKey, midiToNoteName } from '../utils/musicTheory';

interface BeatTimelineProps {
  lesson: Lesson;
  mode: PracticeMode;
  currentStepIndex: number;
  currentBeat: number;
  isPlaying: boolean;
  isPaused: boolean;
  countInBeatsLeft: number | null;
  performances: Record<string, EventPerformance>;
  scrollOffsetBeats?: number;
  onScrollOffsetChange?: (nextOffsetBeats: number) => void;
  onJumpToStep?: (stepIndex: number) => void;
}

const PIXELS_PER_BEAT = 96;
const PLAYHEAD_X = 120;
const TRACK_HEIGHT = 152;
const TOP_PAD = 20;
const BOTTOM_PAD = 8;

export const BeatTimeline: React.FC<BeatTimelineProps> = ({
  lesson,
  mode,
  currentStepIndex,
  currentBeat,
  isPlaying,
  isPaused,
  countInBeatsLeft,
  performances,
  scrollOffsetBeats = 0,
  onScrollOffsetChange,
  onJumpToStep,
}) => {
  const dragRef = useRef<{ startX: number; startOffset: number; moved: boolean } | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);

  const beatsPerMeasure = lesson.timeSignature[0];
  const lastEvent = lesson.events[lesson.events.length - 1];
  const totalBeats = lastEvent ? lastEvent.startBeat + lastEvent.durationBeats + 2 : 16;
  const useFlats = Boolean(lesson.useFlats);

  const activeEvent = lesson.events[currentStepIndex];
  const focusBeat =
    mode === 'wait'
      ? activeEvent
        ? activeEvent.startBeat
        : totalBeats
      : Math.max(0, currentBeat);

  const viewBeat = Math.max(0, Math.min(totalBeats, focusBeat + scrollOffsetBeats));
  const beatToX = (b: number) => PLAYHEAD_X + (b - viewBeat) * PIXELS_PER_BEAT;
  const playheadX = beatToX(focusBeat);

  const measureCount = Math.ceil(totalBeats / beatsPerMeasure) + 1;
  const windowMinBeat = viewBeat - 4;
  const windowMaxBeat = viewBeat + 22;

  // Precompute next startBeat for the same MIDI note so sustained bars never collide visually on the same lane
  const nextSameNoteStart = useMemo(() => {
    const map = new Map<string, number>();
    const lastSeen = new Map<number, number>();
    for (let i = lesson.events.length - 1; i >= 0; i--) {
      const ev = lesson.events[i];
      for (const n of ev.notes) {
        const nextBeat = lastSeen.get(n);
        if (nextBeat !== undefined) {
          map.set(`${ev.id}:${n}`, nextBeat);
        }
        lastSeen.set(n, ev.startBeat);
      }
    }
    return map;
  }, [lesson.events]);

  const visibleEvents = useMemo(() => {
    const res: Array<{ ev: Lesson['events'][number]; idx: number }> = [];
    for (let i = 0; i < lesson.events.length; i++) {
      const ev = lesson.events[i];
      if (ev.startBeat + ev.durationBeats < windowMinBeat) continue;
      if (ev.startBeat > windowMaxBeat) break;
      res.push({ ev, idx: i });
    }
    return res;
  }, [lesson.events, windowMinBeat, windowMaxBeat]);

  const startBeatGrid = Math.max(0, Math.floor(windowMinBeat));
  const endBeatGrid = Math.min(measureCount * beatsPerMeasure, Math.ceil(windowMaxBeat));

  const { minMidi, maxMidi } = useMemo(() => {
    const allNotes = lesson.events.flatMap((e) => e.notes);
    if (allNotes.length === 0) return { minMidi: 58, maxMidi: 74 };
    const lo = Math.min(...allNotes);
    const hi = Math.max(...allNotes);
    const span = hi - lo;
    const padLow = span < 10 ? Math.floor((12 - span) / 2) : 2;
    const padHigh = span < 10 ? Math.ceil((12 - span) / 2) : 2;
    return { minMidi: lo - padLow, maxMidi: hi + padHigh };
  }, [lesson.events]);

  const usableHeight = TRACK_HEIGHT - TOP_PAD - BOTTOM_PAD;
  const pitchSpan = Math.max(1, maxMidi - minMidi);
  const pillHeight = Math.max(15, Math.min(24, Math.floor(usableHeight / Math.max(6, pitchSpan * 0.65))));

  const getNoteTop = (midi: number): number => {
    const norm = (maxMidi - midi) / pitchSpan;
    return TOP_PAD + norm * Math.max(10, usableHeight - pillHeight);
  };

  const progressPct =
    lesson.events.length > 0
      ? Math.min(
          100,
          Math.round(
            ((mode === 'wait' ? currentStepIndex : Object.keys(performances).length) /
              lesson.events.length) *
              100
          )
        )
      : 0;

  useEffect(() => {
    const el = trackRef.current;
    if (!el || !onScrollOffsetChange) return;
    const onWheel = (e: WheelEvent) => {
      const deltaPx = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (Math.abs(deltaPx) < 0.5) return;
      e.preventDefault();
      const deltaBeats = deltaPx / PIXELS_PER_BEAT;
      const minOff = -focusBeat;
      const maxOff = totalBeats - focusBeat;
      onScrollOffsetChange(Math.max(minOff, Math.min(maxOff, scrollOffsetBeats + deltaBeats)));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [onScrollOffsetChange, scrollOffsetBeats, focusBeat, totalBeats]);

  const clampScrollOffset = (nextOffset: number) => {
    const minOff = -focusBeat;
    const maxOff = totalBeats - focusBeat;
    return Math.max(minOff, Math.min(maxOff, nextOffset));
  };

  return (
    <div
      style={{
        position: 'relative',
        background: 'var(--bg-panel)',
        border: '1px solid var(--border-subtle)',
        borderRadius: '10px',
        padding: '8px 12px',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        gap: '6px',
      }}
    >
      {/* Compact Header strip */}
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '8px', zIndex: 5 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '10.5px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-secondary)' }}>
            Note Highway
          </span>
          <span
            style={{
              fontSize: '10.5px',
              padding: '1px 7px',
              borderRadius: '999px',
              background: 'rgba(56, 189, 248, 0.12)',
              color: 'var(--accent-cyan)',
              fontWeight: 600,
            }}
          >
            {lesson.timeSignature[0]}/{lesson.timeSignature[1]}
          </span>
          <div style={{ display: 'flex', gap: '8px', fontSize: '10px', color: 'var(--text-muted)' }}>
            <span style={{ color: '#38bdf8' }}>■ Right Hand</span>
            <span style={{ color: '#a78bfa' }}>■ Left Hand</span>
            <span style={{ color: '#10b981' }}>■ Hit</span>
          </div>
          {activeEvent?.hint && (
            <span style={{ fontSize: '11px', color: '#fcd34d', fontWeight: 600 }}>
              • {activeEvent.hint}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '11.5px', color: 'var(--text-secondary)' }}>
          {Math.abs(scrollOffsetBeats) > 0.1 && onScrollOffsetChange && (
            <button
              onClick={() => onScrollOffsetChange(0)}
              style={{
                padding: '2px 8px',
                borderRadius: '6px',
                border: '1px solid rgba(56, 189, 248, 0.5)',
                background: 'rgba(56, 189, 248, 0.18)',
                color: '#7dd3fc',
                fontSize: '10.5px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Follow Playhead
            </button>
          )}
          <span style={{ fontWeight: 700, color: '#cbd5e1' }}>{progressPct}%</span>
          <span>
            {mode === 'wait'
              ? `Step ${Math.min(currentStepIndex + 1, lesson.events.length)}/${lesson.events.length}`
              : isPlaying
                ? `Beat ${Math.max(1, Math.floor(currentBeat) + 1)}`
                : isPaused
                  ? `Paused @ Beat ${Math.max(1, Math.floor(currentBeat) + 1)}`
                  : 'Ready'}
          </span>
        </div>
      </div>

      {/* Scrolling & Windowed Piano Roll Track */}
      <div
        ref={trackRef}
        style={{
          position: 'relative',
          height: `${TRACK_HEIGHT}px`,
          background: 'linear-gradient(180deg, #070b12 0%, #0b111c 100%)',
          borderRadius: '8px',
          border: '1px solid rgba(148, 163, 184, 0.16)',
          overflow: 'hidden',
          cursor: 'grab',
          userSelect: 'none',
        }}
        onPointerDown={(e) => {
          dragRef.current = { startX: e.clientX, startOffset: scrollOffsetBeats, moved: false };
        }}
        onPointerMove={(e) => {
          if (!dragRef.current || !onScrollOffsetChange) return;
          const dx = e.clientX - dragRef.current.startX;
          if (Math.abs(dx) > 4) dragRef.current.moved = true;
          const nextOffset = dragRef.current.startOffset - dx / PIXELS_PER_BEAT;
          onScrollOffsetChange(clampScrollOffset(nextOffset));
        }}
        onPointerUp={() => {
          window.setTimeout(() => {
            dragRef.current = null;
          }, 0);
        }}
        onPointerLeave={() => {
          dragRef.current = null;
        }}
      >
        {/* Horizontal pitch guide bands & C4 line */}
        {Array.from({ length: pitchSpan + 1 }).map((_, idx) => {
          const midi = minMidi + idx;
          const y = getNoteTop(midi) + pillHeight / 2;
          const isMiddleC = midi === 60;
          const isC = midi % 12 === 0;
          if (!isC && !isBlackKey(midi)) return null;
          return (
            <div
              key={`lane-${midi}`}
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                top: `${y}px`,
                height: '1px',
                background: isMiddleC
                  ? 'rgba(245, 158, 11, 0.28)'
                  : isC
                    ? 'rgba(148, 163, 184, 0.12)'
                    : 'rgba(148, 163, 184, 0.04)',
                pointerEvents: 'none',
              }}
            >
              {isMiddleC && (
                <span
                  style={{
                    position: 'absolute',
                    left: '6px',
                    top: '-8px',
                    fontSize: '9px',
                    fontWeight: 700,
                    color: 'rgba(245, 158, 11, 0.7)',
                  }}
                >
                  C4
                </span>
              )}
            </div>
          );
        })}

        {/* Past-playhead subtle shading */}
        {playheadX > 0 && (
          <div
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              bottom: 0,
              width: `${Math.min(2000, playheadX)}px`,
              background: 'linear-gradient(90deg, rgba(2,6,23,0.65) 0%, rgba(2,6,23,0.22) 100%)',
              zIndex: 4,
              pointerEvents: 'none',
            }}
          />
        )}

        {/* Glowing Playhead vertical laser */}
        {playheadX >= -10 && playheadX <= 2000 && (
          <div
            style={{
              position: 'absolute',
              left: `${playheadX}px`,
              top: 0,
              bottom: 0,
              width: '3px',
              background: 'linear-gradient(180deg, #38bdf8 0%, #fbbf24 50%, #38bdf8 100%)',
              boxShadow: '0 0 14px rgba(56, 189, 248, 0.75)',
              zIndex: 15,
              pointerEvents: 'none',
            }}
          />
        )}

        {/* Windowed Beat & Measure Grid Lines */}
        {Array.from({ length: Math.max(0, endBeatGrid - startBeatGrid + 1) }).map((_, offsetIdx) => {
          const beatIdx = startBeatGrid + offsetIdx;
          const isBarLine = beatIdx % beatsPerMeasure === 0;
          const x = beatToX(beatIdx);
          return (
            <div
              key={`grid-${beatIdx}`}
              style={{
                position: 'absolute',
                left: `${x}px`,
                top: 0,
                bottom: 0,
                width: isBarLine ? '2px' : '1px',
                background: isBarLine ? 'rgba(148, 163, 184, 0.28)' : 'rgba(148, 163, 184, 0.08)',
                pointerEvents: 'none',
              }}
            >
              <span
                style={{
                  position: 'absolute',
                  top: '3px',
                  left: '5px',
                  fontSize: '9.5px',
                  fontWeight: isBarLine ? 700 : 500,
                  color: isBarLine ? '#94a3b8' : '#475569',
                }}
              >
                {isBarLine ? `Bar ${Math.floor(beatIdx / beatsPerMeasure) + 1}` : (beatIdx % beatsPerMeasure) + 1}
              </span>
            </div>
          );
        })}

        {/* Windowed DAW-style Note Bars (clamped against same-pitch overlap) */}
        {visibleEvents.map(({ ev, idx }) => {
          const x = beatToX(ev.startBeat);
          const perf = performances[ev.id];
          const isCurrent =
            mode === 'wait'
              ? idx === currentStepIndex
              : currentBeat >= ev.startBeat - 0.15 && currentBeat <= ev.startBeat + ev.durationBeats;

          const sortedNotes = [...ev.notes].sort((a, b) => a - b);
          const topMostY = getNoteTop(sortedNotes[sortedNotes.length - 1]);
          const bottomMostY = getNoteTop(sortedNotes[0]);

          return (
            <React.Fragment key={ev.id}>
              {sortedNotes.length > 1 && (
                <div
                  style={{
                    position: 'absolute',
                    left: `${x + 3}px`,
                    top: `${topMostY + pillHeight / 2}px`,
                    height: `${Math.max(0, bottomMostY - topMostY)}px`,
                    width: '2px',
                    background: isCurrent ? 'rgba(125, 211, 252, 0.75)' : 'rgba(148, 163, 184, 0.28)',
                    zIndex: 6,
                    pointerEvents: 'none',
                  }}
                />
              )}

              {ev.notes.map((midi, nIdx) => {
                const nextSame = nextSameNoteStart.get(`${ev.id}:${midi}`);
                const effectiveEndBeat =
                  nextSame !== undefined
                    ? Math.min(ev.startBeat + ev.durationBeats, nextSame - 0.03)
                    : ev.startBeat + ev.durationBeats;
                const width = Math.max(34, (effectiveEndBeat - ev.startBeat) * PIXELS_PER_BEAT - 4);

                const isLeft = ev.hand === 'left' || (ev.hand === 'both' && midi < 60);
                let headBg = isLeft ? '#8b5cf6' : '#0ea5e9';
                let tailBg = isLeft ? 'rgba(139, 92, 246, 0.28)' : 'rgba(14, 165, 233, 0.28)';
                let border = isLeft ? '#a78bfa' : '#38bdf8';

                if (perf) {
                  if (perf.verdict === 'perfect') {
                    headBg = '#10b981';
                    tailBg = 'rgba(16, 185, 129, 0.28)';
                    border = '#34d399';
                  } else if (perf.verdict === 'early' || perf.verdict === 'late') {
                    headBg = '#f59e0b';
                    tailBg = 'rgba(245, 158, 11, 0.28)';
                    border = '#fbbf24';
                  } else if (perf.verdict === 'missed') {
                    headBg = '#e11d48';
                    tailBg = 'rgba(225, 29, 72, 0.25)';
                    border = '#fb7185';
                  }
                } else if (isCurrent) {
                  headBg = isLeft ? '#c4b5fd' : '#7dd3fc';
                  tailBg = isLeft ? 'rgba(167, 139, 250, 0.45)' : 'rgba(56, 189, 248, 0.45)';
                  border = '#f8fafc';
                }

                const noteName = midiToNoteName(midi, useFlats);
                const finger = ev.fingers?.[nIdx];
                const topY = getNoteTop(midi);
                const headWidth = Math.min(width, 34);
                const headTextColor = isCurrent && !perf ? '#082f49' : '#f8fafc';

                return (
                  <div
                    key={`${ev.id}-${midi}`}
                    onClick={() => {
                      if (dragRef.current?.moved) return;
                      onJumpToStep?.(idx);
                    }}
                    style={{
                      position: 'absolute',
                      left: `${x}px`,
                      top: `${topY}px`,
                      width: `${width}px`,
                      height: `${pillHeight}px`,
                      borderRadius: '5px',
                      background: tailBg,
                      border: `1px solid ${border}`,
                      boxShadow: isCurrent ? `0 0 12px ${border}88` : 'none',
                      display: 'flex',
                      alignItems: 'center',
                      overflow: 'hidden',
                      zIndex: isCurrent ? 11 : 8,
                      cursor: onJumpToStep ? 'pointer' : 'inherit',
                    }}
                  >
                    {/* Crisp attack cap with note name */}
                    <div
                      style={{
                        width: `${headWidth}px`,
                        height: '100%',
                        background: headBg,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '2px',
                        flexShrink: 0,
                        padding: '0 4px',
                      }}
                    >
                      <span
                        style={{
                          fontSize: pillHeight <= 17 ? '9.5px' : '10.5px',
                          fontWeight: 800,
                          color: headTextColor,
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {noteName}
                      </span>
                    </div>
                    {finger && width >= 48 && (
                      <span
                        style={{
                          marginLeft: '4px',
                          fontSize: '9px',
                          fontWeight: 800,
                          color: '#f8fafc',
                          opacity: 0.9,
                        }}
                      >
                        F{finger}
                      </span>
                    )}
                  </div>
                );
              })}
            </React.Fragment>
          );
        })}

        {/* Count-in overlay */}
        {countInBeatsLeft !== null && countInBeatsLeft > 0 && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: 'rgba(12, 16, 24, 0.78)',
              backdropFilter: 'blur(4px)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 30,
            }}
          >
            <div style={{ fontSize: '12px', textTransform: 'uppercase', letterSpacing: '0.1em', color: 'var(--accent-cyan)', fontWeight: 700 }}>
              Count In — Get Ready
            </div>
            <div style={{ fontSize: '42px', fontWeight: 800, color: '#f8fafc', lineHeight: 1.1 }}>
              {countInBeatsLeft}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
