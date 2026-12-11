import React from 'react';
import { Cable, CheckCircle2, Info, Usb, Volume2, X } from 'lucide-react';
import type { AudioOutputMode, MidiDeviceInfo } from '../types/music';
import type { MidiStatus } from '../services/midiEngine';

interface MidiSetupModalProps {
  isOpen: boolean;
  onClose: () => void;
  status: MidiStatus;
  errorMessage?: string;
  devices: MidiDeviceInfo[];
  selectedDeviceId: string | null;
  outputDevices: MidiDeviceInfo[];
  selectedOutputId: string | null;
  onConnect: () => void;
  onSelectDevice: (id: string) => void;
  onSelectOutputDevice: (id: string) => void;
  midiLog: string[];
  sustainDown: boolean;
  audioOutputMode: AudioOutputMode;
  onToggleAudioOutputMode: () => void;
}

export const MidiSetupModal: React.FC<MidiSetupModalProps> = ({
  isOpen,
  onClose,
  status,
  errorMessage,
  devices,
  selectedDeviceId,
  outputDevices,
  selectedOutputId,
  onConnect,
  onSelectDevice,
  onSelectOutputDevice,
  midiLog,
  sustainDown,
  audioOutputMode,
  onToggleAudioOutputMode,
}) => {
  if (!isOpen) return null;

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
        zIndex: 100,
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
          boxShadow: '0 24px 60px rgba(0,0,0,0.55)',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Usb size={20} color="#38bdf8" />
            <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 700 }}>
              USB-MIDI Setup &amp; Diagnostics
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

        {/* Step-by-step connection guide */}
        <div
          style={{
            background: 'var(--bg-panel-alt)',
            border: '1px solid var(--border-subtle)',
            borderRadius: '12px',
            padding: '14px',
            fontSize: '13px',
            lineHeight: 1.55,
            color: 'var(--text-secondary)',
          }}
        >
          <div style={{ fontWeight: 700, color: 'var(--text-primary)', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Cable size={15} color="#f59e0b" />
            How to connect your MIDI keyboard
          </div>
          <ol style={{ margin: 0, paddingLeft: '18px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <li>
              Plug a <strong>USB data cable</strong> (e.g., Micro-USB B or USB-B) into the{' '}
              <code style={{ color: '#e2e8f0' }}>USB TO HOST</code> port on the back of your keyboard, and connect the other end to your computer.
            </li>
            <li>
              Power on your keyboard. Most modern keyboards are class-compliant on macOS — <strong>no driver installation needed</strong>.
            </li>
            <li>
              Open this page in <strong>Google Chrome, Microsoft Edge, or Opera</strong> (Safari &amp; Firefox do not support Web MIDI).
            </li>
            <li>
              Click <strong>Scan / Connect MIDI</strong> below and select your MIDI Input &amp; Output.
            </li>
          </ol>
        </div>

        {/* Device Status & Input/Output Pickers */}
        <div
          style={{
            background: 'var(--bg-panel-alt)',
            border: '1px solid var(--border-subtle)',
            borderRadius: '12px',
            padding: '14px',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <div>
              <div style={{ fontSize: '13px', fontWeight: 700 }}>MIDI Connection Status</div>
              <div style={{ fontSize: '12px', color: status === 'connected' ? 'var(--accent-emerald)' : 'var(--accent-amber)' }}>
                {status === 'connected'
                  ? devices.length > 0 || outputDevices.length > 0
                    ? `${devices.length} input(s) • ${outputDevices.length} output(s) detected`
                    : 'Web MIDI active — waiting for keyboard plug-in'
                  : errorMessage || `Status: ${status}`}
              </div>
            </div>
            <button
              onClick={onConnect}
              style={{
                padding: '8px 14px',
                borderRadius: '8px',
                border: 'none',
                background: '#0284c7',
                color: '#fff',
                fontWeight: 600,
                fontSize: '13px',
                cursor: 'pointer',
              }}
            >
              {status === 'connected' ? 'Rescan Devices' : 'Connect MIDI'}
            </button>
          </div>

          {devices.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <label style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>
                Active MIDI Input (Receive your playing):
              </label>
              <select
                value={selectedDeviceId ?? ''}
                onChange={(e) => onSelectDevice(e.target.value)}
                style={{
                  padding: '8px 10px',
                  borderRadius: '8px',
                  background: 'var(--bg-app)',
                  border: '1px solid var(--border-strong)',
                  color: 'var(--text-primary)',
                  fontSize: '13px',
                }}
              >
                {devices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} {d.isCasio ? '(Casio Detected)' : ''} — {d.state}
                  </option>
                ))}
              </select>
            </div>
          )}

          {outputDevices.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <label style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>
                Active MIDI Output (Play Listen/Demo notes through your keyboard):
              </label>
              <select
                value={selectedOutputId ?? ''}
                onChange={(e) => onSelectOutputDevice(e.target.value)}
                style={{
                  padding: '8px 10px',
                  borderRadius: '8px',
                  background: 'var(--bg-app)',
                  border: '1px solid var(--border-strong)',
                  color: 'var(--text-primary)',
                  fontSize: '13px',
                }}
              >
                {outputDevices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} {d.isCasio ? '(Casio Detected)' : ''} — {d.state}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Audio Output Mode */}
        <div
          style={{
            background: 'var(--bg-panel-alt)',
            border: '1px solid var(--border-subtle)',
            borderRadius: '12px',
            padding: '14px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
          }}
        >
          <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
            <div style={{ fontWeight: 700, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '3px' }}>
              <Volume2 size={15} color="#34d399" />
              Where should Listen &amp; Demo notes play?
            </div>
            <strong>MIDI Keyboard</strong> sends Listen &amp; on-screen key notes out via MIDI to your keyboard&apos;s built-in speakers (and mutes browser synth so you don&apos;t hear double notes when playing).
          </div>
          <button
            onClick={onToggleAudioOutputMode}
            style={{
              padding: '8px 12px',
              borderRadius: '8px',
              border: '1px solid var(--border-strong)',
              background: audioOutputMode === 'midi' ? 'rgba(16, 185, 129, 0.16)' : 'var(--bg-elevated)',
              color: audioOutputMode === 'midi' ? 'var(--accent-emerald)' : 'var(--text-secondary)',
              fontWeight: 700,
              fontSize: '12px',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            {audioOutputMode === 'midi' ? 'Output: MIDI Keyboard' : 'Output: Web Synth'}
          </button>
        </div>

        {/* Live MIDI Monitor */}
        <div
          style={{
            background: '#090d14',
            border: '1px solid var(--border-subtle)',
            borderRadius: '10px',
            padding: '12px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
            <span style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Info size={13} />
              Live MIDI Monitor
            </span>
            <span style={{ fontSize: '11px', color: sustainDown ? '#34d399' : '#64748b', display: 'flex', alignItems: 'center', gap: '4px' }}>
              <CheckCircle2 size={12} />
              Sustain Pedal: {sustainDown ? 'Pressed' : 'Up'}
            </span>
          </div>
          <div style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: '11.5px', color: '#94a3b8', minHeight: '64px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
            {midiLog.length === 0 ? (
              <span style={{ color: '#475569' }}>
                Play any key on your MIDI keyboard (or click keys on screen / use QWERTY keys A-L) to see events...
              </span>
            ) : (
              midiLog.map((line, i) => <div key={i}>{line}</div>)
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
