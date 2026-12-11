import React from 'react';
import { Award, ArrowRight, RotateCcw, Sparkles, Timer } from 'lucide-react';
import type { PracticeMode, SessionSummary } from '../types/music';

interface SessionSummaryModalProps {
  summary: SessionSummary | null;
  hasNextLesson: boolean;
  onClose: () => void;
  onRetry: () => void;
  onSwitchMode: (mode: PracticeMode) => void;
  onNextLesson: () => void;
}

export const SessionSummaryModal: React.FC<SessionSummaryModalProps> = ({
  summary,
  hasNextLesson,
  onClose,
  onRetry,
  onSwitchMode,
  onNextLesson,
}) => {
  if (!summary) return null;

  const isGreat = summary.accuracyPercent >= 85;
  const tendencyText =
    summary.tendency === 'rushing'
      ? `Rushing (${Math.round(summary.avgOffsetMs)}ms early on average)`
      : summary.tendency === 'dragging'
        ? `Dragging (+${Math.round(summary.avgOffsetMs)}ms late on average)`
        : `Steady (${summary.avgOffsetMs >= 0 ? '+' : ''}${Math.round(summary.avgOffsetMs)}ms)`;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(2, 6, 23, 0.78)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 110,
        padding: '16px',
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '480px',
          background: 'var(--bg-panel)',
          border: '1px solid var(--border-strong)',
          borderRadius: '16px',
          padding: '24px',
          boxShadow: '0 24px 60px rgba(0,0,0,0.6)',
          display: 'flex',
          flexDirection: 'column',
          gap: '18px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div
            style={{
              width: '46px',
              height: '46px',
              borderRadius: '12px',
              background: isGreat ? 'rgba(16, 185, 129, 0.16)' : 'rgba(245, 158, 11, 0.16)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: isGreat ? '#34d399' : '#fbbf24',
            }}
          >
            <Award size={26} />
          </div>
          <div>
            <div style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>
              Lesson Complete
            </div>
            <h2 style={{ margin: 0, fontSize: '19px', fontWeight: 800 }}>
              {summary.lessonTitle}
            </h2>
          </div>
        </div>

        {/* Big Score Grid */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px' }}>
          <div style={{ background: 'var(--bg-panel-alt)', padding: '12px', borderRadius: '10px', textAlign: 'center' }}>
            <div style={{ fontSize: '24px', fontWeight: 800, color: isGreat ? '#34d399' : '#fbbf24' }}>
              {summary.accuracyPercent}%
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>Accuracy</div>
          </div>

          <div style={{ background: 'var(--bg-panel-alt)', padding: '12px', borderRadius: '10px', textAlign: 'center' }}>
            <div style={{ fontSize: '24px', fontWeight: 800, color: '#38bdf8' }}>
              {summary.hitEvents}/{summary.totalEvents}
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>Notes Hit</div>
          </div>

          <div style={{ background: 'var(--bg-panel-alt)', padding: '12px', borderRadius: '10px', textAlign: 'center' }}>
            <div style={{ fontSize: '24px', fontWeight: 800, color: '#f43f5e' }}>
              {summary.wrongNoteCount}
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>Extra Wrong Keys</div>
          </div>
        </div>

        {/* Timing Details for Metronome & Adaptive */}
        {summary.mode !== 'wait' && (
          <div
            style={{
              background: 'var(--bg-panel-alt)',
              borderRadius: '12px',
              padding: '14px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
              fontSize: '13px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 700, color: 'var(--text-primary)' }}>
              <Timer size={15} color="#38bdf8" />
              Timing & Tempo Analysis
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-secondary)' }}>
              <span>Perfect / Early / Late / Missed:</span>
              <strong style={{ color: 'var(--text-primary)' }}>
                {summary.perfectCount} / {summary.earlyCount} / {summary.lateCount} / {summary.missedCount}
              </strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-secondary)' }}>
              <span>Timing Tendency:</span>
              <strong style={{ color: summary.tendency === 'steady' ? '#34d399' : '#fbbf24' }}>
                {tendencyText}
              </strong>
            </div>
            {summary.mode === 'adaptive' && (
              <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-secondary)' }}>
                <span>Adaptive Tempo:</span>
                <strong style={{ color: '#c4b5fd' }}>
                  {summary.startBpm} BPM → {summary.endBpm} BPM
                </strong>
              </div>
            )}
          </div>
        )}

        {/* Next Step Suggestion */}
        {summary.mode === 'wait' && (
          <div
            style={{
              background: 'rgba(56, 189, 248, 0.1)',
              border: '1px solid rgba(56, 189, 248, 0.25)',
              borderRadius: '10px',
              padding: '10px 12px',
              fontSize: '12.5px',
              color: '#bae6fd',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
            }}
          >
            <span>Ready to add rhythm? Try this same lesson with the Metronome!</span>
            <button
              onClick={() => onSwitchMode('metronome')}
              style={{
                padding: '6px 10px',
                borderRadius: '7px',
                border: 'none',
                background: '#0284c7',
                color: '#fff',
                fontWeight: 700,
                fontSize: '12px',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              Try Metronome
            </button>
          </div>
        )}

        {/* Actions */}
        <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          <button
            onClick={onRetry}
            style={{
              padding: '9px 14px',
              borderRadius: '9px',
              border: '1px solid var(--border-strong)',
              background: 'var(--bg-elevated)',
              color: 'var(--text-primary)',
              fontWeight: 600,
              fontSize: '13px',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              cursor: 'pointer',
            }}
          >
            <RotateCcw size={15} />
            Practice Again
          </button>

          {summary.mode === 'metronome' && (
            <button
              onClick={() => onSwitchMode('adaptive')}
              style={{
                padding: '9px 14px',
                borderRadius: '9px',
                border: '1px solid rgba(167, 139, 250, 0.4)',
                background: 'rgba(167, 139, 250, 0.15)',
                color: '#ddd6fe',
                fontWeight: 600,
                fontSize: '13px',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                cursor: 'pointer',
              }}
            >
              <Sparkles size={15} />
              Smart Tempo Mode
            </button>
          )}

          {hasNextLesson && (
            <button
              onClick={onNextLesson}
              style={{
                padding: '9px 16px',
                borderRadius: '9px',
                border: 'none',
                background: '#10b981',
                color: '#052e16',
                fontWeight: 700,
                fontSize: '13px',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                cursor: 'pointer',
              }}
            >
              Next Lesson
              <ArrowRight size={15} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

