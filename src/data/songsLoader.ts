import type { Lesson } from '../types/music';
import { parseMidiFile } from '../utils/songImporter';

const songFileModules = import.meta.glob<string>('../songs/**/*.{mid,midi}', {
  eager: true,
  query: '?url',
  import: 'default',
});

function formatTitleFromPath(filePath: string): { title: string; moduleName: string } {
  const rel = filePath.replace(/^.*\/songs\//, '');
  const parts = rel.split('/');
  const fileName = parts[parts.length - 1] ?? rel;
  const baseName = fileName.replace(/\.(mid|midi)$/i, '');
  const title = baseName.replace(/_/g, ' ').replace(/\s+/g, ' ').trim() || 'Untitled Song';
  const subFolder = parts.length > 1 ? parts.slice(0, -1).join(' / ') : '';
  const moduleName = subFolder ? `My Songs (${subFolder})` : 'My Songs Folder';
  return { title, moduleName };
}

/**
 * Loads all .mid / .midi files placed in src/songs/ and parses them into Lessons.
 */
export async function loadFolderSongs(): Promise<Lesson[]> {
  const entries = Object.entries(songFileModules).sort(([a], [b]) => a.localeCompare(b));
  if (entries.length === 0) return [];

  const loaded: Lesson[] = [];
  for (const [filePath, assetUrl] of entries) {
    try {
      const response = await fetch(assetUrl);
      if (!response.ok) continue;
      const buf = await response.arrayBuffer();
      const { title, moduleName } = formatTitleFromPath(filePath);
      const res = parseMidiFile(buf, {
        title,
        level: 'Imported',
        bpm: 90,
        timeSignature: [4, 4],
        useFlats: false,
      });
      if (res.lesson) {
        const rel = filePath.replace(/^.*\/songs\//, '');
        loaded.push({
          ...res.lesson,
          id: `folder-${filePath.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
          module: moduleName,
          subtitle: `${res.lesson.events.length} steps • From src/songs/`,
          sourceRelPath: rel,
        });
      }
    } catch {
      // Skip malformed or unreadable MIDI files without breaking the library
    }
  }

  return loaded;
}

