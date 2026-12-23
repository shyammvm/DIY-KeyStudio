import React, { useMemo } from 'react';
import type { FingerNumber, KeyLabelMode } from '../types/music';
import { KEYBOARD_61_MAX_MIDI, KEYBOARD_61_MIN_MIDI, isBlackKey, midiToNoteName } from '../utils/musicTheory';

interface PianoKeyboardProps {
  minMidi?: number;
  maxMidi?: number;
  activeNotes: Set<number>;
  targetNotes: number[];
  targetFingers?: (FingerNumber | undefined)[];
  targetHands?: Array<'left' | 'right'>;
  showFingering?: boolean;
  wrongNotes: Set<number>;
  hitNotes: Set<number>;
  labelMode: KeyLabelMode;
  attachedAbove?: boolean;
  height?: number;
  onPressNote: (midi: number) => void;
  onReleaseNote: (midi: number) => void;
}

export interface KeyColumnGeometry {
  leftPercent: number;
  widthPercent: number;
  isBlack: boolean;
}

export interface KeyboardLayout {
  whiteKeys: number[];
  blackKeys: Array<{ midi: number; leftWhiteIndex: number }>;
  whiteWidthPercent: number;
  blackWidthPercent: number;
  keyColumns: Map<number, KeyColumnGeometry>;
}

export function computeKeyboardLayout(minMidi: number, maxMidi: number): KeyboardLayout {
  const whiteKeys: number[] = [];
  const blackKeys: Array<{ midi: number; leftWhiteIndex: number }> = [];

  for (let m = minMidi; m <= maxMidi; m++) {
    if (isBlackKey(m)) {
      blackKeys.push({
        midi: m,
        leftWhiteIndex: whiteKeys.length - 1,
      });
    } else {
      whiteKeys.push(m);
    }
  }

  const totalWhites = Math.max(1, whiteKeys.length);
  const whiteWidthPercent = 100 / totalWhites;
  const blackWidthPercent = whiteWidthPercent * 0.62;
  const keyColumns = new Map<number, KeyColumnGeometry>();

  whiteKeys.forEach((midi, idx) => {
    keyColumns.set(midi, {
      leftPercent: idx * whiteWidthPercent,
      widthPercent: whiteWidthPercent,
      isBlack: false,
    });
  });

  blackKeys.forEach(({ midi, leftWhiteIndex }) => {
    if (leftWhiteIndex < 0) return;
    keyColumns.set(midi, {
      leftPercent: (leftWhiteIndex + 1) * whiteWidthPercent - blackWidthPercent / 2,
      widthPercent: blackWidthPercent,
      isBlack: true,
    });
  });

  return { whiteKeys, blackKeys, whiteWidthPercent, blackWidthPercent, keyColumns };
}

