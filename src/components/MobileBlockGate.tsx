import React, { useEffect, useState } from 'react';
import { Monitor, Smartphone } from 'lucide-react';

interface MobileBlockGateProps {
  children: React.ReactNode;
}

const MIN_SCREEN_WIDTH = 640;

function detectMobilePhone(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  // Note: Android tablets omit "Mobile", and iPads report "iPad" or "Macintosh"
  if (/Android.*Mobile|iPhone|iPod|BlackBerry|IEMobile|Opera Mini|Windows Phone/i.test(ua)) {
    return true;
  }
  // Catch phones even in landscape or with "Request Desktop Website" enabled, while keeping tablets/iPads (shortest edge >= 600-744px) allowed
  const shortestScreenEdge = Math.min(window.screen.width || 9999, window.screen.height || 9999);
  if (navigator.maxTouchPoints > 0 && shortestScreenEdge < 580) {
    return true;
  }
  return false;
}

export const MobileBlockGate: React.FC<MobileBlockGateProps> = ({ children }) => {
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );
  const [isPhone] = useState<boolean>(() => detectMobilePhone());

  useEffect(() => {
    const handleResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const isTooNarrow = viewportWidth < MIN_SCREEN_WIDTH;

  if (!isPhone && !isTooNarrow) {
    return <>{children}</>;
  }

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px',
        background: '#080c14',
        color: '#f8fafc',
      }}
    >
      <div
        style={{
          maxWidth: '420px',
          width: '100%',
          background: '#0f1623',
          border: '1px solid rgba(148, 163, 184, 0.2)',
          borderRadius: '16px',
          padding: '28px 24px',
          textAlign: 'center',
          boxShadow: '0 20px 50px rgba(0, 0, 0, 0.5)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '14px',
        }}
      >
        <div
          style={{
            width: '56px',
            height: '56px',
            borderRadius: '14px',
            background: 'rgba(244, 63, 94, 0.14)',
            border: '1px solid rgba(244, 63, 94, 0.35)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#fb7185',
          }}
        >
          <Smartphone size={26} />
        </div>

        <h1 style={{ margin: 0, fontSize: '20px', fontWeight: 800 }}>
          Not Available on Mobile Phones
        </h1>

        <p style={{ margin: 0, fontSize: '13.5px', color: '#94a3b8', lineHeight: 1.55 }}>
          {isPhone
            ? 'Phones are blocked because the Grand Staff sheet music, falling-notes piano waterfall, and playable keyboard require a tablet or desktop screen.'
            : `This window (${viewportWidth}px) is too narrow for the Grand Staff, falling-notes waterfall, and piano layout.`}
        </p>

        <div
          style={{
            width: '100%',
            background: 'rgba(56, 189, 248, 0.08)',
            border: '1px solid rgba(56, 189, 248, 0.25)',
            borderRadius: '10px',
            padding: '12px 14px',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            textAlign: 'left',
            fontSize: '12.5px',
            color: '#bae6fd',
          }}
        >
          <Monitor size={18} style={{ flexShrink: 0, color: '#38bdf8' }} />
          <span>
            {isPhone
              ? 'Open DIY Key Studio on a desktop/laptop (Chrome or Edge) or on an iPad / Android tablet.'
              : `Use an iPad, Android tablet, or desktop/laptop screen at least ${MIN_SCREEN_WIDTH}px wide.`}
          </span>
        </div>
      </div>
    </div>
  );
};
