import { fetchCloudSongs } from '../services/supabaseSongs';
import type { Lesson } from '../types/music';

/**
 * Loads all .mid / .midi songs from Supabase (with IndexedDB caching).
 */
export async function loadFolderSongs(): Promise<Lesson[]> {
  return fetchCloudSongs();
}
