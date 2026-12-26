import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { createClient } from '@supabase/supabase-js';

const ROOT_DIR = resolve(process.cwd());
const SONGS_DIR = join(ROOT_DIR, 'src', 'songs');
const BUCKET_NAME = 'midi-songs';

function loadEnvFile(filePath) {
  if (!existsSync(filePath)) return;
  const content = readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

function collectMidiFiles(dir) {
  if (!existsSync(dir)) return [];
  const results = [];
  for (const entry of readdirSync(dir)) {
    const fullPath = join(dir, entry);
    const st = statSync(fullPath);
    if (st.isDirectory()) {
      results.push(...collectMidiFiles(fullPath));
    } else if (/\.(mid|midi)$/i.test(entry)) {
      results.push(fullPath);
    }
  }
  return results.sort((a, b) => a.localeCompare(b));
}

function formatTitleFromRelPath(relPath) {
  const parts = relPath.split('/');
  const fileName = parts[parts.length - 1] ?? relPath;
  const baseName = fileName.replace(/\.(mid|midi)$/i, '');
  const title = baseName.replace(/_/g, ' ').replace(/\s+/g, ' ').trim() || 'Untitled Song';
  const subFolder = parts.length > 1 ? parts.slice(0, -1).join(' / ') : '';
  const moduleName = subFolder ? `Cloud Library (${subFolder})` : 'Cloud Library';
  return { title, moduleName };
}

function toSafeStoragePath(relPath, sha256) {
  const parts = relPath.split('/');
  const fileName = parts[parts.length - 1] ?? 'song.mid';
  const extMatch = fileName.match(/\.(mid|midi)$/i);
  const ext = extMatch ? extMatch[0].toLowerCase() : '.mid';
  const base = fileName.replace(/\.(mid|midi)$/i, '');
  const slug = base
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/[\s_-]+/g, '-')
    .toLowerCase()
    .slice(0, 64) || 'song';
  const shortHash = sha256.slice(0, 8);
  const dirPrefix = parts.length > 1
    ? parts
        .slice(0, -1)
        .map((seg) => seg.replace(/[^\w-]/g, '-').toLowerCase())
        .join('/') + '/'
    : '';
  return `${dirPrefix}${slug}-${shortHash}${ext}`;
}

async function main() {
  loadEnvFile(join(ROOT_DIR, '.env.local'));
  loadEnvFile(join(ROOT_DIR, '.env'));

  const supabaseUrl = process.env.VITE_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceKey) {
    console.error('Missing VITE_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local or environment.');
    process.exit(1);
  }

  const files = collectMidiFiles(SONGS_DIR);
  if (files.length === 0) {
    console.log('No .mid / .midi files found in src/songs/. Nothing to push.');
    return;
  }

  const supabase = createClient(supabaseUrl, serviceKey, {
    db: { schema: 'learnkeyboard' },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  console.log(`Found ${files.length} MIDI file(s) in src/songs/. Pushing to Supabase...\n`);

  let okCount = 0;
  let errCount = 0;

  for (const fullPath of files) {
    const relPath = relative(SONGS_DIR, fullPath).replace(/\\/g, '/');
    const fileBytes = readFileSync(fullPath);
    const sha256 = createHash('sha256').update(fileBytes).digest('hex');
    const { title, moduleName } = formatTitleFromRelPath(relPath);
    const storagePath = toSafeStoragePath(relPath, sha256);

    const { error: uploadError } = await supabase.storage
      .from(BUCKET_NAME)
      .upload(storagePath, fileBytes, {
        contentType: 'audio/midi',
        upsert: true,
      });

    if (uploadError) {
      console.error(`✖ Upload failed for "${relPath}": ${uploadError.message}`);
      errCount++;
      continue;
    }

    const { error: dbError } = await supabase
      .from('songs')
      .upsert(
        {
          title,
          module: moduleName,
          storage_path: storagePath,
          bpm: 90,
          time_signature: [4, 4],
          use_flats: false,
          sha256,
        },
        { onConflict: 'storage_path' }
      );

    if (dbError) {
      console.error(`✖ DB upsert failed for "${relPath}": ${dbError.message}`);
      errCount++;
      continue;
    }

    console.log(`✔ ${title} -> ${BUCKET_NAME}/${storagePath}`);
    okCount++;
  }

  console.log(`\nDone: ${okCount} synced, ${errCount} failed.`);
  if (errCount > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

