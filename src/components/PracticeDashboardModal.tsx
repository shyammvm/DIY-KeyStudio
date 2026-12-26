import React, { useMemo, useState } from 'react';
import {
  Award,
  Calendar,
  CheckCircle2,
  Clock,
  Flame,
  Target,
  TrendingUp,
  Trophy,
  X,
} from 'lucide-react';
import { getLessonGrade, type PracticeProgress } from '../services/sheetSync';
import {
  computeDailyStreakSummary,
  formatDurationCompact,
  getRecentDailyActivity,
} from '../utils/practiceStats';

interface PracticeDashboardModalProps {
  isOpen: boolean;
  progress: PracticeProgress;
  totalCurriculumLessons: number;
  onUpdateDailyGoal: (minutes: number) => void;
  onSelectLesson?: (lessonId: string) => void;
  onClose: () => void;
}

const GOAL_PRESETS = [15, 30, 45, 60];

export const PracticeDashboardModal: React.FC<PracticeDashboardModalProps> = ({
  isOpen,
  progress,
  totalCurriculumLessons,
  onUpdateDailyGoal,
  onSelectLesson,
  onClose,
}) => {
  const streak = useMemo(() => computeDailyStreakSummary(progress), [progress]);
  const recent14 = useMemo(() => getRecentDailyActivity(progress, 14), [progress]);
  const [customGoalInput, setCustomGoalInput] = useState<string>(String(streak.goalMinutes));

  // Sync local input when modal opens or goal changes externally
  React.useEffect(() => {
    if (isOpen) {
      setCustomGoalInput(String(streak.goalMinutes));
    }
  }, [isOpen, streak.goalMinutes]);

  const lessonStatsList = useMemo(() => Object.values(progress.lessons ?? {}), [progress.lessons]);
  const completedLessonsCount = useMemo(
    () => lessonStatsList.filter((l) => (l.completions ?? 0) > 0).length,
    [lessonStatsList]
  );
  const avgBestAccuracy = useMemo(() => {
    if (lessonStatsList.length === 0) return null;
    const sum = lessonStatsList.reduce((acc, l) => acc + (l.bestAccuracy || 0), 0);
    return Math.round(sum / lessonStatsList.length);
  }, [lessonStatsList]);

  if (!isOpen) return null;

  const pct = Math.round(streak.todayProgressRatio * 100);
  const remainingSeconds = Math.max(0, streak.goalMinutes * 60 - streak.todaySeconds);
  const remainingMinutes = Math.ceil(remainingSeconds / 60);

  // SVG progress ring geometry
  const ringSize = 96;
  const strokeWidth = 8;
  const radius = (ringSize - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - streak.todayProgressRatio);

  // Bar chart max scale
  const maxChartMinutes = Math.max(
    streak.goalMinutes,
    ...recent14.map((d) => d.minutes),
    15
  );

  const commitCustomGoal = () => {
    const parsed = Number(customGoalInput);
    if (Number.isFinite(parsed) && parsed >= 5 && parsed <= 240) {
      onUpdateDailyGoal(Math.round(parsed));
    } else {
      setCustomGoalInput(String(streak.goalMinutes));
    }
  };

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
        zIndex: 115,
        padding: '16px',
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '680px',
          maxHeight: '90vh',
          overflowY: 'auto',
          background: 'var(--bg-panel)',
          border: '1px solid var(--border-strong)',
          borderRadius: '16px',
          padding: '22px',
          boxShadow: '0 24px 60px rgba(0,0,0,0.65)',
          display: 'flex',
          flexDirection: 'column',
          gap: '18px',
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '11px' }}>
            <div
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '11px',
                background: streak.todayGoalMet
                  ? 'rgba(16, 185, 129, 0.16)'
                  : 'rgba(251, 191, 36, 0.16)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: streak.todayGoalMet ? '#34d399' : '#fbbf24',
              }}
            >
              <Flame size={21} />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: 'var(--text-primary)' }}>
                Practice Dashboard & Daily Streak
              </h2>
              <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                Track your daily {streak.goalMinutes}-minute goal, streak history & recent sessions
              </div>
            </div>
          </div>

          <button
            onClick={onClose}
            aria-label="Close dashboard"
            style={{
              width: '32px',
              height: '32px',
              borderRadius: '8px',
              border: '1px solid var(--border-subtle)',
              background: 'var(--bg-elevated)',
              color: 'var(--text-secondary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Today's Goal Card + Customisable Target */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: '18px',
            padding: '16px',
            borderRadius: '13px',
            background: 'var(--bg-elevated)',
            border: `1px solid ${streak.todayGoalMet ? 'rgba(16, 185, 129, 0.35)' : 'var(--border-subtle)'}`,
          }}
        >
          {/* SVG Ring */}
          <div style={{ position: 'relative', width: ringSize, height: ringSize, flexShrink: 0 }}>
            <svg width={ringSize} height={ringSize} style={{ transform: 'rotate(-90deg)' }}>
              <circle
                cx={ringSize / 2}
                cy={ringSize / 2}
                r={radius}
                fill="none"
                stroke="rgba(148, 163, 184, 0.18)"
                strokeWidth={strokeWidth}
              />
              <circle
                cx={ringSize / 2}
                cy={ringSize / 2}
                r={radius}
                fill="none"
                stroke={streak.todayGoalMet ? '#10b981' : '#f59e0b'}
                strokeWidth={strokeWidth}
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                style={{ transition: 'stroke-dashoffset 0.35s ease' }}
              />
            </svg>
            <div
              style={{
                position: 'absolute',
                inset: 0,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <span
                style={{
                  fontSize: '18px',
                  fontWeight: 800,
                  color: streak.todayGoalMet ? '#34d399' : 'var(--text-primary)',
                  lineHeight: 1.1,
                }}
              >
                {pct}%
              </span>
              <span style={{ fontSize: '10px', color: 'var(--text-muted)', fontWeight: 600 }}>
                TODAY
              </span>
            </div>
          </div>

          {/* Today Details & Goal Customizer */}
          <div style={{ flex: 1, minWidth: '220px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
              <div>
                <div style={{ fontSize: '15px', fontWeight: 700, color: 'var(--text-primary)' }}>
                  {formatDurationCompact(streak.todaySeconds)}{' '}
                  <span style={{ fontSize: '13px', fontWeight: 500, color: 'var(--text-secondary)' }}>
                    / {streak.goalMinutes}m daily goal
                  </span>
                </div>
                <div style={{ fontSize: '12px', color: streak.todayGoalMet ? '#34d399' : 'var(--text-secondary)', marginTop: '2px', display: 'flex', alignItems: 'center', gap: '5px' }}>
                  {streak.todayGoalMet ? (
                    <>
                      <CheckCircle2 size={13} />
                      <span>Daily goal complete! Your streak is locked in for today.</span>
                    </>
                  ) : (
                    <span>{remainingMinutes}m left today to keep your daily streak going.</span>
                  )}
                </div>
              </div>
            </div>

            {/* Customise Daily Goal */}
            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
              <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-muted)', marginRight: '2px' }}>
                Daily Target:
              </span>
              {GOAL_PRESETS.map((mins) => {
                const active = streak.goalMinutes === mins;
                return (
                  <button
                    key={mins}
                    onClick={() => {
                      setCustomGoalInput(String(mins));
                      onUpdateDailyGoal(mins);
                    }}
                    style={{
                      padding: '3px 9px',
                      borderRadius: '6px',
                      border: `1px solid ${active ? 'rgba(56, 189, 248, 0.55)' : 'var(--border-subtle)'}`,
                      background: active ? 'rgba(56, 189, 248, 0.16)' : 'var(--bg-panel)',
                      color: active ? '#7dd3fc' : 'var(--text-secondary)',
                      fontSize: '11.5px',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {mins}m
                  </button>
                );
              })}

              <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginLeft: '4px' }}>
                <input
                  type="number"
                  min={5}
                  max={240}
                  value={customGoalInput}
                  onChange={(e) => setCustomGoalInput(e.target.value)}
                  onBlur={commitCustomGoal}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitCustomGoal();
                  }}
                  aria-label="Custom daily goal minutes"
                  style={{
                    width: '54px',
                    padding: '3px 6px',
                    borderRadius: '6px',
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-panel)',
                    color: 'var(--text-primary)',
                    fontSize: '11.5px',
                    fontWeight: 700,
                    textAlign: 'center',
                  }}
                />
                <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>min</span>
              </div>
            </div>
          </div>
        </div>

        {/* KPI Grid */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
            gap: '10px',
          }}
        >
          <KpiCard
            icon={<Flame size={15} color="#fbbf24" />}
            label="Daily Streak"
            value={`${streak.currentStreak}d`}
            sub={`Best: ${streak.longestStreak}d`}
          />
          <KpiCard
            icon={<Clock size={15} color="#38bdf8" />}
            label="Total Practice"
            value={formatDurationCompact(streak.totalSecondsAllTime)}
            sub={`${streak.activeDaysCount} active day${streak.activeDaysCount === 1 ? '' : 's'}`}
          />
          <KpiCard
            icon={<Trophy size={15} color="#34d399" />}
            label="Lessons Done"
            value={`${completedLessonsCount}/${totalCurriculumLessons}`}
            sub={`${progress.totalReps || 0} total reps`}
          />
          <KpiCard
            icon={<TrendingUp size={15} color="#a78bfa" />}
            label="Avg Best Score"
            value={avgBestAccuracy !== null ? `${avgBestAccuracy}%` : '—'}
            sub={`${progress.sessions?.length || 0} recent logs`}
          />
        </div>

        {/* 14-Day Activity Chart */}
        <div
          style={{
            padding: '14px 16px',
            borderRadius: '12px',
            background: 'var(--bg-elevated)',
            border: '1px solid var(--border-subtle)',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12.5px', fontWeight: 700, color: 'var(--text-primary)' }}>
              <Calendar size={14} color="#38bdf8" />
              <span>Last 14 Days Practice</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '11px', color: 'var(--text-muted)' }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                <span style={{ width: '8px', height: '8px', borderRadius: '2px', background: '#10b981' }} />
                Goal met ({streak.goalMinutes}m+)
              </span>
              <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                <span style={{ width: '8px', height: '8px', borderRadius: '2px', background: '#38bdf8' }} />
                Partial
              </span>
            </div>
          </div>

          <div style={{ position: 'relative', height: '104px', display: 'flex', alignItems: 'flex-end', gap: '6px', paddingTop: '12px' }}>
            {/* Goal dashed line */}
            <div
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                bottom: `${Math.min(100, (streak.goalMinutes / maxChartMinutes) * 82) + 18}px`,
                borderTop: '1px dashed rgba(251, 191, 36, 0.45)',
                pointerEvents: 'none',
              }}
            />

            {recent14.map((day) => {
              const barHeight =
                day.seconds > 0
                  ? Math.max(5, Math.round((day.minutes / maxChartMinutes) * 76))
                  : 3;
              const barColor = day.goalMet
                ? '#10b981'
                : day.seconds > 0
                  ? '#38bdf8'
                  : 'rgba(148, 163, 184, 0.16)';

              return (
                <div
                  key={day.dateKey}
                  title={`${day.dateKey}: ${formatDurationCompact(day.seconds)}${day.goalMet ? ' (Goal Met)' : ''}`}
                  style={{
                    flex: 1,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  <div
                    style={{
                      width: '100%',
                      maxWidth: '24px',
                      height: `${barHeight}px`,
                      borderRadius: '4px 4px 2px 2px',
                      background: barColor,
                      border: day.isToday ? '1px solid rgba(255,255,255,0.45)' : 'none',
                      transition: 'height 0.25s ease',
                    }}
                  />
                  <span
                    style={{
                      fontSize: '10px',
                      fontWeight: day.isToday ? 800 : 600,
                      color: day.isToday ? '#fcd34d' : 'var(--text-muted)',
                    }}
                  >
                    {day.dayLetter}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Recent Practice Sessions */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12.5px', fontWeight: 700, color: 'var(--text-primary)' }}>
            <Target size={14} color="#a78bfa" />
            <span>Recent Sessions</span>
          </div>

          {(!progress.sessions || progress.sessions.length === 0) ? (
            <div
              style={{
                padding: '16px',
                borderRadius: '10px',
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border-subtle)',
                fontSize: '12.5px',
                color: 'var(--text-secondary)',
                textAlign: 'center',
              }}
            >
              Complete a lesson or practice drill to see your session history and grades here.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '185px', overflowY: 'auto' }}>
              {progress.sessions.slice(0, 10).map((s) => {
                const grade = getLessonGrade(s.accuracyPercent);
                const dateObj = new Date(s.date);
                const dateLabel = Number.isNaN(dateObj.getTime())
                  ? ''
                  : dateObj.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
                return (
                  <button
                    key={s.id}
                    onClick={() => {
                      if (onSelectLesson) {
                        onSelectLesson(s.lessonId);
                        onClose();
                      }
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '10px',
                      padding: '8px 11px',
                      borderRadius: '9px',
                      background: 'var(--bg-elevated)',
                      border: '1px solid var(--border-subtle)',
                      color: 'var(--text-primary)',
                      cursor: onSelectLesson ? 'pointer' : 'default',
                      textAlign: 'left',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '9px', minWidth: 0 }}>
                      <span
                        style={{
                          width: '24px',
                          height: '24px',
                          borderRadius: '6px',
                          background: grade.bg,
                          border: `1px solid ${grade.border}`,
                          color: grade.color,
                          fontSize: '11.5px',
                          fontWeight: 800,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        {grade.letter}
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <div
                          style={{
                            fontSize: '12.5px',
                            fontWeight: 600,
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {s.title}
                        </div>
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                          {s.mode} · {s.endBpm} BPM · {dateLabel}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                      <Award size={13} color={grade.color} />
                      <span style={{ fontSize: '12.5px', fontWeight: 700, color: grade.color }}>
                        {s.accuracyPercent}%
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

const KpiCard: React.FC<{
  icon: React.ReactNode;
  label: string;
  value: string;
  sub: string;
}> = ({ icon, label, value, sub }) => (
  <div
    style={{
      padding: '11px 12px',
      borderRadius: '10px',
      background: 'var(--bg-elevated)',
      border: '1px solid var(--border-subtle)',
      display: 'flex',
      flexDirection: 'column',
      gap: '4px',
    }}
  >
    <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '11px', color: 'var(--text-muted)', fontWeight: 600 }}>
      {icon}
      <span>{label}</span>
    </div>
    <div style={{ fontSize: '18px', fontWeight: 800, color: 'var(--text-primary)', lineHeight: 1.15 }}>
      {value}
    </div>
    <div style={{ fontSize: '10.5px', color: 'var(--text-secondary)' }}>{sub}</div>
  </div>
);

