-- Run this once in your Supabase project's SQL Editor

-- 0. Create and expose the dedicated schema
create schema if not exists learnkeyboard;
grant usage on schema learnkeyboard to anon, authenticated, service_role;

-- 1. Create the songs metadata table
create table if not exists learnkeyboard.songs (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  module text not null default 'Cloud Library',
  storage_path text not null unique,
  bpm integer not null default 90,
  time_signature integer[] not null default '{4,4}',
  use_flats boolean not null default false,
  sha256 text,
  owner_id text,
  created_at timestamptz not null default now()
);

alter table learnkeyboard.songs drop constraint if exists songs_owner_id_fkey;
alter table learnkeyboard.songs alter column owner_id type text using owner_id::text;

-- 2. Enable Row Level Security on songs & grant table privileges
grant select on learnkeyboard.songs to anon, authenticated;
grant insert, update, delete on learnkeyboard.songs to authenticated;
grant all on learnkeyboard.songs to service_role;

alter table learnkeyboard.songs enable row level security;

drop policy if exists "Anyone can read songs" on learnkeyboard.songs;
create policy "Anyone can read songs"
  on learnkeyboard.songs for select
  using (true);

drop policy if exists "Authenticated users can insert songs" on learnkeyboard.songs;
drop policy if exists "Authenticated users can insert own songs" on learnkeyboard.songs;
drop policy if exists "Owners can update own songs" on learnkeyboard.songs;
drop policy if exists "Owners can delete own songs" on learnkeyboard.songs;
-- All writes to learnkeyboard.songs go through pass_hash-verified RPCs below

-- 3. Create the Storage bucket for .mid files
insert into storage.buckets (id, name, public)
values ('midi-songs', 'midi-songs', true)
on conflict (id) do nothing;

-- 4. Storage RLS policies for midi-songs bucket
create policy "Anyone can read midi-songs"
  on storage.objects for select
  using (bucket_id = 'midi-songs');

drop policy if exists "Authenticated users can upload midi-songs" on storage.objects;
drop policy if exists "Anyone can upload new midi-songs" on storage.objects;
create policy "Anyone can upload new midi-songs"
  on storage.objects for insert
  to anon, authenticated
  with check (bucket_id = 'midi-songs');

drop policy if exists "Authenticated users can update midi-songs" on storage.objects;
drop policy if exists "Owners can update own midi-songs" on storage.objects;
drop policy if exists "Authenticated users can delete midi-songs" on storage.objects;
drop policy if exists "Owners can delete own midi-songs" on storage.objects;

-- 5. Practice progress sync table (replaces Google Sheets sync)
create table if not exists learnkeyboard.practice_progress (
  user_id text primary key,
  pass_hash text not null,
  progress jsonb not null default '{"lessons": {}, "sessions": [], "totalReps": 0}'::jsonb,
  updated_at timestamptz not null default now()
);

grant all on learnkeyboard.practice_progress to service_role;

alter table learnkeyboard.practice_progress enable row level security;

