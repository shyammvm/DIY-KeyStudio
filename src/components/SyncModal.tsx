import React from 'react';
import { Cloud, Download, LogOut, RefreshCw, Trash2, Upload, X } from 'lucide-react';
import {
  DEFAULT_SYNC_URL,
  isSyncConfigured,
  type PracticeProgress,
  type SyncConfig,
} from '../services/sheetSync';
import { isSupabaseConfigured } from '../services/supabaseClient';

interface SyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  syncConfig: SyncConfig;
  draftUrl: string;
  draftUserId: string;
  draftPassword: string;
  syncStatus: 'idle' | 'syncing' | 'ok' | 'error';
  syncMessage: string;
  progress: PracticeProgress;
  onChangeDraftUrl: (val: string) => void;
  onChangeDraftUserId: (val: string) => void;
  onChangeDraftPassword: (val: string) => void;
  onSaveSync: () => void;
  onPushNow: () => void;
  onSignOut: () => void;
  onExportJson: () => void;
  onImportJson: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onResetProgress: () => void;
}

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: '9px 12px',
  borderRadius: '8px',
  border: '1px solid var(--border-strong)',
  background: 'var(--bg-app)',
  color: 'var(--text-primary)',
  fontSize: '13px',
  marginBottom: '12px',
  outline: 'none',
};

const labelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: '12px',
  fontWeight: 600,
  color: 'var(--text-secondary)',
  marginBottom: '5px',
};

