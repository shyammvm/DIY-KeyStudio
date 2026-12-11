import React, { useRef } from 'react';
import { GripHorizontal, Maximize2, Minimize2 } from 'lucide-react';

interface VerticalHeightSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  accentColor?: string;
  isExpanded: boolean;
  onChange: (nextHeight: number) => void;
  onToggleExpand: () => void;
}

export const VerticalHeightSlider: React.FC<VerticalHeightSliderProps> = ({
  label,
  value,
  min,
  max,
  accentColor = '#38bdf8',
  isExpanded,
  onChange,
  onToggleExpand,
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);

  const ratio = Math.max(0, Math.min(1, (value - min) / Math.max(1, max - min)));

  const updateFromClientY = (clientY: number) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.height <= 0) return;
    // Bottom of track = min height, Top of track = max height (intuitive vertical slider)
    const normalized = 1 - (clientY - rect.top) / rect.height;
    const clamped = Math.max(0, Math.min(1, normalized));
    onChange(Math.round(min + clamped * (max - min)));
  };

  return (
    <div
      style={{
        width: '38px',
        flexShrink: 0,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '4px',
        padding: '5px 3px',
        background: 'var(--bg-panel)',
        border: `1px solid ${isExpanded ? 'rgba(56, 189, 248, 0.55)' : 'var(--border-subtle)'}`,
        borderRadius: '8px',
        userSelect: 'none',
      }}
      title={`${label} height: ${Math.round(value)}px (drag slider or click Expand)`}
    >
      <button
        onClick={onToggleExpand}
        title={isExpanded ? `Restore ${label} size` : `Expand ${label}`}
        style={{
          width: '24px',
          height: '20px',
          borderRadius: '5px',
          border: '1px solid var(--border-strong)',
          background: isExpanded ? 'rgba(56, 189, 248, 0.2)' : 'var(--bg-elevated)',
          color: isExpanded ? '#38bdf8' : 'var(--text-secondary)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
          padding: 0,
          flexShrink: 0,
        }}
      >
        {isExpanded ? <Minimize2 size={11} /> : <Maximize2 size={11} />}
      </button>

      <div
        ref={trackRef}
        onPointerDown={(e) => {
          e.preventDefault();
          draggingRef.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          updateFromClientY(e.clientY);
        }}
        onPointerMove={(e) => {
          if (!draggingRef.current) return;
          updateFromClientY(e.clientY);
        }}
        onPointerUp={() => {
          draggingRef.current = false;
        }}
        onPointerCancel={() => {
          draggingRef.current = false;
        }}
        style={{
          position: 'relative',
          flex: 1,
          minHeight: '44px',
          width: '18px',
          display: 'flex',
          justifyContent: 'center',
          cursor: 'ns-resize',
          touchAction: 'none',
        }}
      >
        {/* Rail */}
        <div
          style={{
            position: 'relative',
            width: '5px',
            height: '100%',
            borderRadius: '999px',
            background: 'rgba(148, 163, 184, 0.18)',
            overflow: 'hidden',
          }}
        >
          {/* Filled portion from bottom */}
          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              height: `${ratio * 100}%`,
              background: accentColor,
              borderRadius: '999px',
            }}
          />
        </div>

        {/* Thumb */}
        <div
          style={{
            position: 'absolute',
            left: '50%',
            bottom: `calc(${ratio * 100}% - 6px)`,
            transform: 'translateX(-50%)',
            width: '13px',
            height: '12px',
            borderRadius: '4px',
            background: '#f8fafc',
            border: `2px solid ${accentColor}`,
            boxShadow: '0 1px 4px rgba(0,0,0,0.45)',
            pointerEvents: 'none',
          }}
        />
      </div>

      <span
        style={{
          fontSize: '8.5px',
          fontWeight: 800,
          color: 'var(--text-muted)',
          letterSpacing: '0.02em',
          textTransform: 'uppercase',
          lineHeight: 1,
        }}
      >
        {label}
      </span>
    </div>
  );
};

interface HorizontalSplitHandleProps {
  label: string;
  onDragDelta: (deltaY: number) => void;
}

export const HorizontalSplitHandle: React.FC<HorizontalSplitHandleProps> = ({
  label,
  onDragDelta,
}) => {
  const lastYRef = useRef<number | null>(null);

  return (
    <div
      title={`Drag up/down to resize ${label}`}
      onPointerDown={(e) => {
        e.preventDefault();
        lastYRef.current = e.clientY;
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (lastYRef.current === null) return;
        const dy = e.clientY - lastYRef.current;
        if (dy !== 0) {
          lastYRef.current = e.clientY;
          onDragDelta(dy);
        }
      }}
      onPointerUp={() => {
        lastYRef.current = null;
      }}
      onPointerCancel={() => {
        lastYRef.current = null;
      }}
      style={{
        height: '9px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: 'ns-resize',
        touchAction: 'none',
        userSelect: 'none',
      }}
    >
      <div
        style={{
          width: '68px',
          height: '4px',
          borderRadius: '999px',
          background: 'rgba(148, 163, 184, 0.28)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <GripHorizontal size={11} color="#94a3b8" />
      </div>
    </div>
  );
};

