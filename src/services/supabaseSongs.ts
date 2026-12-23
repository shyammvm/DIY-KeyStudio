import type { Lesson } from '../types/music';
import { parseMidiFile } from '../utils/songImporter';
import { deleteCachedMidi, getCachedMidi, setCachedMidi } from './midiCache';
import { supabase } from './supabaseClient';

export const MIDI_BUCKET = 'midi-songs';

interface SongRow {
  id: string;
  title: string;
  module: string;
  storage_path: string;
  bpm: number;
  time_signature: number[];
  use_flats: boolean;
  sha256: string | null;
  owner_id: string | null;
  created_at: string;
}

function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.includes(',') ? base64.split(',')[1] : base64;
  const binStr = atob(clean);
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) {
    bytes[i] = binStr.charCodeAt(i);
  }
  return bytes;
}

async function computeSha256Hex(bytes: Uint8Array): Promise<string | null> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return null;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function toSafeStoragePath(title: string, sha256: string | null): string {
  const slug =
    title
      .normalize('NFKD')
      .replace(/[^\w\s-]/g, '')
      .trim()
      .replace(/[\s_-]+/g, '-')
      .toLowerCase()
      .slice(0, 64) || 'song';
  const suffix = sha256 ? sha256.slice(0, 8) : Date.now().toString(36);
  return `${slug}-${suffix}.mid`;
}

async function downloadMidiBuffer(storagePath: string, sha256: string | null): Promise<ArrayBuffer | null> {
  const cached = await getCachedMidi(storagePath, sha256);
  if (cached) return cached;

  if (!supabase) return null;
  const { data, error } = await supabase.storage.from(MIDI_BUCKET).download(storagePath);
  if (error || !data) return null;

  const buffer = await data.arrayBuffer();
  await setCachedMidi(storagePath, sha256, buffer);
  return buffer;
}

export async function fetchCloudSongs(): Promise<Lesson[]> {
  if (!supabase) return [];

  const { data: rows, error } = await supabase
    .from('songs')
    .select('id, title, module, storage_path, bpm, time_signature, use_flats, sha256, owner_id, created_at')
    .order('created_at', { ascending: false });

  if (error || !rows) {
    console.warn('Failed to fetch songs from Supabase:', error?.message);
    return [];
  }

  const parsed = await Promise.all(
    (rows as SongRow[]).map(async (row): Promise<Lesson | null> => {
      try {
        const buf = await downloadMidiBuffer(row.storage_path, row.sha256);
        if (!buf) return null;

        const ts: [number, number] =
          Array.isArray(row.time_signature) && row.time_signature.length >= 2
            ? [Number(row.time_signature[0]) || 4, Number(row.time_signature[1]) || 4]
            : [4, 4];

        const res = parseMidiFile(buf, {
          title: row.title,
          level: 'Imported',
          bpm: row.bpm || 90,
          timeSignature: ts,
          useFlats: Boolean(row.use_flats),
        });

        if (!res.lesson) return null;

        return {
          ...res.lesson,
          id: `cloud-${row.id}`,
          module: row.module || 'Cloud Library',
          subtitle: `${res.lesson.events.length} steps • Supabase`,
          cloudId: row.id,
          storagePath: row.storage_path,
          ownerId: row.owner_id ?? null,
        };
      } catch {
        return null;
      }
    })
  );

  return parsed.filter((item): item is Lesson => item !== null);
}

export interface UploadSongInput {
  title: string;
  module?: string;
  bpm: number;
  timeSignature: [number, number];
  useFlats: boolean;
  midiBase64: string;
}

export interface SyncCredentials {
  userId: string;
  passHash: string;
}

export async function uploadSongToSupabase(
  input: UploadSongInput,
  credentials: SyncCredentials
): Promise<{ cloudId: string; storagePath: string; ownerId: string | null } | { error: string }> {
  if (!supabase) {
    return { error: 'Supabase is not configured. Check VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.' };
  }

  const userId = credentials.userId.trim().toLowerCase();
  if (!userId || !credentials.passHash) {
    return { error: 'Sign in via Sync to upload songs to Supabase.' };
  }

  const bytes = base64ToUint8Array(input.midiBase64);
  const sha256 = await computeSha256Hex(bytes);
  const storagePath = toSafeStoragePath(input.title, sha256);

  const { error: uploadError } = await supabase.storage
    .from(MIDI_BUCKET)
    .upload(storagePath, bytes, {
      contentType: 'audio/midi',
      upsert: false,
    });

  if (uploadError && !/already exists/i.test(uploadError.message)) {
    return { error: uploadError.message };
  }

  const { data, error: rpcError } = await supabase.rpc('upsert_cloud_song', {
    p_user_id: userId,
    p_pass_hash: credentials.passHash,
    p_title: input.title,
    p_module: input.module || 'Cloud Library',
    p_storage_path: storagePath,
    p_bpm: input.bpm,
    p_time_signature: input.timeSignature,
    p_use_flats: input.useFlats,
    p_sha256: sha256,
  });

  if (rpcError) {
    return { error: rpcError.message || 'Failed to save song metadata.' };
  }

  const result = data as {
    ok?: boolean;
    error?: string;
    id?: string;
    storage_path?: string;
    owner_id?: string | null;
  } | null;

  if (!result?.ok || !result.id || !result.storage_path) {
    return { error: result?.error || 'Failed to save song metadata.' };
  }

  const cacheBuf = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(cacheBuf).set(bytes);
  await setCachedMidi(storagePath, sha256, cacheBuf);

  return {
    cloudId: result.id,
    storagePath: result.storage_path,
    ownerId: result.owner_id ?? userId,
  };
}

export async function renameSongInSupabase(
  cloudId: string,
  newTitle: string,
  credentials: SyncCredentials
): Promise<{ error?: string }> {
  if (!supabase) return { error: 'Supabase is not configured.' };
  const trimmed = newTitle.trim();
  if (!trimmed) return { error: 'Song title cannot be empty.' };

  const { data, error: rpcError } = await supabase.rpc('rename_cloud_song', {
    p_user_id: credentials.userId.trim().toLowerCase(),
    p_pass_hash: credentials.passHash,
    p_song_id: cloudId,
    p_new_title: trimmed,
  });

  if (rpcError) {
    return { error: rpcError.message };
  }
  const result = data as { ok?: boolean; error?: string } | null;
  if (!result?.ok) {
    return { error: result?.error || 'Could not rename song.' };
  }
  return {};
}

export async function deleteSongFromSupabase(
  cloudId: string,
  storagePath: string | undefined,
  credentials: SyncCredentials
): Promise<{ error?: string }> {
  if (!supabase) return { error: 'Supabase is not configured.' };

  const { data, error: rpcError } = await supabase.rpc('delete_cloud_song', {
    p_user_id: credentials.userId.trim().toLowerCase(),
    p_pass_hash: credentials.passHash,
    p_song_id: cloudId,
  });

  if (rpcError) {
    return { error: rpcError.message };
  }
  const result = data as { ok?: boolean; error?: string; storage_path?: string } | null;
  if (!result?.ok) {
    return { error: result?.error || 'Could not delete song.' };
  }

  const pathToRemove = storagePath || result.storage_path;
  if (pathToRemove) {
    await deleteCachedMidi(pathToRemove);
  }

  return {};
}

