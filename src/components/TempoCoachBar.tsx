import React, { useRef } from 'react';
import { Gauge, Minus, Plus, Volume2, VolumeX } from 'lucide-react';
import type { PracticeMode } from '../types/music';

interface TempoCoachBarProps {
  mode: PracticeMode;
  bpm: number;
  targetBpm: number;
  minBpm: number;
  maxBpm: number;
  beatsPerMeasure: number;
  currentBeatInBar: number | null;
  metronomeSoundOn: boolean;
  avgOffsetMs: number;
  adaptiveNotice: string | null;
  onChangeBpm: (next: number) => void;
  onToggleMetronomeSound: () => void;
  middleSlot?: React.ReactNode;
}

export const TempoCoachBar: React.FC<TempoCoachBarProps> = ({
  mode,
  bpm,
  targetBpm,
  minBpm,
  maxBpm,
  beatsPerMeasure,
  currentBeatInBar,
  metronomeSoundOn,
  avgOffsetMs,
  adaptiveNotice,
  onChangeBpm,
  onToggleMetronomeSound,
  middleSlot,
}) => {
  const tapTimesRef = useRef<number[]>([]);

  const handleTapTempo = () => {
    const now = performance.now();
    const recent = tapTimesRef.current.filter((t) => now - t < 2500);
    recent.push(now);
    tapTimesRef.current = recent;

    if (recent.length >= 2) {
      let sum = 0;
      for (let i = 1; i < recent.length; i++) {
        sum += recent[i] - recent[i - 1];
      }
      const avgInterval = sum / (recent.length - 1);
      const tappedBpm = Math.round(60000 / avgInterval);
      onChangeBpm(Math.max(minBpm, Math.min(maxBpm, tappedBpm)));
    }
  };

  // Clamp timing offset (-160ms..+160ms) to gauge percentage (0..100%)
  const clampedOffset = Math.max(-160, Math.min(160, avgOffsetMs));
  const gaugePercent = 50 + (clampedOffset / 160) * 45;

  let timingStatus = 'In the Pocket';
  let timingColor = 'var(--accent-emerald)';
  if (avgOffsetMs < -45) {
    timingStatus = 'Rushing (Slow down slightly)';
    timingColor = 'var(--accent-amber)';
  } else if (avgOffsetMs > 45) {
    timingStatus = 'Dragging (Catch up to beat)';
    timingColor = 'var(--accent-amber)';
  }

  return (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '8px 10px',
        background: 'var(--bg-panel)',
        border: '1px solid var(--border-subtle)',
        borderRadius: '8px',
        padding: '4px 10px',
      }}
    >
      {/* Metronome Visual Dots + Click Toggle */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <button
          onClick={onToggleMetronomeSound}
          title={metronomeSoundOn ? 'Mute metronome click' : 'Unmute metronome click'}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '5px',
            padding: '4px 8px',
            borderRadius: '6px',
            border: '1px solid var(--border-strong)',
            background: metronomeSoundOn ? 'rgba(56, 189, 248, 0.14)' : 'var(--bg-elevated)',
            color: metronomeSoundOn ? 'var(--accent-cyan)' : 'var(--text-secondary)',
            cursor: 'pointer',
            fontSize: '11px',
            fontWeight: 600,
          }}
        >
          {metronomeSoundOn ? <Volume2 size={13} /> : <VolumeX size={13} />}
          <span>Metronome</span>
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
          {Array.from({ length: beatsPerMeasure }).map((_, idx) => {
            const isLit = currentBeatInBar === idx;
            const isAccent = idx === 0;
            return (
              <div
                key={idx}
                style={{
                  width: isAccent ? '12px' : '9px',
                  height: isAccent ? '12px' : '9px',
                  borderRadius: '999px',
                  background: isLit
                    ? isAccent
                      ? '#f59e0b'
                      : '#38bdf8'
                    : 'rgba(148, 163, 184, 0.2)',
                  boxShadow: isLit
                    ? `0 0 8px ${isAccent ? '#f59e0b' : '#38bdf8'}`
                    : 'none',
                  transition: 'all 75ms ease',
                }}
              />
            );
          })}
        </div>
      </div>

      {/* BPM Controls + Tap Tempo */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
        <button
          onClick={() => onChangeBpm(Math.max(minBpm, bpm - 5))}
          aria-label="Decrease BPM"
          style={{
            width: '23px',
            height: '23px',
            borderRadius: '6px',
            border: '1px solid var(--border-strong)',
            background: 'var(--bg-elevated)',
            color: 'var(--text-primary)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          <Minus size={12} />
        </button>

        <div style={{ minWidth: '52px', textAlign: 'center', display: 'flex', alignItems: 'baseline', justifyContent: 'center', gap: '3px' }}>
          <span style={{ fontSize: '13.5px', fontWeight: 800, lineHeight: 1 }}>{bpm}</span>
          <span style={{ fontSize: '9.5px', color: 'var(--text-muted)', fontWeight: 700 }}>
            {mode === 'adaptive' && bpm !== targetBpm ? `→${targetBpm}` : 'BPM'}
          </span>
        </div>

        <button
          onClick={() => onChangeBpm(Math.min(maxBpm, bpm + 5))}
          aria-label="Increase BPM"
          style={{
            width: '23px',
            height: '23px',
            borderRadius: '6px',
            border: '1px solid var(--border-strong)',
            background: 'var(--bg-elevated)',
            color: 'var(--text-primary)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          <Plus size={12} />
        </button>

        <input
          type="range"
          min={minBpm}
          max={maxBpm}
          value={bpm}
          onChange={(e) => onChangeBpm(Number(e.target.value))}
          style={{ width: '74px', accentColor: '#38bdf8', cursor: 'pointer' }}
        />

        <button
          onClick={handleTapTempo}
          style={{
            padding: '3px 8px',
            borderRadius: '6px',
            border: '1px solid var(--border-strong)',
            background: 'var(--bg-elevated)',
            color: 'var(--text-secondary)',
            fontSize: '11px',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          Tap
        </button>
      </div>

      {/* Inline Step Scrubber / Transport Controls */}
      {middleSlot && (
        <div style={{ flex: '1 1 280px', display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
          {middleSlot}
        </div>
      )}

      {/* Live Tempo Correction Coach (visible in Metronome & Adaptive modes) */}
      {(mode === 'adaptive' || mode === 'metronome') && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: '0 1 210px', justifyContent: 'flex-end' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: '150px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', fontWeight: 600 }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: '4px', color: timingColor }}>
                <Gauge size={13} />
                {timingStatus}
              </span>
              <span style={{ color: 'var(--text-muted)' }}>
                {avgOffsetMs > 0 ? `+${Math.round(avgOffsetMs)}ms` : `${Math.round(avgOffsetMs)}ms`}
              </span>
            </div>
            <div
              style={{
                position: 'relative',
                height: '8px',
                borderRadius: '999px',
                background: 'linear-gradient(90deg, rgba(245,158,11,0.35) 0%, rgba(16,185,129,0.45) 50%, rgba(245,158,11,0.35) 100%)',
                border: '1px solid rgba(148,163,184,0.2)',
              }}
            >
              {/* Center target tick */}
              <div
                style={{
                  position: 'absolute',
                  left: '50%',
                  top: '-2px',
                  bottom: '-2px',
                  width: '2px',
                  background: '#f8fafc',
                  transform: 'translateX(-50%)',
                }}
              />
              {/* Needle */}
              <div
                style={{
                  position: 'absolute',
                  left: `${gaugePercent}%`,
                  top: '50%',
                  width: '12px',
                  height: '12px',
                  borderRadius: '999px',
                  background: timingColor,
                  border: '2px solid #0f172a',
                  transform: 'translate(-50%, -50%)',
                  transition: 'left 180ms ease',
                }}
              />
            </div>
          </div>

          {adaptiveNotice && mode === 'adaptive' && (
            <span
              style={{
                fontSize: '11px',
                fontWeight: 600,
                padding: '4px 8px',
                borderRadius: '6px',
                background: 'rgba(167, 139, 250, 0.16)',
                color: '#c4b5fd',
                border: '1px solid rgba(167, 139, 250, 0.3)',
              }}
            >
              {adaptiveNotice}
            </span>
          )}
        </div>
      )}
    </div>
  );
};

