import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';
import type { EventPerformance, Lesson, PracticeMode } from '../types/music';
import { isAccidental, midiToDiatonicStep, midiToNoteName } from '../utils/musicTheory';

interface SheetMusicProps {
  lesson: Lesson;
  mode: PracticeMode;
  currentStepIndex: number;
  currentBeat: number;
  activeNotes: Set<number>;
  performances: Record<string, EventPerformance>;
  showFingering?: boolean;
  onToggleFingering?: () => void;
  height?: number;
  isExpanded?: boolean;
  onToggleExpand?: () => void;
  scrollOffsetBeats?: number;
  onScrollOffsetChange?: (nextOffsetBeats: number) => void;
  onJumpToStep?: (stepIndex: number) => void;
}

const TREBLE_BOTTOM_STEP = 30; // E4
const TREBLE_MIDDLE_STEP = 34; // B4
const BASS_TOP_STEP = 26; // A3
const BASS_MIDDLE_STEP = 22; // D3

const CLEF_HEADER_WIDTH = 84;
const PIXELS_PER_BEAT = 72;
const PLAYHEAD_OFFSET_X = 72;
const VIEWPORT_WIDTH = 1600;

function getStaffMetrics(svgHeight: number) {
  const scale = Math.max(0.74, Math.min(1.85, svgHeight / 192));
  const stepPx = 4.5 * scale;
  // Reserve ~24px at top for measure numbers & high ledger lines (G5–C6), and ~18px at bottom for note names
  const trebleE4Y = Math.round(74 * scale);
  const bassA3Y = Math.round(118 * scale);
  const topStaffEdgeY = trebleE4Y - 8 * stepPx; // F5 line
  const bottomStaffEdgeY = bassA3Y + 8 * stepPx; // G2 line
  const labelY = Math.min(svgHeight - 4, bottomStaffEdgeY + 25 * Math.min(scale, 1.15));
  return { scale, stepPx, trebleE4Y, bassA3Y, topStaffEdgeY, bottomStaffEdgeY, labelY };
}

function getStaffY(
  midi: number,
  clef: 'treble' | 'bass',
  useFlats: boolean,
  stepPx: number,
  trebleE4Y: number,
  bassA3Y: number
): { y: number; step: number } {
  const step = midiToDiatonicStep(midi, useFlats);
  if (clef === 'treble') {
    return { y: trebleE4Y - (step - TREBLE_BOTTOM_STEP) * stepPx, step };
  }
  return { y: bassA3Y + (BASS_TOP_STEP - step) * stepPx, step };
}

function getLedgerLineYs(
  step: number,
  clef: 'treble' | 'bass',
  stepPx: number,
  trebleE4Y: number,
  bassA3Y: number
): number[] {
  const ys: number[] = [];
  if (clef === 'treble') {
    for (let s = 28; s >= step; s -= 2) {
      ys.push(trebleE4Y - (s - TREBLE_BOTTOM_STEP) * stepPx);
    }
    for (let s = 40; s <= step; s += 2) {
      ys.push(trebleE4Y - (s - TREBLE_BOTTOM_STEP) * stepPx);
    }
  } else {
    for (let s = 28; s <= step; s += 2) {
      ys.push(bassA3Y + (BASS_TOP_STEP - s) * stepPx);
    }
    for (let s = 16; s >= step; s -= 2) {
      ys.push(bassA3Y + (BASS_TOP_STEP - s) * stepPx);
    }
  }
  return ys;
}

function resolveClef(midi: number, hand: 'right' | 'left' | 'both'): 'treble' | 'bass' {
  if (hand === 'left' && midi <= 64) return 'bass';
  if (hand === 'right' && midi >= 57) return 'treble';
  return midi >= 60 ? 'treble' : 'bass';
}