-- Lock down direct table access; all reads/writes go through pass_hash-verified RPCs
create or replace function learnkeyboard.pull_practice_progress(
  p_user_id text,
  p_pass_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = learnkeyboard
as $$
declare
  v_row learnkeyboard.practice_progress%rowtype;
begin
  select * into v_row
  from learnkeyboard.practice_progress
  where user_id = lower(trim(p_user_id));

  if not found then
    return jsonb_build_object('ok', true, 'isNew', true, 'progress', null);
  end if;

  if v_row.pass_hash <> p_pass_hash then
    return jsonb_build_object('ok', false, 'error', 'Incorrect password for this username.');
  end if;

  return jsonb_build_object(
    'ok', true,
    'isNew', false,
    'progress', v_row.progress,
    'savedAt', v_row.updated_at
  );
end;
$$;

create or replace function learnkeyboard.push_practice_progress(
  p_user_id text,
  p_pass_hash text,
  p_progress jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = learnkeyboard
as $$
declare
  v_uid text := lower(trim(p_user_id));
  v_existing_hash text;
  v_now timestamptz := now();
begin
  select pass_hash into v_existing_hash
  from learnkeyboard.practice_progress
  where user_id = v_uid;

  if found and v_existing_hash <> p_pass_hash then
    return jsonb_build_object('ok', false, 'error', 'Incorrect password for this username.');
  end if;

  insert into learnkeyboard.practice_progress (user_id, pass_hash, progress, updated_at)
  values (v_uid, p_pass_hash, coalesce(p_progress, '{}'::jsonb), v_now)
  on conflict (user_id) do update
    set progress = excluded.progress,
        updated_at = excluded.updated_at;

  return jsonb_build_object('ok', true, 'savedAt', v_now);
end;
$$;

grant execute on function learnkeyboard.pull_practice_progress(text, text) to anon, authenticated;
grant execute on function learnkeyboard.push_practice_progress(text, text, jsonb) to anon, authenticated;

-- 6. Username + password-hash verified song management RPCs
create or replace function learnkeyboard._verify_sync_user(
  p_user_id text,
  p_pass_hash text
)
returns text
language plpgsql
security definer
set search_path = learnkeyboard
as $$
declare
  v_uid text := lower(trim(coalesce(p_user_id, '')));
  v_existing_hash text;
begin
  if v_uid = '' or coalesce(p_pass_hash, '') = '' then
    return null;
  end if;

  select pass_hash into v_existing_hash
  from learnkeyboard.practice_progress
  where user_id = v_uid;

  if not found then
    insert into learnkeyboard.practice_progress (user_id, pass_hash)
    values (v_uid, p_pass_hash);
    return v_uid;
  end if;

  if v_existing_hash <> p_pass_hash then
    return null;
  end if;

  return v_uid;
end;
$$;

create or replace function learnkeyboard.upsert_cloud_song(
  p_user_id text,
  p_pass_hash text,
  p_title text,
  p_module text,
  p_storage_path text,
  p_bpm integer,
  p_time_signature integer[],
  p_use_flats boolean,
  p_sha256 text
)
returns jsonb
language plpgsql
security definer
set search_path = learnkeyboard
as $$
declare
  v_uid text;
  v_existing_owner text;
  v_row learnkeyboard.songs%rowtype;
begin
  v_uid := learnkeyboard._verify_sync_user(p_user_id, p_pass_hash);
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'Invalid username or password.');
  end if;

  select owner_id into v_existing_owner
  from learnkeyboard.songs
  where storage_path = p_storage_path;

  if found and v_existing_owner is not null and v_existing_owner <> v_uid then
    return jsonb_build_object('ok', false, 'error', 'This song belongs to another user.');
  end if;

  insert into learnkeyboard.songs (title, module, storage_path, bpm, time_signature, use_flats, sha256, owner_id)
  values (
    coalesce(nullif(trim(p_title), ''), 'Untitled Song'),
    coalesce(nullif(trim(p_module), ''), 'Cloud Library'),
    p_storage_path,
    coalesce(p_bpm, 90),
    coalesce(p_time_signature, '{4,4}'),
    coalesce(p_use_flats, false),
    p_sha256,
    v_uid
  )
  on conflict (storage_path) do update
    set title = excluded.title,
        module = excluded.module,
        bpm = excluded.bpm,
        time_signature = excluded.time_signature,
        use_flats = excluded.use_flats,
        sha256 = excluded.sha256,
        owner_id = coalesce(learnkeyboard.songs.owner_id, excluded.owner_id)
  returning * into v_row;

  return jsonb_build_object(
    'ok', true,
    'id', v_row.id,
    'storage_path', v_row.storage_path,
    'owner_id', v_row.owner_id
  );
end;
$$;

create or replace function learnkeyboard.rename_cloud_song(
  p_user_id text,
  p_pass_hash text,
  p_song_id uuid,
  p_new_title text
)
returns jsonb
language plpgsql
security definer
set search_path = learnkeyboard
as $$
declare
  v_uid text;
  v_owner text;
  v_title text := trim(coalesce(p_new_title, ''));
begin
  if v_title = '' then
    return jsonb_build_object('ok', false, 'error', 'Song title cannot be empty.');
  end if;

  v_uid := learnkeyboard._verify_sync_user(p_user_id, p_pass_hash);
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'Invalid username or password.');
  end if;

  select owner_id into v_owner
  from learnkeyboard.songs
  where id = p_song_id;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'Song not found.');
  end if;

  if v_owner is distinct from v_uid then
    return jsonb_build_object('ok', false, 'error', 'Only the uploader can rename this song.');
  end if;

  update learnkeyboard.songs
  set title = v_title
  where id = p_song_id;

  return jsonb_build_object('ok', true, 'title', v_title);
end;
$$;

create or replace function learnkeyboard.delete_cloud_song(
  p_user_id text,
  p_pass_hash text,
  p_song_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = learnkeyboard
as $$
declare
  v_uid text;
  v_owner text;
  v_storage_path text;
begin
  v_uid := learnkeyboard._verify_sync_user(p_user_id, p_pass_hash);
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'Invalid username or password.');
  end if;

  select owner_id, storage_path into v_owner, v_storage_path
  from learnkeyboard.songs
  where id = p_song_id;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'Song not found.');
  end if;

  if v_owner is distinct from v_uid then
    return jsonb_build_object('ok', false, 'error', 'Only the uploader can delete this song.');
  end if;

  delete from learnkeyboard.songs where id = p_song_id;

  return jsonb_build_object('ok', true, 'storage_path', v_storage_path);
end;
$$;

grant execute on function learnkeyboard.upsert_cloud_song(text, text, text, text, text, integer, integer[], boolean, text) to anon, authenticated;
grant execute on function learnkeyboard.rename_cloud_song(text, text, uuid, text) to anon, authenticated;
grant execute on function learnkeyboard.delete_cloud_song(text, text, uuid) to anon, authenticated;

