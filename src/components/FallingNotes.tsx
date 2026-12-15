import React, { useEffect, useMemo, useRef } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';
import type { EventPerformance, Lesson, PracticeMode } from '../types/music';
import { isBlackKey, midiToNoteName } from '../utils/musicTheory';
import { computeKeyboardLayout } from './PianoKeyboard';

interface FallingNotesProps {
  lesson: Lesson;
  mode: PracticeMode;
  currentStepIndex: number;
  currentBeat: number;
  isPlaying: boolean;
  isPaused: boolean;
  countInBeatsLeft: number | null;
  performances: Record<string, EventPerformance>;
  minMidi: number;
  maxMidi: number;
  activeNotes: Set<number>;
  showFingering?: boolean;
  height?: number;
  expanded?: boolean;
  onToggleExpand?: () => void;
  scrollOffsetBeats?: number;
  onScrollOffsetChange?: (nextOffsetBeats: number) => void;
  onJumpToStep?: (stepIndex: number) => void;
}

export const FallingNotes: React.FC<FallingNotesProps> = ({
  lesson,
  mode,
  currentStepIndex,
  currentBeat,
  isPlaying,
  isPaused,
  countInBeatsLeft,
  performances,
  minMidi,
  maxMidi,
  activeNotes,
  showFingering = true,
  height,
  expanded = false,
  onToggleExpand,
  scrollOffsetBeats = 0,
  onScrollOffsetChange,
  onJumpToStep,
}) => {
  const dragRef = useRef<{ startY: number; startOffset: number; moved: boolean } | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);

  const trackHeight = height ?? (expanded ? 330 : 186);
  const visibleBeats = Math.max(4, Math.min(10, trackHeight / 34));
  const pixelsPerBeat = trackHeight / visibleBeats;

  const beatsPerMeasure = lesson.timeSignature[0];
  const lastEvent = lesson.events[lesson.events.length - 1];
  const totalBeats = lastEvent ? lastEvent.startBeat + lastEvent.durationBeats + 2 : 16;
  const useFlats = Boolean(lesson.useFlats);

  const layout = useMemo(() => computeKeyboardLayout(minMidi, maxMidi), [minMidi, maxMidi]);
  const isCompactKeys = layout.whiteKeys.length > 24;

  const activeEvent = lesson.events[currentStepIndex];
  const focusBeat =
    mode === 'wait'
      ? activeEvent
        ? activeEvent.startBeat
        : totalBeats
      : Math.max(0, currentBeat);

  const viewBeat = Math.max(0, Math.min(totalBeats, focusBeat + scrollOffsetBeats));
  const measureCount = Math.ceil(totalBeats / beatsPerMeasure) + 1;
  const windowMinBeat = viewBeat - 2;
  const windowMaxBeat = viewBeat + visibleBeats + 2;

  // Precompute next startBeat per MIDI pitch so consecutive hits never visually collide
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
    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rawDelta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      // Scroll up -> look ahead later in song; scroll down -> rewind earlier
      const deltaBeats = (-rawDelta / pixelsPerBeat) * 0.85;
      const next = Math.max(-focusBeat, Math.min(totalBeats - focusBeat, scrollOffsetBeats + deltaBeats));
      onScrollOffsetChange(next);
    };
    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [focusBeat, totalBeats, scrollOffsetBeats, pixelsPerBeat, onScrollOffsetChange]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!onScrollOffsetChange) return;
    dragRef.current = {
      startY: e.clientY,
      startOffset: scrollOffsetBeats,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current || !onScrollOffsetChange) return;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.abs(dy) > 4) {
      dragRef.current.moved = true;
    }
    // Dragging downward pulls upcoming bars down onto the keys (+viewBeat)
    const next = Math.max(
      -focusBeat,
      Math.min(totalBeats - focusBeat, dragRef.current.startOffset + dy / pixelsPerBeat)
    );
    onScrollOffsetChange(next);
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const targetNoteSet = useMemo(() => new Set(activeEvent?.notes ?? []), [activeEvent]);

  return (
    <div
      style={{
        background: 'linear-gradient(180deg, #070b12 0%, #0b111d 100%)',
        border: '1px solid rgba(148,163,184,0.2)',
        borderBottom: 'none',
        borderRadius: '10px 10px 0 0',
        overflow: 'hidden',
        position: 'relative',
        userSelect: 'none',
      }}
    >
      {/* Compact Header Overlay Strip */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
          padding: '5px 10px',
          background: 'rgba(15, 23, 42, 0.85)',
          borderBottom: '1px solid rgba(148, 163, 184, 0.12)',
          fontSize: '10.5px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
          <span style={{ fontWeight: 700, color: 'var(--text-secondary)', letterSpacing: '0.06em', textTransform: 'uppercase' }}>
            Falling Notes
          </span>
          <span
            style={{
              padding: '1px 6px',
              borderRadius: '999px',
              background: 'rgba(56, 189, 248, 0.14)',
              color: '#38bdf8',
              fontWeight: 700,
            }}
          >
            {beatsPerMeasure}/4
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: '4px', color: 'var(--text-muted)' }}>
            <span style={{ width: '7px', height: '7px', borderRadius: '2px', background: '#38bdf8' }} />
            RH
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: '4px', color: 'var(--text-muted)' }}>
            <span style={{ width: '7px', height: '7px', borderRadius: '2px', background: '#a78bfa' }} />
            LH
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: '4px', color: 'var(--text-muted)' }}>
            <span style={{ width: '7px', height: '7px', borderRadius: '2px', background: '#10b981' }} />
            Hit
          </span>
        </div>

        <div
          style={{
            flex: 1,
            minWidth: 0,
            textAlign: 'center',
            color: countInBeatsLeft !== null ? '#fcd34d' : 'var(--text-muted)',
            fontWeight: countInBeatsLeft !== null ? 800 : 500,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
          title={activeEvent?.hint || lesson.subtitle}
        >
          {countInBeatsLeft !== null
            ? `Count-in: ${countInBeatsLeft}...`
            : activeEvent?.hint
              ? `Hint: ${activeEvent.hint}`
              : 'Notes fall straight onto each key • Drag or scroll to browse'}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexShrink: 0 }}>
          {Math.abs(scrollOffsetBeats) > 0.1 && onScrollOffsetChange && (
            <button
              onClick={() => onScrollOffsetChange(0)}
              style={{
                padding: '1px 7px',
                borderRadius: '999px',
                border: '1px solid rgba(56, 189, 248, 0.5)',
                background: 'rgba(56, 189, 248, 0.16)',
                color: '#7dd3fc',
                fontSize: '10px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Follow
            </button>
          )}
          <span style={{ color: '#38bdf8', fontWeight: 700 }}>{progressPct}%</span>
          <span style={{ color: 'var(--text-muted)' }}>
            Step {Math.min(currentStepIndex + 1, lesson.events.length)}/{lesson.events.length}
          </span>
          {onToggleExpand && (
            <button
              onClick={onToggleExpand}
              title={expanded ? 'Restore Waterfall height' : 'Expand Falling Notes Waterfall'}
              style={{
                padding: '2px 7px',
                borderRadius: '5px',
                border: '1px solid var(--border-strong)',
                background: expanded ? 'rgba(56, 189, 248, 0.18)' : 'var(--bg-elevated)',
                color: expanded ? '#38bdf8' : 'var(--text-secondary)',
                fontSize: '10px',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
              }}
            >
              {expanded ? <Minimize2 size={11} /> : <Maximize2 size={11} />}
              <span>{expanded ? 'Restore' : 'Expand'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Pixel-aligned Piano Roll Waterfall Stage (0 6px matches PianoKeyboard key inset) */}
      <div style={{ padding: '0 6px' }}>
        <div
          ref={trackRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          style={{
            position: 'relative',
            width: '100%',
            height: `${trackHeight}px`,
            overflow: 'hidden',
            cursor: onScrollOffsetChange ? 'ns-resize' : 'default',
            touchAction: 'none',
          }}
        >
          {/* White key lane dividers & C octave guides */}
          {layout.whiteKeys.map((midi, idx) => {
            const isC = midi % 12 === 0;
            const isTargetLane = targetNoteSet.has(midi);
            const isActiveLane = activeNotes.has(midi);
            return (
              <div
                key={`wlane-${midi}`}
                style={{
                  position: 'absolute',
                  top: 0,
                  bottom: 0,
                  left: `${idx * layout.whiteWidthPercent}%`,
                  width: `${layout.whiteWidthPercent}%`,
                  borderLeft: isC
                    ? '1px solid rgba(56, 189, 248, 0.22)'
                    : '1px solid rgba(148, 163, 184, 0.06)',
                  background: isActiveLane
                    ? 'linear-gradient(180deg, transparent 25%, rgba(251, 191, 36, 0.18) 100%)'
                    : isTargetLane
                      ? 'linear-gradient(180deg, transparent 45%, rgba(56, 189, 248, 0.1) 100%)'
                      : 'transparent',
                  pointerEvents: 'none',
                }}
              >
                {isC && (
                  <span
                    style={{
                      position: 'absolute',
                      top: '3px',
                      left: '3px',
                      fontSize: '9px',
                      fontWeight: 700,
                      color: 'rgba(125, 211, 252, 0.55)',
                    }}
                  >
                    {midiToNoteName(midi)}
                  </span>
                )}
              </div>
            );
          })}

          {/* Black key lane columns (subtle dark stripes for instant orientation) */}
          {layout.blackKeys.map(({ midi, leftWhiteIndex }) => {
            if (leftWhiteIndex < 0) return null;
            const leftPercent = (leftWhiteIndex + 1) * layout.whiteWidthPercent - layout.blackWidthPercent / 2;
            const isActiveLane = activeNotes.has(midi);
            const isTargetLane = targetNoteSet.has(midi);
            return (
              <div
                key={`blane-${midi}`}
                style={{
                  position: 'absolute',
                  top: 0,
                  bottom: 0,
                  left: `${leftPercent}%`,
                  width: `${layout.blackWidthPercent}%`,
                  background: isActiveLane
                    ? 'linear-gradient(180deg, rgba(2, 6, 23, 0.48) 20%, rgba(251, 191, 36, 0.28) 100%)'
                    : isTargetLane
                      ? 'linear-gradient(180deg, rgba(2, 6, 23, 0.45) 45%, rgba(56, 189, 248, 0.18) 100%)'
                      : 'rgba(2, 6, 23, 0.42)',
                  borderLeft: '1px solid rgba(15, 23, 42, 0.6)',
                  borderRight: '1px solid rgba(15, 23, 42, 0.6)',
                  pointerEvents: 'none',
                  zIndex: 1,
                }}
              />
            );
          })}

          {/* Horizontal Measure & Beat Grid Lines */}
          {Array.from({ length: Math.max(0, endBeatGrid - startBeatGrid + 1) }, (_, idx) => {
            const b = startBeatGrid + idx;
            const bottomPx = (b - viewBeat) * pixelsPerBeat;
            if (bottomPx < -4 || bottomPx > trackHeight + 12) return null;
            const isBar = b % beatsPerMeasure === 0;
            const barNum = Math.floor(b / beatsPerMeasure) + 1;

            return (
              <div
                key={`beat-${b}`}
                style={{
                  position: 'absolute',
                  left: 0,
                  right: 0,
                  bottom: `${bottomPx}px`,
                  height: '1px',
                  background: isBar ? 'rgba(148, 163, 184, 0.24)' : 'rgba(148, 163, 184, 0.08)',
                  pointerEvents: 'none',
                  zIndex: 2,
                }}
              >
                {isBar && (
                  <span
                    style={{
                      position: 'absolute',
                      left: '4px',
                      bottom: '2px',
                      fontSize: '9px',
                      fontWeight: 700,
                      color: '#64748b',
                      background: 'rgba(7, 11, 18, 0.72)',
                      padding: '0 4px',
                      borderRadius: '3px',
                    }}
                  >
                    Bar {barNum}
                  </span>
                )}
              </div>
            );
          })}

          {/* Falling Note Bars */}
          {visibleEvents.map(({ ev, idx }) => {
            const isCurrent = idx === currentStepIndex;
            const perf = performances[ev.id];
            const isHit = Boolean(perf && perf.verdict !== 'missed' && perf.verdict !== 'wrong');
            const isMissed = perf?.verdict === 'missed' || perf?.verdict === 'wrong';
            const isHittingLine =
              ev.startBeat <= focusBeat + 0.05 && ev.startBeat + ev.durationBeats >= focusBeat - 0.05;

            return ev.notes.map((midi, noteIdx) => {
              const col = layout.keyColumns.get(midi);
              if (!col) return null;
              const isLeft = ev.hand === 'left' || (ev.hand === 'both' && midi < 60);

              const nextSame = nextSameNoteStart.get(`${ev.id}:${midi}`);
              const rawSpan =
                nextSame !== undefined
                  ? Math.max(0.2, Math.min(ev.durationBeats, nextSame - ev.startBeat - 0.08))
                  : ev.durationBeats;

              const bottomPx = (ev.startBeat - viewBeat) * pixelsPerBeat;
              const barHeight = Math.max(16, rawSpan * pixelsPerBeat - 2);
              if (bottomPx + barHeight < -12 || bottomPx > trackHeight + 12) return null;

              const finger = ev.fingers?.[noteIdx];
              const black = isBlackKey(midi);
              const noteLabel = midiToNoteName(midi, useFlats);

              let bg = isLeft
                ? 'linear-gradient(180deg, rgba(109, 40, 217, 0.9) 0%, rgba(167, 139, 250, 0.96) 100%)'
                : 'linear-gradient(180deg, rgba(2, 132, 199, 0.9) 0%, rgba(56, 189, 248, 0.96) 100%)';
              let border = isLeft ? '#c4b5fd' : '#7dd3fc';
              let textColor = '#082f49';

              if (isLeft) textColor = '#1e1b4b';

              if (isMissed) {
                bg = 'linear-gradient(180deg, rgba(190, 18, 60, 0.82) 0%, rgba(244, 63, 94, 0.92) 100%)';
                border = '#fda4af';
                textColor = '#fff1f2';
              } else if (isHit) {
                bg = 'linear-gradient(180deg, rgba(4, 120, 87, 0.85) 0%, rgba(16, 185, 129, 0.95) 100%)';
                border = '#6ee7b7';
                textColor = '#022c22';
              } else if (isCurrent || isHittingLine) {
                bg = isLeft
                  ? 'linear-gradient(180deg, #8b5cf6 0%, #ddd6fe 100%)'
                  : 'linear-gradient(180deg, #0ea5e9 0%, #bae6fd 100%)';
                border = '#f8fafc';
              }

              const showLabel = !isCompactKeys || barHeight >= 22;

              return (
                <div
                  key={`${ev.id}-${midi}`}
                  onClick={() => {
                    if (onJumpToStep && !dragRef.current?.moved) {
                      onJumpToStep(idx);
                    }
                  }}
                  title={`${noteLabel}${finger ? ` (Finger ${finger})` : ''} — Bar ${
                    Math.floor(ev.startBeat / beatsPerMeasure) + 1
                  } (click to jump)`}
                  style={{
                    position: 'absolute',
                    left: `${col.leftPercent}%`,
                    width: `${col.widthPercent}%`,
                    bottom: `${bottomPx}px`,
                    height: `${barHeight}px`,
                    padding: '0 1px',
                    zIndex: black ? (isCurrent ? 8 : 6) : isCurrent ? 7 : 4,
                    cursor: onJumpToStep ? 'pointer' : 'default',
                  }}
                >
                  <div
                    style={{
                      width: '100%',
                      height: '100%',
                      borderRadius: '5px 5px 3px 3px',
                      background: bg,
                      border: `${isCurrent || isHittingLine ? '1.5px' : '1px'} solid ${border}`,
                      boxShadow:
                        isCurrent || isHittingLine
                          ? '0 0 12px rgba(56, 189, 248, 0.55), inset 0 -3px 0 rgba(255,255,255,0.45)'
                          : 'inset 0 -2px 0 rgba(255,255,255,0.22), 0 2px 6px rgba(0,0,0,0.35)',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'flex-end',
                      paddingBottom: '2px',
                      overflow: 'hidden',
                    }}
                  >
                    {showLabel && (
                      <div
                        style={{
                          display: 'flex',
                          flexDirection: isCompactKeys && finger && showFingering ? 'column' : 'row',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: isCompactKeys ? '1px' : '2px',
                          color: textColor,
                          fontWeight: 800,
                          fontSize: isCompactKeys ? '8px' : '10px',
                          lineHeight: 1,
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {!isCompactKeys && <span>{noteLabel}</span>}
                        {isCompactKeys && !black && (!showFingering || !finger || barHeight >= 28) && (
                          <span>{noteLabel.replace(/\d/, '')}</span>
                        )}
                        {showFingering && finger && barHeight >= 18 && (
                          <span
                            style={{
                              fontSize: isCompactKeys ? '7.5px' : '8.5px',
                              padding: isCompactKeys ? '0.5px 2.5px' : '1px 3.5px',
                              borderRadius: '999px',
                              background: 'rgba(15, 23, 42, 0.78)',
                              color: '#f8fafc',
                              lineHeight: 1.1,
                            }}
                          >
                            {finger}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            });
          })}

          {/* Hit Line Glow & Paused Badge */}
          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              height: '2px',
              background: isPlaying
                ? 'linear-gradient(90deg, rgba(56,189,248,0.4), rgba(56,189,248,0.95), rgba(56,189,248,0.4))'
                : 'rgba(148, 163, 184, 0.35)',
              boxShadow: isPlaying ? '0 -2px 10px rgba(56, 189, 248, 0.65)' : 'none',
              zIndex: 12,
              pointerEvents: 'none',
            }}
          />

          {isPaused && (
            <div
              style={{
                position: 'absolute',
                top: '8px',
                right: '10px',
                fontSize: '10px',
                fontWeight: 800,
                padding: '2px 7px',
                borderRadius: '999px',
                background: 'rgba(245, 158, 11, 0.22)',
                color: '#fcd34d',
                border: '1px solid rgba(245, 158, 11, 0.45)',
                zIndex: 14,
                pointerEvents: 'none',
              }}
            >
              PAUSED
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