export const SheetMusic: React.FC<SheetMusicProps> = ({
  lesson,
  mode,
  currentStepIndex,
  currentBeat,
  activeNotes,
  performances,
  showFingering: controlledShowFingering,
  onToggleFingering,
  height = 186,
  isExpanded = false,
  onToggleExpand,
  scrollOffsetBeats = 0,
  onScrollOffsetChange,
  onJumpToStep,
}) => {
  const svgHeight = height;
  const metrics = useMemo(() => getStaffMetrics(svgHeight), [svgHeight]);
  const { scale, stepPx, trebleE4Y, bassA3Y, topStaffEdgeY, bottomStaffEdgeY, labelY } = metrics;
  const [showNoteNames, setShowNoteNames] = useState<boolean>(lesson.level === 'Beginner');
  const [localShowFingers, setLocalShowFingers] = useState<boolean>(true);
  const showFingers = controlledShowFingering ?? localShowFingers;
  const toggleFingers = onToggleFingering ?? (() => setLocalShowFingers((v) => !v));
  const dragRef = useRef<{ startX: number; startOffset: number; moved: boolean } | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);

  const useFlats = Boolean(lesson.useFlats);
  const beatsPerMeasure = lesson.timeSignature[0];
  const lastEvent = lesson.events[lesson.events.length - 1];
  const totalBeats = lastEvent ? lastEvent.startBeat + lastEvent.durationBeats + 2 : 16;
  const measureCount = Math.ceil(totalBeats / beatsPerMeasure) + 1;

  const activeEvent = lesson.events[currentStepIndex];
  const focusBeat =
    mode === 'wait'
      ? activeEvent
        ? activeEvent.startBeat
        : totalBeats
      : Math.max(0, currentBeat);

  const viewBeat = Math.max(0, Math.min(totalBeats, focusBeat + scrollOffsetBeats));
  const beatToX = (b: number) => PLAYHEAD_OFFSET_X + (b - viewBeat) * PIXELS_PER_BEAT;
  const playheadX = beatToX(focusBeat);

  // Windowed visible range for fast 60fps rendering even on 5,000-note MIDI files
  const windowMinBeat = viewBeat - 4;
  const windowMaxBeat = viewBeat + 28;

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

  const startMeasure = Math.max(0, Math.floor(windowMinBeat / beatsPerMeasure));
  const endMeasure = Math.min(measureCount - 1, Math.ceil(windowMaxBeat / beatsPerMeasure));

  const trebleLineSteps = [30, 32, 34, 36, 38];
  const bassLineSteps = [18, 20, 22, 24, 26];

  const renderStaffLines = (width: number) => (
    <>
      {trebleLineSteps.map((s) => {
        const y = trebleE4Y - (s - TREBLE_BOTTOM_STEP) * stepPx;
        return (
          <line
            key={`t-${s}`}
            x1={0}
            x2={width}
            y1={y}
            y2={y}
            stroke="rgba(203, 213, 225, 0.34)"
            strokeWidth={1}
          />
        );
      })}
      {bassLineSteps.map((s) => {
        const y = bassA3Y + (BASS_TOP_STEP - s) * stepPx;
        return (
          <line
            key={`b-${s}`}
            x1={0}
            x2={width}
            y1={y}
            y2={y}
            stroke="rgba(203, 213, 225, 0.34)"
            strokeWidth={1}
          />
        );
      })}
    </>
  );

  const activeNotesArr = Array.from(activeNotes).sort((a, b) => a - b);

  const renderLivePlayedNotes = (xCenter: number) => {
    if (xCenter < -20 || xCenter > VIEWPORT_WIDTH + 20) return null;
    return activeNotesArr.map((midi, idx) => {
      const clef: 'treble' | 'bass' = midi >= 60 ? 'treble' : 'bass';
      const { y, step } = getStaffY(midi, clef, useFlats, stepPx, trebleE4Y, bassA3Y);
      const ledgers = getLedgerLineYs(step, clef, stepPx, trebleE4Y, bassA3Y);
      const prevMidi = idx > 0 ? activeNotesArr[idx - 1] : null;
      const sameClefPrev = prevMidi !== null && (prevMidi >= 60 ? 'treble' : 'bass') === clef;
      const offset =
        sameClefPrev &&
        prevMidi !== null &&
        Math.abs(step - midiToDiatonicStep(prevMidi, useFlats)) <= 1
          ? 12
          : 0;
      const cx = xCenter + offset;

      return (
        <g key={`live-${midi}`} opacity={0.9}>
          {ledgers.map((ly, i) => (
            <line key={i} x1={cx - 11} x2={cx + 11} y1={ly} y2={ly} stroke="#fbbf24" strokeWidth={1.3} />
          ))}
          {isAccidental(midi) && (
            <text x={cx - 15} y={y + 4} fill="#fbbf24" fontSize="13" fontWeight="700">
              {useFlats ? '♭' : '♯'}
            </text>
          )}
          <ellipse
            cx={cx}
            cy={y}
            rx={6.4}
            ry={4.6}
            transform={`rotate(-18 ${cx} ${y})`}
            fill="#f59e0b"
            stroke="#0f172a"
            strokeWidth={1}
          />
          {mode === 'freeplay' && (
            <text x={cx + 11} y={y + 3.5} fill="#fcd34d" fontSize="10.5" fontWeight="700">
              {midiToNoteName(midi, useFlats)}
            </text>
          )}
        </g>
      );
    });
  };

  const clampScrollOffset = (nextOffset: number) => {
    const minOff = -focusBeat;
    const maxOff = totalBeats - focusBeat;
    return Math.max(minOff, Math.min(maxOff, nextOffset));
  };

  useEffect(() => {
    const el = viewportRef.current;
    if (!el || mode === 'freeplay' || !onScrollOffsetChange) return;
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
  }, [mode, onScrollOffsetChange, scrollOffsetBeats, focusBeat, totalBeats]);

  return (
    <div
      style={{
        background: 'var(--bg-panel)',
        border: '1px solid var(--border-subtle)',
        borderRadius: '10px',
        padding: '4px 8px',
        display: 'flex',
        flexDirection: 'column',
        gap: '4px',
      }}
    >
      {/* Header Controls */}
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-secondary)' }}>
            Music Sheet (Grand Staff)
          </span>
          <div style={{ display: 'flex', gap: '10px', fontSize: '11px', color: 'var(--text-muted)' }}>
            <span style={{ color: '#38bdf8' }}>● Current</span>
            <span style={{ color: '#10b981' }}>● Hit</span>
            <span style={{ color: '#f59e0b' }}>● Your Keys</span>
          </div>
          {mode !== 'freeplay' && (
            <span style={{ fontSize: '10.5px', color: 'var(--text-muted)' }}>
              (Drag or scroll to browse • click a note to jump there)
            </span>
          )}
        </div>

        {mode !== 'freeplay' && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            {Math.abs(scrollOffsetBeats) > 0.1 && onScrollOffsetChange && (
              <button
                onClick={() => onScrollOffsetChange(0)}
                style={{
                  padding: '2px 7px',
                  borderRadius: '5px',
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

            <button
              onClick={() => setShowNoteNames((v) => !v)}
              style={{
                padding: '2px 7px',
                borderRadius: '5px',
                border: '1px solid var(--border-strong)',
                background: showNoteNames ? 'rgba(56, 189, 248, 0.14)' : 'var(--bg-elevated)',
                color: showNoteNames ? '#7dd3fc' : 'var(--text-secondary)',
                fontSize: '10.5px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Sheet Note Names: {showNoteNames ? 'ON' : 'OFF (Sight Read)'}
            </button>

            <button
              onClick={toggleFingers}
              style={{
                padding: '2px 7px',
                borderRadius: '5px',
                border: '1px solid var(--border-strong)',
                background: showFingers ? 'rgba(245, 158, 11, 0.14)' : 'var(--bg-elevated)',
                color: showFingers ? '#fcd34d' : 'var(--text-secondary)',
                fontSize: '10.5px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Fingerings: {showFingers ? 'ON' : 'OFF'}
            </button>

            {onToggleExpand && (
              <button
                onClick={onToggleExpand}
                title={isExpanded ? 'Restore Music Sheet height' : 'Expand Music Sheet'}
                style={{
                  padding: '2px 7px',
                  borderRadius: '5px',
                  border: '1px solid var(--border-strong)',
                  background: isExpanded ? 'rgba(56, 189, 248, 0.18)' : 'var(--bg-elevated)',
                  color: isExpanded ? '#38bdf8' : 'var(--text-secondary)',
                  fontSize: '10.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                {isExpanded ? <Minimize2 size={11} /> : <Maximize2 size={11} />}
                <span>{isExpanded ? 'Restore' : 'Expand'}</span>
              </button>
            )}
          </div>
        )}
        {mode === 'freeplay' && onToggleExpand && (
          <button
            onClick={onToggleExpand}
            title={isExpanded ? 'Restore Music Sheet height' : 'Expand Music Sheet'}
            style={{
              padding: '4px 7px',
              borderRadius: '6px',
              border: '1px solid var(--border-strong)',
              background: isExpanded ? 'rgba(56, 189, 248, 0.18)' : 'var(--bg-elevated)',
              color: isExpanded ? '#38bdf8' : 'var(--text-secondary)',
              fontSize: '11px',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            {isExpanded ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
            <span>{isExpanded ? 'Restore' : 'Expand'}</span>
          </button>
        )}
      </div>

      {/* Grand Staff Viewport */}
      <div
        style={{
          position: 'relative',
          height: `${svgHeight}px`,
          background: 'rgba(9, 13, 20, 0.72)',
          borderRadius: '10px',
          border: '1px solid rgba(148, 163, 184, 0.14)',
          overflow: 'hidden',
          display: 'flex',
        }}
      >
        {/* Fixed Left Clef + Time Signature Column */}
        <svg
          width={CLEF_HEADER_WIDTH}
          height={svgHeight}
          style={{
            flexShrink: 0,
            background: '#0b1019',
            borderRight: '1px solid rgba(148, 163, 184, 0.16)',
            zIndex: 10,
          }}
        >
          {renderStaffLines(CLEF_HEADER_WIDTH)}
          <line x1={9} y1={topStaffEdgeY} x2={9} y2={bottomStaffEdgeY} stroke="#94a3b8" strokeWidth={2.2} />
          <text x={13} y={trebleE4Y - 0.9 * stepPx} fill="#e2e8f0" fontSize={Math.round(38 * scale)} fontFamily="serif">
            𝄞
          </text>
          <text x={14} y={bassA3Y + 6.4 * stepPx} fill="#cbd5e1" fontSize={Math.round(30 * scale)} fontFamily="serif">
            𝄢
          </text>

          {mode !== 'freeplay' && (
            <>
              <text x={58} y={trebleE4Y - 4.4 * stepPx} fill="#e2e8f0" fontSize={Math.round(14.5 * scale)} fontWeight="800" textAnchor="middle">
                {lesson.timeSignature[0]}
              </text>
              <text x={58} y={trebleE4Y - 0.5 * stepPx} fill="#e2e8f0" fontSize={Math.round(14.5 * scale)} fontWeight="800" textAnchor="middle">
                {lesson.timeSignature[1]}
              </text>
              <text x={58} y={bassA3Y + 3.6 * stepPx} fill="#e2e8f0" fontSize={Math.round(14.5 * scale)} fontWeight="800" textAnchor="middle">
                {lesson.timeSignature[0]}
              </text>
              <text x={58} y={bassA3Y + 7.5 * stepPx} fill="#e2e8f0" fontSize={Math.round(14.5 * scale)} fontWeight="800" textAnchor="middle">
                {lesson.timeSignature[1]}
              </text>
            </>
          )}
        </svg>

        {/* Scrollable & Windowed Musical Score Area */}
        <div
          ref={viewportRef}
          style={{
            position: 'relative',
            flex: 1,
            overflow: 'hidden',
            cursor: mode === 'freeplay' ? 'default' : 'grab',
            userSelect: 'none',
          }}
          onPointerDown={(e) => {
            if (mode === 'freeplay') return;
            dragRef.current = { startX: e.clientX, startOffset: scrollOffsetBeats, moved: false };
          }}
          onPointerMove={(e) => {
            if (!dragRef.current || !onScrollOffsetChange) return;
            const dx = e.clientX - dragRef.current.startX;
            if (Math.abs(dx) > 4) {
              dragRef.current.moved = true;
            }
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
          {mode === 'freeplay' ? (
            <svg width="100%" height={svgHeight}>
              {renderStaffLines(1200)}
              {renderLivePlayedNotes(140)}
            </svg>
          ) : (
            <>
              {/* Playhead Cursor Line */}
              {playheadX >= -10 && playheadX <= VIEWPORT_WIDTH && (
                <div
                  style={{
                    position: 'absolute',
                    left: `${playheadX}px`,
                    top: '12px',
                    bottom: '12px',
                    width: '2.5px',
                    background: 'linear-gradient(180deg, rgba(56,189,248,0.85), rgba(245,158,11,0.85))',
                    boxShadow: '0 0 10px rgba(56,189,248,0.45)',
                    zIndex: 8,
                    pointerEvents: 'none',
                  }}
                />
              )}

              <svg width="100%" height={svgHeight} style={{ display: 'block' }}>
                {renderStaffLines(VIEWPORT_WIDTH)}

                {/* Windowed Measure Barlines & Numbers */}
                {Array.from({ length: Math.max(0, endMeasure - startMeasure + 1) }).map((_, offsetIdx) => {
                  const mIdx = startMeasure + offsetIdx;
                  const x = beatToX(mIdx * beatsPerMeasure);
                  return (
                    <g key={`bar-${mIdx}`}>
                      {mIdx > 0 && (
                        <line
                          x1={x}
                          x2={x}
                          y1={topStaffEdgeY}
                          y2={bottomStaffEdgeY}
                          stroke="rgba(148, 163, 184, 0.42)"
                          strokeWidth={1.3}
                        />
                      )}
                      <text x={x + 5} y={12} fill="#64748b" fontSize="10" fontWeight="700">
                        m.{mIdx + 1}
                      </text>
                    </g>
                  );
                })}

                {/* End Double Barline (when in view) */}
                {lastEvent &&
                  lastEvent.startBeat + lastEvent.durationBeats >= windowMinBeat &&
                  lastEvent.startBeat + lastEvent.durationBeats <= windowMaxBeat && (
                    <g>
                      <line
                        x1={beatToX(lastEvent.startBeat + lastEvent.durationBeats) + 16}
                        x2={beatToX(lastEvent.startBeat + lastEvent.durationBeats) + 16}
                        y1={topStaffEdgeY}
                        y2={bottomStaffEdgeY}
                        stroke="#94a3b8"
                        strokeWidth={1.3}
                      />
                      <line
                        x1={beatToX(lastEvent.startBeat + lastEvent.durationBeats) + 21}
                        x2={beatToX(lastEvent.startBeat + lastEvent.durationBeats) + 21}
                        y1={topStaffEdgeY}
                        y2={bottomStaffEdgeY}
                        stroke="#94a3b8"
                        strokeWidth={3}
                      />
                    </g>
                  )}

                {/* Windowed Visible Lesson Notes (2-pass collision-free labels where Current always has priority) */}
                {(() => {
                  const labelVisibleSet = new Set<string>();
                  if (showNoteNames) {
                    const currentItem = visibleEvents.find(({ ev, idx }) =>
                      mode === 'wait'
                        ? idx === currentStepIndex
                        : currentBeat >= ev.startBeat - 0.15 &&
                          currentBeat <= ev.startBeat + ev.durationBeats
                    );
                    const currentX = currentItem ? beatToX(currentItem.ev.startBeat) : -9999;
                    if (currentItem) {
                      labelVisibleSet.add(currentItem.ev.id);
                    }
                    let lastX = -9999;
                    for (const { ev } of visibleEvents) {
                      const x = beatToX(ev.startBeat);
                      if (currentItem && ev.id === currentItem.ev.id) {
                        lastX = x;
                        continue;
                      }
                      if (currentItem && Math.abs(x - currentX) < 48) {
                        continue;
                      }
                      if (x - lastX >= 46) {
                        labelVisibleSet.add(ev.id);
                        lastX = x;
                      }
                    }
                  }

                  return visibleEvents.map(({ ev, idx }) => {
                  const xBase = beatToX(ev.startBeat);
                  const perf = performances[ev.id];
                  const isCurrent =
                    mode === 'wait'
                      ? idx === currentStepIndex
                      : currentBeat >= ev.startBeat - 0.15 &&
                        currentBeat <= ev.startBeat + ev.durationBeats;

                  let color = '#e2e8f0';
                  if (perf) {
                    if (perf.verdict === 'perfect') color = '#10b981';
                    else if (perf.verdict === 'early' || perf.verdict === 'late') color = '#f59e0b';
                    else if (perf.verdict === 'missed') color = '#f43f5e';
                  } else if (isCurrent) {
                    color = '#38bdf8';
                  }

                  const isHollow = ev.durationBeats >= 2;
                  const hasStem = ev.durationBeats < 4;
                  const hasFlag = ev.durationBeats < 1;
                  const hasDot = ev.durationBeats === 1.5 || ev.durationBeats === 3;

                  const trebleNotes: Array<{ midi: number; finger?: number }> = [];
                  const bassNotes: Array<{ midi: number; finger?: number }> = [];

                  ev.notes.forEach((midi, nIdx) => {
                    const finger = ev.fingers?.[nIdx];
                    if (resolveClef(midi, ev.hand) === 'treble') {
                      trebleNotes.push({ midi, finger });
                    } else {
                      bassNotes.push({ midi, finger });
                    }
                  });

                  const renderClefGroup = (
                    items: Array<{ midi: number; finger?: number }>,
                    clef: 'treble' | 'bass'
                  ) => {
                    if (items.length === 0) return null;
                    const sorted = [...items].sort((a, b) => a.midi - b.midi);
                    const positions = sorted.map((it) => ({
                      ...it,
                      ...getStaffY(it.midi, clef, useFlats, stepPx, trebleE4Y, bassA3Y),
                    }));

                    const middleStep = clef === 'treble' ? TREBLE_MIDDLE_STEP : BASS_MIDDLE_STEP;
                    const avgStep =
                      positions.reduce((acc, p) => acc + p.step, 0) / positions.length;
                    const stemUp = avgStep < middleStep;

                    const topY = Math.min(...positions.map((p) => p.y));
                    const bottomY = Math.max(...positions.map((p) => p.y));
                    const stemX = stemUp ? xBase + 5.8 : xBase - 5.8;
                    const stemLen = Math.round(21 * Math.min(scale, 1.25));
                    const stemEndY = stemUp ? topY - stemLen : bottomY + stemLen;

                    return (
                      <g key={`${ev.id}-${clef}`}>
                        {hasStem && (
                          <line
                            x1={stemX}
                            x2={stemX}
                            y1={stemUp ? bottomY : topY}
                            y2={stemEndY}
                            stroke={color}
                            strokeWidth={1.5}
                          />
                        )}

                        {hasFlag && (
                          <path
                            d={
                              stemUp
                                ? `M ${stemX} ${stemEndY} Q ${stemX + 9} ${stemEndY + 7} ${stemX + 5} ${stemEndY + 15}`
                                : `M ${stemX} ${stemEndY} Q ${stemX + 9} ${stemEndY - 7} ${stemX + 5} ${stemEndY - 15}`
                            }
                            fill="none"
                            stroke={color}
                            strokeWidth={1.8}
                            strokeLinecap="round"
                          />
                        )}

                        {positions.map((p, pIdx) => {
                          const prev = pIdx > 0 ? positions[pIdx - 1] : null;
                          const secondOffset =
                            prev && Math.abs(p.step - prev.step) <= 1 ? (stemUp ? 11 : -11) : 0;
                          const cx = xBase + secondOffset;
                          const ledgers = getLedgerLineYs(p.step, clef, stepPx, trebleE4Y, bassA3Y);

                          return (
                            <g key={`${ev.id}-${clef}-${p.midi}`}>
                              {ledgers.map((ly, li) => (
                                <line
                                  key={li}
                                  x1={cx - 10}
                                  x2={cx + 10}
                                  y1={ly}
                                  y2={ly}
                                  stroke="rgba(203, 213, 225, 0.5)"
                                  strokeWidth={1.2}
                                />
                              ))}

                              {isAccidental(p.midi) && (
                                <text
                                  x={cx - 14}
                                  y={p.y + 3.5}
                                  fill={color}
                                  fontSize="12"
                                  fontWeight="700"
                                >
                                  {useFlats ? '♭' : '♯'}
                                </text>
                              )}

                              <ellipse
                                cx={cx}
                                cy={p.y}
                                rx={Math.min(6.4, 5.6 * Math.max(0.9, scale * 0.95))}
                                ry={Math.min(4.8, 4.1 * Math.max(0.9, scale * 0.95))}
                                transform={`rotate(-18 ${cx} ${p.y})`}
                                fill={isHollow ? '#090d14' : color}
                                stroke={color}
                                strokeWidth={isHollow ? 2 : 1}
                              />

                              {hasDot && (
                                <circle cx={cx + 9.5} cy={p.y - 1.5} r={2} fill={color} />
                              )}

                              {showFingers && p.finger && (
                                <text
                                  x={pIdx > 0 && pIdx < positions.length - 1 ? cx + 11 : cx}
                                  y={
                                    pIdx > 0 && pIdx < positions.length - 1
                                      ? p.y + 3
                                      : clef === 'treble'
                                        ? stemUp
                                          ? p.y + 12
                                          : p.y - 8
                                        : p.y + 12
                                  }
                                  fill="#fbbf24"
                                  fontSize="9"
                                  fontWeight="800"
                                  textAnchor={pIdx > 0 && pIdx < positions.length - 1 ? 'start' : 'middle'}
                                >
                                  {p.finger}
                                </text>
                              )}
                            </g>
                          );
                        })}
                      </g>
                    );
                  };

                  const canShowLabel = labelVisibleSet.has(ev.id);
                  const compactLabel =
                    ev.notes.length <= 2
                      ? ev.notes.map((n) => midiToNoteName(n, useFlats)).join('+')
                      : `${midiToNoteName(ev.notes[ev.notes.length - 1], useFlats)}+${ev.notes.length - 1}`;

                  return (
                    <g
                      key={ev.id}
                      style={{ cursor: onJumpToStep ? 'pointer' : 'inherit' }}
                      onClick={() => {
                        if (dragRef.current?.moved) return;
                        onJumpToStep?.(idx);
                      }}
                    >
                      <rect
                        x={xBase - 13}
                        y={16}
                        width={26}
                        height={svgHeight - 30}
                        rx={5}
                        fill={isCurrent ? 'rgba(56, 189, 248, 0.1)' : 'transparent'}
                      />
                      {renderClefGroup(trebleNotes, 'treble')}
                      {renderClefGroup(bassNotes, 'bass')}
                      {canShowLabel && (
                        <text
                          x={xBase}
                          y={labelY}
                          fill={isCurrent ? '#7dd3fc' : '#94a3b8'}
                          fontSize="9"
                          fontWeight="700"
                          textAnchor="middle"
                        >
                          {compactLabel}
                        </text>
                      )}
                    </g>
                  );
                });
                })()}

                {/* Live user-played notes shown right at the active playhead */}
                {renderLivePlayedNotes(playheadX)}
              </svg>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
