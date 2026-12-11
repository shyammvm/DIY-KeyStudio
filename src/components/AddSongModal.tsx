import React, { useMemo, useState } from 'react';
import { Check, Copy, ExternalLink, FileMusic, Plus, Upload, X } from 'lucide-react';
import type { Lesson, SkillLevel } from '../types/music';
import {
  formatLessonAsTsSnippet,
  parseMidiFile,
  parseSimpleSongText,
} from '../utils/songImporter';

interface AddSongModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAddLesson: (lesson: Lesson) => void;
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
}) => {
  const [tab, setTab] = useState<'midi' | 'text'>('midi');
  const [title, setTitle] = useState('My Practice Song');
  const [level, setLevel] = useState<SkillLevel>('Beginner');
  const [bpm, setBpm] = useState(80);
  const [timeSig, setTimeSig] = useState<'4/4' | '3/4' | '2/4' | '6/8'>('4/4');
  const [useFlats, setUseFlats] = useState(false);

  const [noteText, setNoteText] = useState(DEFAULT_NOTE_TEMPLATE);
  const [midiFileName, setMidiFileName] = useState<string | null>(null);
  const [midiParsed, setMidiParsed] = useState<Lesson | null>(null);
  const [midiError, setMidiError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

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
        level,
        bpm,
        timeSignature: parsedTimeSig,
        useFlats,
      }),
    [noteText, title, level, bpm, parsedTimeSig, useFlats]
  );

  if (!isOpen) return null;

  const activeLesson = tab === 'text' ? textResult.lesson : midiParsed;
  const activeError = tab === 'text' ? textResult.error : midiError;

  const handleMidiUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setMidiFileName(file.name);
    setMidiError(null);
    setMidiParsed(null);

    try {
      const buf = await file.arrayBuffer();
      const baseTitle = file.name.replace(/\.(mid|midi)$/i, '');
      if (title === 'My Practice Song' || !title.trim()) {
        setTitle(baseTitle);
      }
      const res = parseMidiFile(buf, {
        title: title === 'My Practice Song' ? baseTitle : title,
        level,
        bpm,
        timeSignature: parsedTimeSig,
        useFlats,
      });
      if (res.error || !res.lesson) {
        setMidiError(res.error ?? 'Could not parse MIDI file.');
      } else {
        setMidiParsed(res.lesson);
        setBpm(res.lesson.defaultBpm);
        const [num, den] = res.lesson.timeSignature;
        if (num === 3 && den === 4) setTimeSig('3/4');
        else if (num === 2 && den === 4) setTimeSig('2/4');
        else if (num === 6 && den === 8) setTimeSig('6/8');
        else setTimeSig('4/4');
      }
    } catch {
      setMidiError('Failed to read the selected MIDI file.');
    }
  };

  const handleAdd = () => {
    if (!activeLesson) return;
    const finalLesson: Lesson = {
      ...activeLesson,
      title: title.trim() || activeLesson.title,
      level,
      defaultBpm: bpm,
      timeSignature: parsedTimeSig,
      useFlats,
    };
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
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', background: 'var(--bg-app)', padding: '4px', borderRadius: '10px', border: '1px solid var(--border-subtle)' }}>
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
            Type Note Names (Easy)
          </button>
        </div>

        {/* Metadata fields */}
        <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 1fr', gap: '8px' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <label style={{ fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 600 }}>Song Title</label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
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
            <label style={{ fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 600 }}>Level</label>
            <select
              value={level}
              onChange={(e) => setLevel(e.target.value as SkillLevel)}
              style={{
                padding: '7px 8px',
                borderRadius: '8px',
                background: 'var(--bg-app)',
                border: '1px solid var(--border-strong)',
                color: 'var(--text-primary)',
                fontSize: '13px',
              }}
            >
              <option value="Beginner">Beginner</option>
              <option value="Intermediate">Intermediate</option>
              <option value="Expert">Expert</option>
            </select>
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
        ) : (
          /* Tab 2: MIDI File Upload */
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

        {/* Permanent Save Tip */}
        <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', background: 'var(--bg-app)', padding: '9px 11px', borderRadius: '8px', border: '1px solid var(--border-subtle)' }}>
          <strong>Want to keep a song permanently?</strong> Songs added here stay for your current session. You can also add songs permanently in{' '}
          <code>src/data/lessons.ts</code> using <code>songSeq(...)</code> or click <strong>Copy JSON</strong> below.
        </div>

        {/* Footer Buttons */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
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
              onClick={handleAdd}
              disabled={!activeLesson}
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

