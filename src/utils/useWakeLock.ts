import { useEffect } from 'react';

// Minimal valid 1x1 silent MP4 loop used only as a fallback on older iPadOS/Safari
// browsers where Screen Wake Lock API is unavailable or blocked.
const SILENT_VIDEO_DATA_URI =
  'data:video/mp4;base64,AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAAIZnJlZQAAAu1tZGF0AAACrgYF//+q3EXpvebZSLeWLNgg2SPu73gyNjQgLSBjb3JlIDE0OCByMjc5NSA2YThhOWI2IC0gSC4yNjQvTVBFRy00IEFWQyBjb2RlYyAtIENvcHlsZWZ0IDIwMDMtMjAxNyAtIGh0dHA6Ly93d3cudmlkZW9sYW4ub3JnL3gyNjQuaHRtbCAtIG9wdGlvbnM6IGNhYmFjPTEgcmVmPTMgZGVibG9jaz0xOjA6MCBhbmFseXNlPTB4MzoweDExMyBtZT1oZXggc3VibWU9NyBwc3k9MSBwc3lfcmQ9MS4wMDowLjAwIG1peGVkX3JlZj0xIG1lX3JhbmdlPTE2IGNocm9tYV9tZT0xIHRyZWxsaXM9MSA4eDhkY3Q9MSBjcW09MCBkZWFkem9uZT0yMSwxMSBGYXN0X3Bza2lwPTEgY2hyb21hX3FwX29mZnNldD0tMiB0aHJlYWRzPTEgbG9va2FoZWFkX3RocmVhZHM9MSBzbGljZWRfdGhyZWFkcz0wIG5yPTAgZGVjaW1hdGU9MSBpbnRlcmxhY2VkPTAgYmx1cmF5X2NvbXBhdD0wIGNvbnN0cmFpbmVkX2ludHJhPTAgYmZyYW1lcz0zIGJfcHlyYW1pZD0yIGJfYWRhcHQ9MSBiX2JpYXM9MCBkaXJlY3Q9MSB3ZWlnaHRiPTEgb3Blbl9nb3A9MCB3ZWlnaHRwPTIga2V5aW50PTI1MCBrZXlpbnRfbWluPTI1IHNjZW5lY3V0PTQwIGludHJhX3JlZnJlc2g9MCByY19sb29rYWhlYWQ9NDAgcmM9Y3JmIG1idHJlZT0xIGNyZj0yMy4wIHFjb21wPTAuNjAgcXBtaW49MTAgcXBtYXg9NjkgcXBzdGVwPTQgaXBfcmF0aW89MS40MCBhcT0xOjEuMDAAgAAABsWWI2QAA//8AAADfAAAD6QAAAwAAAwAAAQAAAwAAAwAAAQAAAwAAAwAA';

/**
 * Keeps the screen awake across laptops and iPads while the webapp is visible.
 * Uses the standard Screen Wake Lock API and falls back to a muted inline video
 * loop on browsers/devices where Wake Lock is unsupported or denied.
 */
export function useWakeLock(enabled = true): void {
  useEffect(() => {
    if (!enabled || typeof window === 'undefined' || typeof document === 'undefined') {
      return;
    }

    let disposed = false;
    let wakeLock: WakeLockSentinel | null = null;
    let fallbackVideo: HTMLVideoElement | null = null;
    let requesting = false;

    const stopFallbackVideo = () => {
      if (fallbackVideo) {
        fallbackVideo.pause();
      }
    };

    const startFallbackVideo = async () => {
      if (disposed || document.visibilityState !== 'visible') return;
      if (!fallbackVideo) {
        const video = document.createElement('video');
        video.setAttribute('playsinline', '');
        video.setAttribute('muted', '');
        video.setAttribute('loop', '');
        video.setAttribute('aria-hidden', 'true');
        video.playsInline = true;
        video.muted = true;
        video.loop = true;
        video.src = SILENT_VIDEO_DATA_URI;
        video.style.position = 'fixed';
        video.style.width = '1px';
        video.style.height = '1px';
        video.style.opacity = '0.001';
        video.style.pointerEvents = 'none';
        video.style.bottom = '0';
        video.style.right = '0';
        document.body.appendChild(video);
        fallbackVideo = video;
      }

      try {
        await fallbackVideo.play();
      } catch {
        // Browser requires a user gesture before media playback; interaction listeners will retry.
      }
    };

    const acquireWakeLock = async () => {
      if (disposed || requesting || document.visibilityState !== 'visible') return;
      if (wakeLock && !wakeLock.released) return;

      const wakeLockApi = navigator.wakeLock;
      if (!wakeLockApi || typeof wakeLockApi.request !== 'function') {
        await startFallbackVideo();
        return;
      }

      requesting = true;
      try {
        const sentinel = await wakeLockApi.request('screen');
        if (disposed) {
          await sentinel.release().catch(() => {});
          return;
        }
        wakeLock = sentinel;
        stopFallbackVideo();
        sentinel.addEventListener('release', () => {
          if (wakeLock === sentinel) {
            wakeLock = null;
          }
        });
      } catch {
        // Wake lock can be rejected before user gesture or on unsupported iPadOS modes.
        await startFallbackVideo();
      } finally {
        requesting = false;
      }
    };

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void acquireWakeLock();
      } else {
        stopFallbackVideo();
      }
    };

    const handleUserInteraction = () => {
      if (document.visibilityState !== 'visible') return;
      if (!wakeLock || wakeLock.released) {
        void acquireWakeLock();
      } else if (fallbackVideo && fallbackVideo.paused) {
        void startFallbackVideo();
      }
    };

    void acquireWakeLock();

    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);
    window.addEventListener('pageshow', handleVisibilityOrFocus);
    window.addEventListener('pointerdown', handleUserInteraction, { passive: true });
    window.addEventListener('keydown', handleUserInteraction, { passive: true });
    window.addEventListener('touchstart', handleUserInteraction, { passive: true });

    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.removeEventListener('pageshow', handleVisibilityOrFocus);
      window.removeEventListener('pointerdown', handleUserInteraction);
      window.removeEventListener('keydown', handleUserInteraction);
      window.removeEventListener('touchstart', handleUserInteraction);

      if (wakeLock && !wakeLock.released) {
        void wakeLock.release().catch(() => {});
      }
      if (fallbackVideo) {
        fallbackVideo.pause();
        fallbackVideo.removeAttribute('src');
        fallbackVideo.load();
        fallbackVideo.remove();
        fallbackVideo = null;
      }
    };
  }, [enabled]);
}

