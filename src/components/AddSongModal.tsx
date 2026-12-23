import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, ExternalLink, FileMusic, Loader2, Play, Plus, RefreshCw, Square, Upload, X, Youtube } from 'lucide-react';
import type { Lesson } from '../types/music';
import { audioEngine } from '../services/audioEngine';
import { isSupabaseConfigured } from '../services/supabaseClient';
import { uploadSongToSupabase } from '../services/supabaseSongs';
import {
  arrayBufferToBase64,
  encodeLessonToMidiBase64,
  formatLessonAsTsSnippet,
  parseMidiFile,
  parseSimpleSongText,
} from '../utils/songImporter';

interface AddSongModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAddLesson: (lesson: Lesson) => void;
  syncCredentials?: { userId: string; passHash: string };
}

const README_YT_GUIDE_URL =
  'https://github.com/shyammvm/DIY-KeyStudio#youtube-piano-to-midi-local-only';

interface YtHealthStatus {
  ok: boolean;
  ytdlp: boolean;
  ffmpeg: boolean;
  basicPitch: boolean;
}

function decodeBase64ToArrayBuffer(b64: string): ArrayBuffer {
  const binary = window.atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

const DEFAULT_NOTE_TEMPLATE =
  'C4 D4 E4 C4 | C4 D4 E4 C4 | E4 F4 G4:2 | E4 F4 G4:2';

const MIDI_SOURCE_LINKS: Array<{ name: string; url: string; note: string }> = [
  { name: 'Mutopia Project', url: 'https://www.mutopiaproject.org', note: 'Free public-domain classical' },
  { name: 'Kunst der Fuge', url: 'https://www.kunstderfuge.com', note: 'Huge classical MIDI archive' },
  { name: 'MidiWorld', url: 'https://www.midiworld.com', note: 'Classic piano arrangements' },
  { name: 'BitMidi', url: 'https://bitmidi.com', note: 'Pop, movie, anime & games' },
  { name: 'FreeMidi.org', url: 'https://freemidi.org', note: 'Pop & rock by artist' },
  { name: 'MuseScore', url: 'https://musescore.com', note: 'Filter "Solo Piano" & export .mid' },
  { name: 'Pianotify', url: 'https://pianotify.com', note: 'Piano learning MIDIs' },
  { name: 'Midiano', url: 'https://midiano.com', note: 'Community piano MIDIs' },
];

export const AddSongModal: React.FC<AddSongModalProps> = ({
  isOpen,
  onClose,
  onAddLesson,
  syncCredentials,
}) => {
  const [tab, setTab] = useState<'midi' | 'youtube' | 'text'>('midi');
  const [title, setTitle] = useState('My Practice Song');
  const [titleEdited, setTitleEdited] = useState(false);
  const [bpm, setBpm] = useState(80);
  const [timeSig, setTimeSig] = useState<'4/4' | '3/4' | '2/4' | '6/8'>('4/4');
  const [useFlats, setUseFlats] = useState(false);

  const [noteText, setNoteText] = useState(DEFAULT_NOTE_TEMPLATE);
  const [midiFileName, setMidiFileName] = useState<string | null>(null);
  const [midiParsed, setMidiParsed] = useState<Lesson | null>(null);
  const [midiError, setMidiError] = useState<string | null>(null);

  const [ytUrl, setYtUrl] = useState('');
  const [ytLoading, setYtLoading] = useState(false);
  const [ytParsed, setYtParsed] = useState<Lesson | null>(null);
  const [ytError, setYtError] = useState<string | null>(null);
  const [ytHealth, setYtHealth] = useState<YtHealthStatus | null>(null);
  const [ytHealthChecked, setYtHealthChecked] = useState(false);
  const [ytStarting, setYtStarting] = useState(false);
  const [ytLogs, setYtLogs] = useState<string[]>([]);
  const ytLogsEndRef = useRef<HTMLPreElement | null>(null);

  const [rawMidiBase64, setRawMidiBase64] = useState<string | null>(null);
  const [isPreviewPlaying, setIsPreviewPlaying] = useState(false);
  const [savingToFolder, setSavingToFolder] = useState(false);
  const previewTimersRef = useRef<number[]>([]);

  const [copied, setCopied] = useState(false);

  const canUseLocalYtMidi = import.meta.env.DEV;

  const stopPreview = useCallback(() => {
    for (const timerId of previewTimersRef.current) {
      window.clearTimeout(timerId);
    }
    previewTimersRef.current = [];
    audioEngine.stopAllNotes();
    setIsPreviewPlaying(false);
  }, []);

  const resetForm = useCallback(() => {
    stopPreview();
    setTitle('My Practice Song');
    setTitleEdited(false);
    setBpm(80);
    setTimeSig('4/4');
    setUseFlats(false);
    setNoteText(DEFAULT_NOTE_TEMPLATE);
    setMidiFileName(null);
    setMidiParsed(null);
    setMidiError(null);
    setYtUrl('');
    setYtLoading(false);
    setYtParsed(null);
    setYtError(null);
    setYtLogs([]);
    setRawMidiBase64(null);
    setSavingToFolder(false);
    setCopied(false);
  }, [stopPreview]);

  const checkYtHealth = useCallback(async () => {
    if (!canUseLocalYtMidi) return;
    setYtHealthChecked(false);
    try {
      const res = await fetch('/api/yt-midi/health');
      if (!res.ok) throw new Error('Server offline');
      const data = (await res.json()) as YtHealthStatus;
      setYtHealth(data);
    } catch {
      setYtHealth(null);
    } finally {
      setYtHealthChecked(true);
    }
  }, [canUseLocalYtMidi]);

  const handleStartLocalServer = async () => {
    if (!canUseLocalYtMidi || ytStarting) return;
    setYtStarting(true);
    try {
      await fetch('/api/yt-midi/start', { method: 'POST' });
      await new Promise((resolve) => window.setTimeout(resolve, 700));
      await checkYtHealth();
    } catch {
      await checkYtHealth();
    } finally {
      setYtStarting(false);
    }
  };

  const handleRestartLocalServer = useCallback(async () => {
    if (!canUseLocalYtMidi || ytLoading) return;
    setYtStarting(true);
    setYtHealthChecked(false);
    try {
      await fetch('/api/yt-midi/restart', { method: 'POST' });
      await new Promise((resolve) => window.setTimeout(resolve, 800));
      await checkYtHealth();
    } catch {
      await checkYtHealth();
    } finally {
      setYtStarting(false);
    }
  }, [canUseLocalYtMidi, ytLoading, checkYtHealth]);

  useEffect(() => {
    if (isOpen) {
      resetForm();
    } else {
      stopPreview();
    }
  }, [isOpen, resetForm, stopPreview]);

  useEffect(() => {
    return () => stopPreview();
  }, [stopPreview]);

  useEffect(() => {
    if (isOpen && tab === 'youtube' && canUseLocalYtMidi) {
      void handleRestartLocalServer();
    }
  }, [isOpen, tab, canUseLocalYtMidi, handleRestartLocalServer]);

  useEffect(() => {
    if (!ytLoading || !canUseLocalYtMidi) return;
    let active = true;
    const pollLogs = async () => {
      try {
        const res = await fetch('/api/yt-midi/logs');
        if (!res.ok || !active) return;
        const data = (await res.json()) as { logs?: string[] };
        if (active && Array.isArray(data.logs)) {
          setYtLogs(data.logs);
        }
      } catch {
        // ignore transient polling errors
      }
    };
    void pollLogs();
    const timerId = window.setInterval(() => {
      void pollLogs();
    }, 600);
    return () => {
      active = false;
      window.clearInterval(timerId);
    };
  }, [ytLoading, canUseLocalYtMidi]);

  useEffect(() => {
    if (ytLogsEndRef.current) {
      ytLogsEndRef.current.scrollTop = ytLogsEndRef.current.scrollHeight;
    }
  }, [ytLogs]);

  const parsedTimeSig: [number, number] =
    timeSig === '3/4'
      ? [3, 4]
      : timeSig === '2/4'
        ? [2, 4]
        : timeSig === '6/8'
          ? [6, 8]
          : [4, 4];

  const textResult = useMemo(
    () =>
      parseSimpleSongText(noteText, {
        title,
        level: 'Imported',
        bpm,
        timeSignature: parsedTimeSig,
        useFlats,
      }),
    [noteText, title, bpm, parsedTimeSig, useFlats]
  );

  if (!isOpen) return null;

  const activeLesson =
    tab === 'text' ? textResult.lesson : tab === 'youtube' ? ytParsed : midiParsed;
  const activeError =
    tab === 'text' ? textResult.error : tab === 'youtube' ? ytError : midiError;

  const applyParsedMidiLesson = (lesson: Lesson) => {
    setBpm(lesson.defaultBpm);
    const [num, den] = lesson.timeSignature;
    if (num === 3 && den === 4) setTimeSig('3/4');
    else if (num === 2 && den === 4) setTimeSig('2/4');
    else if (num === 6 && den === 8) setTimeSig('6/8');
    else setTimeSig('4/4');
  };

  const handleYoutubeTranscribe = async () => {
    const trimmed = ytUrl.trim();
    if (!trimmed) {
      setYtError('Paste a YouTube piano video URL first.');
      return;
    }
    setYtLoading(true);
    setYtError(null);
    setYtParsed(null);
    setYtLogs(['Starting transcription...']);

    try {
      const response = await fetch('/api/yt-midi/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed }),
      });
      const data = (await response.json()) as {
        title?: string;
        midiBase64?: string;
        error?: string;
      };
      if (!response.ok || !data.midiBase64) {
        setYtError(data.error ?? 'Failed to transcribe YouTube video.');
        return;
      }

      const detectedTitle = data.title?.trim() || 'YouTube Piano Song';
      const shouldAutoFillTitle = !titleEdited || !title.trim();
      const effectiveTitle = shouldAutoFillTitle ? detectedTitle : title;
      if (shouldAutoFillTitle) {
        setTitle(detectedTitle);
      }

      const buf = decodeBase64ToArrayBuffer(data.midiBase64);
      const res = parseMidiFile(buf, {
        title: effectiveTitle,
        subtitle: 'Transcribed from YouTube (Local)',
        level: 'Imported',
        bpm,
        timeSignature: parsedTimeSig,
        useFlats,
      });
      if (res.error || !res.lesson) {
        setYtError(res.error ?? 'Could not parse transcribed MIDI.');
      } else {
        setRawMidiBase64(data.midiBase64);
        setYtParsed(res.lesson);
        applyParsedMidiLesson(res.lesson);
      }
    } catch {
      setYtError('Could not reach local YouTube-to-MIDI server. Start it with: npm run yt-server');
    } finally {
      try {
        const logRes = await fetch('/api/yt-midi/logs');
        if (logRes.ok) {
          const logData = (await logRes.json()) as { logs?: string[] };
          if (Array.isArray(logData.logs) && logData.logs.length > 0) {
            setYtLogs(logData.logs);
          }
        }
      } catch {
        // ignore
      }
      setYtLoading(false);
    }
  };

  const handleMidiUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setMidiFileName(file.name);
    setMidiError(null);
    setMidiParsed(null);

    try {
      const buf = await file.arrayBuffer();
      const baseTitle = file.name.replace(/\.(mid|midi)$/i, '');
      const shouldAutoFillTitle = !titleEdited || !title.trim();
      const effectiveTitle = shouldAutoFillTitle ? baseTitle : title;
      if (shouldAutoFillTitle) {
        setTitle(baseTitle);
      }
      const res = parseMidiFile(buf, {
        title: effectiveTitle,
        level: 'Imported',
        bpm,
        timeSignature: parsedTimeSig,
        useFlats,
      });
      if (res.error || !res.lesson) {
        setMidiError(res.error ?? 'Could not parse MIDI file.');
      } else {
        setRawMidiBase64(arrayBufferToBase64(buf));
        setMidiParsed(res.lesson);
        applyParsedMidiLesson(res.lesson);
      }
    } catch {
      setMidiError('Failed to read the selected MIDI file.');
    }
  };

  const togglePreview = () => {
    if (isPreviewPlaying) {
      stopPreview();
      return;
    }
    if (!activeLesson || activeLesson.events.length === 0) return;

    stopPreview();
    setIsPreviewPlaying(true);
    const msPerBeat = 60000 / Math.max(30, bpm || activeLesson.defaultBpm || 80);
    const baseBeat = activeLesson.events[0].startBeat;
    let maxEndMs = 0;

    for (const ev of activeLesson.events) {
      const startMs = Math.max(0, (ev.startBeat - baseBeat) * msPerBeat);
      const durMs = Math.max(80, ev.durationBeats * msPerBeat * 0.92);
      const endMs = startMs + durMs;
      if (endMs > maxEndMs) maxEndMs = endMs;

      const onTimer = window.setTimeout(() => {
        for (const midi of ev.notes) {
          audioEngine.playNote(midi, 86, true);
        }
      }, startMs);

      const offTimer = window.setTimeout(() => {
        for (const midi of ev.notes) {
          audioEngine.stopNote(midi);
        }
      }, endMs);

      previewTimersRef.current.push(onTimer, offTimer);
    }

    const doneTimer = window.setTimeout(() => {
      stopPreview();
    }, maxEndMs + 150);
    previewTimersRef.current.push(doneTimer);
  };

  const handleAdd = async () => {
    if (!activeLesson || savingToFolder) return;
    stopPreview();

    const finalLesson: Lesson = {
      ...activeLesson,
      title: title.trim() || activeLesson.title,
      level: 'Imported',
      defaultBpm: bpm,
      timeSignature: parsedTimeSig,
      useFlats,
    };

    if (isSupabaseConfigured && syncCredentials?.userId && syncCredentials?.passHash) {
      setSavingToFolder(true);
      try {
        const midiBase64 =
          tab === 'text' || !rawMidiBase64
            ? encodeLessonToMidiBase64(finalLesson)
            : rawMidiBase64;
        const uploaded = await uploadSongToSupabase(
          {
            title: finalLesson.title,
            module: 'Cloud Library',
            bpm: finalLesson.defaultBpm,
            timeSignature: finalLesson.timeSignature,
            useFlats: Boolean(finalLesson.useFlats),
            midiBase64,
          },
          syncCredentials
        );
        if ('cloudId' in uploaded) {
          finalLesson.id = `cloud-${uploaded.cloudId}`;
          finalLesson.cloudId = uploaded.cloudId;
          finalLesson.storagePath = uploaded.storagePath;
          finalLesson.ownerId = uploaded.ownerId;
          finalLesson.module = 'Cloud Library';
          finalLesson.subtitle = `${finalLesson.events.length} steps • Supabase`;
        } else {
          console.warn('Supabase upload skipped:', uploaded.error);
        }
      } catch {
        // Still add to current session if cloud upload fails
      } finally {
        setSavingToFolder(false);
      }
    }

    onAddLesson(finalLesson);
    onClose();
  };

  const handleCopyJson = async () => {
    if (!activeLesson) return;
    try {
      await navigator.clipboard.writeText(formatLessonAsTsSnippet(activeLesson));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard restrictions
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
        zIndex: 110,
        padding: '16px',
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '640px',
          maxHeight: '90vh',
          overflowY: 'auto',
          background: 'var(--bg-panel)',
          border: '1px solid var(--border-strong)',
          borderRadius: '16px',
          padding: '22px',
          boxShadow: '0 24px 60px rgba(0,0,0,0.6)',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <FileMusic size={20} color="#38bdf8" />
            <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 700 }}>
              Add or Import a Song
            </h2>
          </div>
          <button
            onClick={onClose}
            style={{
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border-subtle)',
              color: 'var(--text-secondary)',
              borderRadius: '8px',
              width: '32px',
              height: '32px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Tabs */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '6px', background: 'var(--bg-app)', padding: '4px', borderRadius: '10px', border: '1px solid var(--border-subtle)' }}>
          <button
            onClick={() => setTab('midi')}
            style={{
              padding: '8px',
              borderRadius: '7px',
              border: 'none',
              background: tab === 'midi' ? 'var(--bg-elevated)' : 'transparent',
              color: tab === 'midi' ? '#38bdf8' : 'var(--text-secondary)',
              fontWeight: 700,
              fontSize: '12.5px',
              cursor: 'pointer',
            }}
          >
            Import .MID File
          </button>
          <button
            onClick={() => setTab('youtube')}
            style={{
              padding: '8px',
              borderRadius: '7px',
              border: 'none',
              background: tab === 'youtube' ? 'var(--bg-elevated)' : 'transparent',
              color: tab === 'youtube' ? '#38bdf8' : 'var(--text-secondary)',
              fontWeight: 700,
              fontSize: '12.5px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '5px',
            }}
          >
            <Youtube size={14} />
            <span>YouTube → MIDI</span>
          </button>
          <button
            onClick={() => setTab('text')}
            style={{
              padding: '8px',
              borderRadius: '7px',
              border: 'none',
              background: tab === 'text' ? 'var(--bg-elevated)' : 'transparent',
              color: tab === 'text' ? '#38bdf8' : 'var(--text-secondary)',
              fontWeight: 700,
              fontSize: '12.5px',
              cursor: 'pointer',
            }}
          >
            Type Note Names
          </button>
        </div>

        {/* Metadata fields */}
        <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: '8px' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <label style={{ fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 600 }}>Song Title</label>
            <input
              value={title}
              onChange={(e) => {
                const next = e.target.value;
                setTitle(next);
                setTitleEdited(next.trim() !== '');
              }}
              style={{
                padding: '7px 10px',
                borderRadius: '8px',
                background: 'var(--bg-app)',
                border: '1px solid var(--border-strong)',
                color: 'var(--text-primary)',
                fontSize: '13px',
              }}
            />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <label style={{ fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 600 }}>BPM</label>
            <input
              type="number"
              min={40}
              max={180}
              value={bpm}
              onChange={(e) => setBpm(Math.max(40, Math.min(180, Number(e.target.value) || 80)))}
              style={{
                padding: '7px 8px',
                borderRadius: '8px',
                background: 'var(--bg-app)',
                border: '1px solid var(--border-strong)',
                color: 'var(--text-primary)',
                fontSize: '13px',
              }}
            />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <label style={{ fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 600 }}>Meter</label>
            <select
              value={timeSig}
              onChange={(e) => setTimeSig(e.target.value as '4/4' | '3/4' | '2/4' | '6/8')}
              style={{
                padding: '7px 8px',
                borderRadius: '8px',
                background: 'var(--bg-app)',
                border: '1px solid var(--border-strong)',
                color: 'var(--text-primary)',
                fontSize: '13px',
              }}
            >
              <option value="4/4">4/4</option>
              <option value="3/4">3/4</option>
              <option value="2/4">2/4</option>
              <option value="6/8">6/8</option>
            </select>
          </div>
        </div>

        {/* Tab 1: Text Editor */}
        {tab === 'text' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ fontSize: '12px', color: 'var(--text-secondary)', background: 'var(--bg-panel-alt)', padding: '10px 12px', borderRadius: '10px', lineHeight: 1.45 }}>
              <strong>Syntax:</strong> Separate notes with spaces (and optional <code>|</code> barlines).
              Add <code>:duration</code> for beat length (<code>0.5</code>=eighth, <code>1</code>=quarter, <code>2</code>=half, <code>4</code>=whole),
              <code>+</code> for chords (<code>C4+E4+G4:2</code>), and <code>R:1</code> for rests.
            </div>
            <textarea
              rows={5}
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              placeholder="e.g. C4 D4 E4 C4 | C4+E4+G4:2 R:2"
              style={{
                width: '100%',
                padding: '10px 12px',
                borderRadius: '10px',
                background: '#090d14',
                border: '1px solid var(--border-strong)',
                color: '#f8fafc',
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                fontSize: '13px',
                resize: 'vertical',
              }}
            />
          </div>
        ) : tab === 'youtube' ? (
          /* Tab 2: YouTube Piano Video -> MIDI (Local Only) */
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {!canUseLocalYtMidi ? (
              <div
                style={{
                  background: 'var(--bg-panel-alt)',
                  border: '1px solid var(--border-strong)',
                  borderRadius: '12px',
                  padding: '16px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '14px', fontWeight: 700, color: 'var(--text-primary)' }}>
                  <Youtube size={18} color="#f87171" />
                  <span>YouTube Piano → MIDI is Local-Only</span>
                </div>
                <p style={{ margin: 0, fontSize: '12.5px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                  Transcribing audio from YouTube piano videos uses <code>yt-dlp</code> and ByteDance&apos;s{' '}
                  <code>piano-transcription-inference</code> AI model, so it runs locally on your own machine rather than on the hosted static site.
                </p>
                <a
                  href={README_YT_GUIDE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    alignSelf: 'flex-start',
                    padding: '9px 14px',
                    borderRadius: '8px',
                    background: 'linear-gradient(135deg, #0ea5e9, #38bdf8)',
                    color: '#041220',
                    fontWeight: 700,
                    fontSize: '12.5px',
                    textDecoration: 'none',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <span>Clone &amp; Run Locally (README Guide)</span>
                  <ExternalLink size={13} />
                </a>
              </div>
            ) : !ytHealthChecked ? (
              <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)', padding: '14px', background: 'var(--bg-panel-alt)', borderRadius: '10px' }}>
                Checking local YouTube-to-MIDI server...
              </div>
            ) : !ytHealth || !ytHealth.ytdlp || !ytHealth.basicPitch || !ytHealth.ffmpeg ? (
              <div
                style={{
                  background: 'var(--bg-panel-alt)',
                  border: '1px solid rgba(251, 191, 36, 0.35)',
                  borderRadius: '12px',
                  padding: '14px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                  <span style={{ fontSize: '13px', fontWeight: 700, color: '#fcd34d' }}>
                    {!ytHealth ? 'Local YouTube-to-MIDI server is not running' : 'Missing local transcription dependencies'}
                  </span>
                  <div style={{ display: 'flex', gap: '6px' }}>
                    {!ytHealth && (
                      <button
                        onClick={() => void handleStartLocalServer()}
                        disabled={ytStarting}
                        style={{
                          padding: '5px 10px',
                          borderRadius: '7px',
                          border: 'none',
                          background: 'linear-gradient(135deg, #0ea5e9, #38bdf8)',
                          color: '#041220',
                          fontSize: '11.5px',
                          fontWeight: 700,
                          cursor: ytStarting ? 'wait' : 'pointer',
                        }}
                      >
                        {ytStarting ? 'Starting...' : 'Start Server'}
                      </button>
                    )}
                    <button
                      onClick={() => void checkYtHealth()}
                      style={{
                        padding: '5px 10px',
                        borderRadius: '7px',
                        border: '1px solid var(--border-strong)',
                        background: 'var(--bg-elevated)',
                        color: 'var(--text-primary)',
                        fontSize: '11.5px',
                        fontWeight: 600,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                      }}
                    >
                      <RefreshCw size={12} />
                      <span>Retry</span>
                    </button>
                  </div>
                </div>
                {!ytHealth ? (
                  <div style={{ fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                    Start the local helper server in a second terminal:
                    <pre style={{ margin: '6px 0 0', padding: '8px 10px', borderRadius: '8px', background: '#090d14', color: '#e2e8f0', fontSize: '12px', overflowX: 'auto' }}>
                      npm run yt-server
                    </pre>
                  </div>
                ) : (
                  <div style={{ fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                    Missing:{' '}
                    {[
                      !ytHealth.ytdlp && 'yt-dlp',
                      !ytHealth.basicPitch && 'basic-pitch',
                      !ytHealth.ffmpeg && 'ffmpeg',
                    ]
                      .filter(Boolean)
                      .join(', ')}
                    . See the{' '}
                    <a href={README_YT_GUIDE_URL} target="_blank" rel="noopener noreferrer" style={{ color: '#7dd3fc' }}>
                      README setup guide
                    </a>
                    .
                  </div>
                )}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div
                  style={{
                    fontSize: '12px',
                    color: 'var(--text-secondary)',
                    background: 'var(--bg-panel-alt)',
                    padding: '10px 12px',
                    borderRadius: '10px',
                    lineHeight: 1.45,
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '10px',
                  }}
                >
                  <span>
                    Paste a <strong>solo piano</strong> YouTube video URL. The local server downloads the audio with{' '}
                    <code>yt-dlp</code> and transcribes piano notes using <code>Transkun v2</code>.
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleRestartLocalServer()}
                    disabled={ytLoading || ytStarting}
                    title="Restart local YouTube-to-MIDI server and refresh status"
                    style={{
                      padding: '5px 9px',
                      borderRadius: '7px',
                      border: '1px solid var(--border-strong)',
                      background: 'var(--bg-elevated)',
                      color: 'var(--text-primary)',
                      fontSize: '11.5px',
                      fontWeight: 600,
                      cursor: ytLoading || ytStarting ? 'not-allowed' : 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      flexShrink: 0,
                      opacity: ytLoading || ytStarting ? 0.6 : 1,
                    }}
                  >
                    <RefreshCw size={12} />
                    <span>{ytStarting ? 'Refreshing...' : 'Refresh'}</span>
                  </button>
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <input
                    type="url"
                    value={ytUrl}
                    onChange={(e) => setYtUrl(e.target.value)}
                    placeholder="https://www.youtube.com/watch?v=..."
                    disabled={ytLoading}
                    style={{
                      flex: 1,
                      padding: '8px 11px',
                      borderRadius: '8px',
                      background: 'var(--bg-app)',
                      border: '1px solid var(--border-strong)',
                      color: 'var(--text-primary)',
                      fontSize: '13px',
                    }}
                  />
                  <button
                    onClick={() => void handleYoutubeTranscribe()}
                    disabled={ytLoading || !ytUrl.trim()}
                    style={{
                      padding: '8px 14px',
                      borderRadius: '8px',
                      border: 'none',
                      background:
                        ytLoading || !ytUrl.trim()
                          ? 'var(--bg-elevated)'
                          : 'linear-gradient(135deg, #0ea5e9, #38bdf8)',
                      color: ytLoading || !ytUrl.trim() ? 'var(--text-muted)' : '#041220',
                      fontWeight: 700,
                      fontSize: '12.5px',
                      cursor: ytLoading || !ytUrl.trim() ? 'not-allowed' : 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {ytLoading ? (
                      <>
                        <Loader2 size={14} className="animate-spin" />
                        <span>Transcribing...</span>
                      </>
                    ) : (
                      <span>Get Notes</span>
                    )}
                  </button>
                </div>
                {ytLoading && (
                  <div style={{ fontSize: '12px', color: '#7dd3fc' }}>
                    Downloading audio &amp; transcribing piano notes (typically 20–60s depending on video length)...
                  </div>
                )}
                {ytLogs.length > 0 && (
                  <pre
                    ref={ytLogsEndRef}
                    style={{
                      margin: 0,
                      padding: '8px 10px',
                      borderRadius: '8px',
                      background: '#090d14',
                      border: '1px solid var(--border-subtle)',
                      color: '#cbd5e1',
                      fontSize: '11.5px',
                      lineHeight: 1.45,
                      maxHeight: '130px',
                      overflowY: 'auto',
                      whiteSpace: 'pre-wrap',
                      wordBreak: 'break-word',
                    }}
                  >
                    {ytLogs.join('\n')}
                  </pre>
                )}
              </div>
            )}
          </div>
        ) : (
          /* Tab 3: MIDI File Upload */
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <label
              style={{
                border: '2px dashed rgba(56, 189, 248, 0.4)',
                background: 'rgba(56, 189, 248, 0.06)',
                borderRadius: '12px',
                padding: '24px 16px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '8px',
                cursor: 'pointer',
                textAlign: 'center',
              }}
            >
              <Upload size={26} color="#38bdf8" />
              <div style={{ fontSize: '13.5px', fontWeight: 700, color: 'var(--text-primary)' }}>
                {midiFileName ? `Selected: ${midiFileName}` : 'Choose a Standard MIDI (.mid / .midi) file'}
              </div>
              <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                Imports full-length MIDI files — notes, chords, sustain pedal (CC64), tempo, and meter.
              </div>
              <input
                type="file"
                accept=".mid,.midi,audio/midi"
                onChange={handleMidiUpload}
                style={{ display: 'none' }}
              />
            </label>

            {/* Where to find free piano MIDI files */}
            <div
              style={{
                background: 'var(--bg-panel-alt)',
                border: '1px solid var(--border-subtle)',
                borderRadius: '10px',
                padding: '12px',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-primary)' }}>
                  Where to download free piano .MID files
                </span>
                <span style={{ fontSize: '11px', color: '#fcd34d' }}>
                  Tip: Look for &ldquo;Solo Piano&rdquo; or &ldquo;Easy Piano&rdquo; files
                </span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: '6px' }}>
                {MIDI_SOURCE_LINKS.map((src) => (
                  <a
                    key={src.name}
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{
                      padding: '7px 9px',
                      borderRadius: '8px',
                      background: 'var(--bg-app)',
                      border: '1px solid var(--border-subtle)',
                      color: 'var(--text-primary)',
                      textDecoration: 'none',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '2px',
                    }}
                  >
                    <span style={{ fontSize: '12px', fontWeight: 700, color: '#7dd3fc', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '4px' }}>
                      {src.name}
                      <ExternalLink size={11} />
                    </span>
                    <span style={{ fontSize: '10.5px', color: 'var(--text-muted)' }}>
                      {src.note}
                    </span>
                  </a>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Spelling & Preview Status */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--text-secondary)', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={useFlats}
              onChange={(e) => setUseFlats(e.target.checked)}
            />
            Display accidentals as flats (B♭, E♭) on Sheet Music
          </label>

          {activeError ? (
            <span style={{ fontSize: '12px', color: '#fda4af', fontWeight: 600 }}>{activeError}</span>
          ) : activeLesson ? (
            <span style={{ fontSize: '12px', color: '#6ee7b7', fontWeight: 600 }}>
              Ready: {activeLesson.events.length} steps ({activeLesson.timeSignature[0]}/{activeLesson.timeSignature[1]} @ {activeLesson.defaultBpm} BPM)
            </span>
          ) : null}
        </div>

        {/* Cloud Storage Tip */}
        <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', background: 'var(--bg-app)', padding: '9px 11px', borderRadius: '8px', border: '1px solid var(--border-subtle)' }}>
          <strong>Cloud Library:</strong>{' '}
          {isSupabaseConfigured
            ? 'Songs added while signed in are saved to Supabase Storage and cached locally in your browser.'
            : 'Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.local to save songs to Supabase.'}
        </div>

        {/* Footer Buttons */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <button
              onClick={togglePreview}
              disabled={!activeLesson}
              style={{
                padding: '8px 12px',
                borderRadius: '8px',
                border: isPreviewPlaying ? '1px solid rgba(251, 113, 133, 0.55)' : '1px solid rgba(56, 189, 248, 0.45)',
                background: isPreviewPlaying ? 'rgba(251, 113, 133, 0.14)' : 'rgba(56, 189, 248, 0.12)',
                color: !activeLesson ? 'var(--text-muted)' : isPreviewPlaying ? '#fda4af' : '#7dd3fc',
                fontSize: '12px',
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                cursor: activeLesson ? 'pointer' : 'not-allowed',
              }}
            >
              {isPreviewPlaying ? <Square size={13} /> : <Play size={13} />}
              <span>{isPreviewPlaying ? 'Stop Preview' : 'Preview'}</span>
            </button>

            <button
              onClick={handleCopyJson}
              disabled={!activeLesson}
              style={{
                padding: '8px 12px',
                borderRadius: '8px',
                border: '1px solid var(--border-strong)',
                background: 'var(--bg-elevated)',
                color: activeLesson ? 'var(--text-primary)' : 'var(--text-muted)',
                fontSize: '12px',
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                cursor: activeLesson ? 'pointer' : 'not-allowed',
              }}
            >
              {copied ? <Check size={14} color="#34d399" /> : <Copy size={14} />}
              <span>{copied ? 'Copied!' : 'Copy Lesson JSON'}</span>
            </button>
          </div>

          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              onClick={onClose}
              style={{
                padding: '8px 14px',
                borderRadius: '8px',
                border: '1px solid var(--border-strong)',
                background: 'var(--bg-panel-alt)',
                color: 'var(--text-secondary)',
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Cancel
            </button>
            <button
              onClick={() => void handleAdd()}
              disabled={!activeLesson || savingToFolder}
              style={{
                padding: '8px 16px',
                borderRadius: '8px',
                border: 'none',
                background: activeLesson ? '#10b981' : '#334155',
                color: activeLesson ? '#052e16' : '#94a3b8',
                fontSize: '13px',
                fontWeight: 800,
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                cursor: activeLesson ? 'pointer' : 'not-allowed',
              }}
            >
              <Plus size={15} />
              <span>Add &amp; Practice Now</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