export const PianoKeyboard: React.FC<PianoKeyboardProps> = ({
  minMidi = KEYBOARD_61_MIN_MIDI,
  maxMidi = KEYBOARD_61_MAX_MIDI,
  activeNotes,
  targetNotes,
  targetFingers,
  targetHands,
  showFingering = true,
  wrongNotes,
  hitNotes,
  labelMode,
  attachedAbove = false,
  height,
  onPressNote,
  onReleaseNote,
}) => {
  const { whiteKeys, blackKeys, whiteWidthPercent, blackWidthPercent } = useMemo(
    () => computeKeyboardLayout(minMidi, maxMidi),
    [minMidi, maxMidi]
  );

  const targetFingerMap = useMemo(() => {
    const map = new Map<number, { finger: FingerNumber; hand: 'left' | 'right' }>();
    targetNotes.forEach((n, idx) => {
      if (targetFingers && targetFingers[idx]) {
        const hand = targetHands?.[idx] ?? (n < 60 ? 'left' : 'right');
        map.set(n, { finger: targetFingers[idx], hand });
      }
    });
    return map;
  }, [targetNotes, targetFingers, targetHands]);

  const totalWhites = whiteKeys.length;
  const isCompact = totalWhites > 24;

  const getWhiteKeyStyle = (midi: number): React.CSSProperties => {
    const isActive = activeNotes.has(midi);
    const isWrong = wrongNotes.has(midi);
    const isHit = hitNotes.has(midi);
    const isTarget = targetNotes.includes(midi);

    let background = 'linear-gradient(180deg, #fafaf9 0%, #f3f1ec 88%, #e4e1da 100%)';
    let borderColor = '#b8b4ab';

    if (isWrong) {
      background = 'linear-gradient(180deg, #fecdd3 0%, #fb7185 85%, #e11d48 100%)';
      borderColor = '#e11d48';
    } else if (isHit || (isActive && isTarget)) {
      background = 'linear-gradient(180deg, #a7f3d0 0%, #34d399 85%, #059669 100%)';
      borderColor = '#059669';
    } else if (isActive) {
      background = 'linear-gradient(180deg, #fde68a 0%, #fbbf24 85%, #d97706 100%)';
      borderColor = '#d97706';
    } else if (isTarget) {
      background = 'linear-gradient(180deg, #e0f2fe 0%, #7dd3fc 85%, #0284c7 100%)';
      borderColor = '#0284c7';
    }

    return {
      width: `${whiteWidthPercent}%`,
      background,
      borderColor,
      transform: isActive ? 'translateY(2px)' : 'translateY(0)',
      boxShadow: isActive
        ? 'inset 0 3px 7px rgba(0,0,0,0.28)'
        : 'inset 0 -3px 0 rgba(168, 162, 152, 0.35)',
    };
  };

  const getBlackKeyStyle = (midi: number, leftWhiteIndex: number): React.CSSProperties => {
    const isActive = activeNotes.has(midi);
    const isWrong = wrongNotes.has(midi);
    const isHit = hitNotes.has(midi);
    const isTarget = targetNotes.includes(midi);

    const leftPercent = (leftWhiteIndex + 1) * whiteWidthPercent - blackWidthPercent / 2;

    let background = 'linear-gradient(180deg, #27272a 0%, #111318 75%, #050608 100%)';
    if (isWrong) {
      background = 'linear-gradient(180deg, #fb7185 0%, #be123c 100%)';
    } else if (isHit || (isActive && isTarget)) {
      background = 'linear-gradient(180deg, #34d399 0%, #047857 100%)';
    } else if (isActive) {
      background = 'linear-gradient(180deg, #fbbf24 0%, #b45309 100%)';
    } else if (isTarget) {
      background = 'linear-gradient(180deg, #38bdf8 0%, #0369a1 100%)';
    }

    return {
      left: `${leftPercent}%`,
      width: `${blackWidthPercent}%`,
      background,
      transform: isActive ? 'translateY(2px)' : 'translateY(0)',
      boxShadow: isActive
        ? '0 1px 3px rgba(0,0,0,0.55), inset 0 2px 4px rgba(0,0,0,0.4)'
        : '0 4px 8px rgba(0,0,0,0.55), inset 0 1px 0 rgba(255,255,255,0.12)',
    };
  };

  const shouldShowWhiteLabel = (midi: number): boolean => {
    if (labelMode === 'all') return true;
    if (labelMode === 'c_only') return midi % 12 === 0;
    return false;
  };

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        height: height ? `${height}px` : isCompact ? '128px' : '142px',
        background: '#090d14',
        borderRadius: attachedAbove ? '0 0 10px 10px' : '10px',
        padding: attachedAbove ? '3px 6px 8px' : '6px 6px 8px',
        border: '1px solid rgba(255, 255, 255, 0.07)',
        borderTop: attachedAbove ? 'none' : '1px solid rgba(255, 255, 255, 0.07)',
        boxShadow: 'inset 0 4px 14px rgba(0,0,0,0.6), 0 12px 30px rgba(0,0,0,0.35)',
        userSelect: 'none',
        touchAction: 'none',
      }}
    >
      {/* Top felt strip */}
      <div
        style={{
          height: '4px',
          background: 'linear-gradient(90deg, #3f0d12, #58151c, #3f0d12)',
          borderRadius: '3px 3px 0 0',
          marginBottom: '2px',
        }}
      />

      <div style={{ position: 'relative', width: '100%', height: 'calc(100% - 7px)' }}>
        {/* White keys */}
        <div style={{ display: 'flex', width: '100%', height: '100%' }}>
          {whiteKeys.map((midi) => {
            const isTarget = targetNotes.includes(midi);
            const fingerInfo = targetFingerMap.get(midi);
            const fingerColor = fingerInfo?.hand === 'left' ? '#c4b5fd' : '#38bdf8';
            const isMiddleC = midi === 60;
            const noteName = midiToNoteName(midi);

            return (
              <div
                key={midi}
                role="button"
                aria-label={`Piano key ${noteName}`}
                className={isTarget && !activeNotes.has(midi) ? 'key-target-pulse' : undefined}
                onPointerDown={(e) => {
                  e.preventDefault();
                  onPressNote(midi);
                }}
                onPointerUp={() => onReleaseNote(midi)}
                onPointerLeave={(e) => {
                  if (e.buttons > 0 && activeNotes.has(midi)) onReleaseNote(midi);
                }}
                style={{
                  ...getWhiteKeyStyle(midi),
                  height: '100%',
                  borderStyle: 'solid',
                  borderWidth: '1px',
                  borderRadius: '0 0 6px 6px',
                  position: 'relative',
                  cursor: 'pointer',
                  transition: 'transform 50ms ease, background 90ms ease',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'flex-end',
                  alignItems: 'center',
                  paddingBottom: isCompact ? '4px' : '7px',
                }}
              >
                {/* Finger badge for target note */}
                {showFingering && isTarget && fingerInfo && (
                  <div
                    title={`${fingerInfo.hand === 'left' ? 'Left' : 'Right'} hand finger ${fingerInfo.finger}`}
                    style={{
                      width: isCompact ? '18px' : '24px',
                      height: isCompact ? '18px' : '24px',
                      borderRadius: '999px',
                      background: '#0f172a',
                      color: fingerColor,
                      border: `2px solid ${fingerColor}`,
                      fontSize: isCompact ? '10px' : '12px',
                      fontWeight: 700,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      marginBottom: '4px',
                      boxShadow: '0 2px 6px rgba(0,0,0,0.45)',
                    }}
                  >
                    {fingerInfo.finger}
                  </div>
                )}

                {/* Middle C dot */}
                {isMiddleC && (
                  <span
                    title="Middle C (C4)"
                    style={{
                      fontSize: isCompact ? '8px' : '10px',
                      fontWeight: 800,
                      color: isTarget ? '#082f49' : '#b45309',
                      background: 'rgba(245, 158, 11, 0.2)',
                      padding: isCompact ? '1px 3px' : '1px 5px',
                      borderRadius: '4px',
                      marginBottom: '2px',
                    }}
                  >
                    {isCompact ? 'C4' : 'Mid C'}
                  </span>
                )}

                {shouldShowWhiteLabel(midi) && !isMiddleC && (
                  <span
                    style={{
                      fontSize: isCompact ? '9px' : '11px',
                      fontWeight: 600,
                      color: activeNotes.has(midi) || isTarget ? '#0f172a' : '#475569',
                      lineHeight: 1,
                    }}
                  >
                    {isCompact ? noteName.replace(/[0-9]/g, '') : noteName}
                  </span>
                )}
              </div>
            );
          })}
        </div>

        {/* Black keys */}
        {blackKeys.map(({ midi, leftWhiteIndex }) => {
          if (leftWhiteIndex < 0) return null;
          const isTarget = targetNotes.includes(midi);
          const fingerInfo = targetFingerMap.get(midi);
          const fingerColor = fingerInfo?.hand === 'left' ? '#c4b5fd' : '#38bdf8';
          const noteName = midiToNoteName(midi);

          return (
            <div
              key={midi}
              role="button"
              aria-label={`Piano key ${noteName}`}
              className={isTarget && !activeNotes.has(midi) ? 'key-target-pulse' : undefined}
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onPressNote(midi);
              }}
              onPointerUp={(e) => {
                e.stopPropagation();
                onReleaseNote(midi);
              }}
              onPointerLeave={(e) => {
                if (e.buttons > 0 && activeNotes.has(midi)) onReleaseNote(midi);
              }}
              style={{
                ...getBlackKeyStyle(midi, leftWhiteIndex),
                position: 'absolute',
                top: 0,
                height: '62%',
                borderRadius: '0 0 5px 5px',
                border: '1px solid #020617',
                zIndex: 10,
                cursor: 'pointer',
                transition: 'transform 50ms ease, background 90ms ease',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'flex-end',
                alignItems: 'center',
                paddingBottom: '6px',
              }}
            >
              {showFingering && isTarget && fingerInfo && (
                <div
                  title={`${fingerInfo.hand === 'left' ? 'Left' : 'Right'} hand finger ${fingerInfo.finger}`}
                  style={{
                    width: isCompact ? '15px' : '20px',
                    height: isCompact ? '15px' : '20px',
                    borderRadius: '999px',
                    background: '#0f172a',
                    color: fingerColor,
                    border: `1.5px solid ${fingerColor}`,
                    fontSize: isCompact ? '9px' : '11px',
                    fontWeight: 700,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    marginBottom: '3px',
                  }}
                >
                  {fingerInfo.finger}
                </div>
              )}
              {labelMode === 'all' && !isCompact && (
                <span style={{ fontSize: '9px', color: '#cbd5e1', fontWeight: 600 }}>
                  {noteName}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