export const SyncModal: React.FC<SyncModalProps> = ({
  isOpen,
  onClose,
  syncConfig,
  draftUrl,
  draftUserId,
  draftPassword,
  syncStatus,
  syncMessage,
  progress,
  onChangeDraftUrl,
  onChangeDraftUserId,
  onChangeDraftPassword,
  onSaveSync,
  onPushNow,
  onSignOut,
  onExportJson,
  onImportJson,
  onResetProgress,
}) => {
  if (!isOpen) return null;

  const connected = isSyncConfigured(syncConfig);
  const practicedCount = Object.keys(progress.lessons || {}).length;
  const hasUrlConfigured = Boolean(draftUrl.trim() || DEFAULT_SYNC_URL);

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
          maxWidth: '520px',
          maxHeight: '90vh',
          overflowY: 'auto',
          background: 'var(--bg-panel)',
          border: '1px solid var(--border-strong)',
          borderRadius: '16px',
          padding: '22px',
          boxShadow: '0 24px 60px rgba(0,0,0,0.55)',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Cloud size={20} color="#38bdf8" />
            <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 700 }}>
              {isSupabaseConfigured ? 'Cloud Sync & History' : 'Google Sheets Sync & History'}
            </h2>
          </div>
          <button
            onClick={onClose}
            style={{
              background: 'var(--bg-panel-alt)',
              border: '1px solid var(--border-subtle)',
              borderRadius: '8px',
              color: 'var(--text-secondary)',
              width: '32px',
              height: '32px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
            aria-label="Close sync modal"
          >
            <X size={16} />
          </button>
        </div>

        {/* Summary strip */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
          <div style={{ background: 'var(--bg-panel-alt)', padding: '10px', borderRadius: '10px', textAlign: 'center' }}>
            <div style={{ fontSize: '18px', fontWeight: 800, color: '#38bdf8' }}>
              {progress.totalReps || 0}
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>Total Reps</div>
          </div>
          <div style={{ background: 'var(--bg-panel-alt)', padding: '10px', borderRadius: '10px', textAlign: 'center' }}>
            <div style={{ fontSize: '18px', fontWeight: 800, color: '#6ee7b7' }}>
              {practicedCount}
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>Lessons Practiced</div>
          </div>
          <div style={{ background: 'var(--bg-panel-alt)', padding: '10px', borderRadius: '10px', textAlign: 'center' }}>
            <div style={{ fontSize: '18px', fontWeight: 800, color: '#fbbf24' }}>
              {(progress.sessions || []).length}
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>Saved Sessions</div>
          </div>
        </div>

        {/* Credentials */}
        <div>
          <label style={labelStyle}>Username</label>
          <input
            type="text"
            style={inputStyle}
            placeholder="Choose or enter a username"
            value={draftUserId}
            onChange={(e) => onChangeDraftUserId(e.target.value)}
          />

          <label style={labelStyle}>Password</label>
          <input
            type="password"
            style={inputStyle}
            placeholder={connected ? 'Leave blank to keep current password' : 'Choose or enter your password'}
            value={draftPassword}
            onChange={(e) => onChangeDraftPassword(e.target.value)}
          />

          {isSupabaseConfigured ? null : hasUrlConfigured ? (
            <details style={{ marginBottom: '4px' }}>
              <summary
                style={{
                  fontSize: '12px',
                  color: 'var(--text-secondary)',
                  cursor: 'pointer',
                  userSelect: 'none',
                }}
              >
                Advanced (custom Sheet URL)
              </summary>
              <div style={{ paddingTop: '10px' }}>
                <label style={labelStyle}>Apps Script Web App URL</label>
                <input
                  type="url"
                  style={inputStyle}
                  placeholder="https://script.google.com/macros/s/.../exec"
                  value={draftUrl}
                  onChange={(e) => onChangeDraftUrl(e.target.value)}
                />
              </div>
            </details>
          ) : (
            <div>
              <label style={labelStyle}>
                Apps Script Web App URL (see <code>docs/google-apps-script.gs</code>)
              </label>
              <input
                type="url"
                style={inputStyle}
                placeholder="https://script.google.com/macros/s/.../exec"
                value={draftUrl}
                onChange={(e) => onChangeDraftUrl(e.target.value)}
              />
            </div>
          )}
        </div>

        {/* Action buttons */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
          <button
            onClick={onSaveSync}
            disabled={syncStatus === 'syncing'}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 14px',
              borderRadius: '8px',
              border: 'none',
              background: '#0284c7',
              color: '#fff',
              fontSize: '13px',
              fontWeight: 700,
              cursor: syncStatus === 'syncing' ? 'wait' : 'pointer',
              opacity: syncStatus === 'syncing' ? 0.7 : 1,
            }}
          >
            <RefreshCw size={14} />
            <span>{syncStatus === 'syncing' ? 'Syncing...' : 'Sign In & Sync'}</span>
          </button>

          {connected && (
            <>
              <button
                onClick={onPushNow}
                disabled={syncStatus === 'syncing'}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '8px 12px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-strong)',
                  background: 'var(--bg-panel-alt)',
                  color: 'var(--text-primary)',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: syncStatus === 'syncing' ? 'wait' : 'pointer',
                }}
              >
                <Upload size={14} />
                <span>Push Local Now</span>
              </button>
              <button
                onClick={onSignOut}
                disabled={syncStatus === 'syncing'}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '8px 12px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-strong)',
                  background: 'transparent',
                  color: 'var(--text-secondary)',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <LogOut size={14} />
                <span>Sign Out</span>
              </button>
            </>
          )}
        </div>

        {/* Status message */}
        {syncMessage && (
          <div
            style={{
              fontSize: '13px',
              padding: '8px 12px',
              borderRadius: '8px',
              background:
                syncStatus === 'error'
                  ? 'rgba(244, 63, 94, 0.14)'
                  : 'rgba(16, 185, 129, 0.14)',
              color: syncStatus === 'error' ? '#fda4af' : '#6ee7b7',
              border: `1px solid ${
                syncStatus === 'error'
                  ? 'rgba(244, 63, 94, 0.35)'
                  : 'rgba(16, 185, 129, 0.35)'
              }`,
            }}
          >
            {syncMessage}
          </div>
        )}

        {syncConfig.lastSyncedAt && (
          <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
            Last synced: {new Date(syncConfig.lastSyncedAt).toLocaleString()}
          </div>
        )}

        {/* Recent Practice Sessions */}
        <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '12px' }}>
          <div style={{ fontSize: '13px', fontWeight: 700, marginBottom: '8px' }}>
            Recent Practice Sessions
          </div>
          {(progress.sessions || []).length === 0 ? (
            <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)' }}>
              No completed practice sessions yet.
            </div>
          ) : (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
                maxHeight: '160px',
                overflowY: 'auto',
              }}
            >
              {(progress.sessions || []).slice(0, 10).map((s) => (
                <div
                  key={s.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    fontSize: '12.5px',
                    padding: '7px 10px',
                    borderRadius: '8px',
                    background: 'var(--bg-panel-alt)',
                    gap: '10px',
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontWeight: 600,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {s.title}
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
                      {s.mode} · {s.endBpm} BPM · {new Date(s.date).toLocaleDateString()}
                    </div>
                  </div>
                  <span
                    style={{
                      fontWeight: 700,
                      color: s.accuracyPercent >= 85 ? '#6ee7b7' : '#fbbf24',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {s.hitEvents}/{s.totalEvents} ({s.accuracyPercent}%)
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Local Backup & Reset */}
        <div
          style={{
            borderTop: '1px solid var(--border-subtle)',
            paddingTop: '12px',
            display: 'flex',
            gap: '8px',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              onClick={onExportJson}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                padding: '6px 11px',
                borderRadius: '7px',
                border: '1px solid var(--border-strong)',
                background: 'var(--bg-panel-alt)',
                color: 'var(--text-primary)',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <Download size={13} />
              <span>Export JSON</span>
            </button>
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                padding: '6px 11px',
                borderRadius: '7px',
                border: '1px solid var(--border-strong)',
                background: 'var(--bg-panel-alt)',
                color: 'var(--text-primary)',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <Upload size={13} />
              <span>Import JSON</span>
              <input
                type="file"
                accept="application/json"
                onChange={onImportJson}
                style={{ display: 'none' }}
              />
            </label>
          </div>

          <button
            onClick={onResetProgress}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
              padding: '6px 10px',
              borderRadius: '7px',
              border: '1px solid rgba(244, 63, 94, 0.35)',
              background: 'rgba(244, 63, 94, 0.1)',
              color: '#fda4af',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <Trash2 size={13} />
            <span>Reset</span>
          </button>
        </div>
      </div>
    </div>
  );
};
