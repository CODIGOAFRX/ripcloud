// Acceso compartido: un usuario puede leer las canciones de los lanzamientos
// que otro le ha compartido (release_members), sin poder cambiarlas.
import type { Env } from './env';

/** IDs de canciones visibles para `userId` por ser miembro de algún lanzamiento. Fragmento SQL con 1 parámetro. */
export const SHARED_SONG_IDS = `SELECT ri.song_id FROM release_items ri
  JOIN release_members m ON m.release_id = ri.release_id WHERE m.user_id = ?`;

/** ¿Puede `userId` leer esta canción? (es suya o está en un lanzamiento compartido con él) */
export async function canReadSong(env: Env, userId: string, songId: string): Promise<boolean> {
  const row = await env.DB.prepare(
    `SELECT 1 FROM songs s WHERE s.id = ? AND (s.user_id = ? OR s.id IN (${SHARED_SONG_IDS}))`,
  )
    .bind(songId, userId, userId)
    .first();
  return !!row;
}

/** ¿Puede `userId` ver esta portada? (propia, o de un lanzamiento compartido o de una de sus canciones) */
export async function canReadCover(env: Env, userId: string, key: string): Promise<boolean> {
  const row = await env.DB.prepare(
    `SELECT 1 FROM releases r JOIN release_members m ON m.release_id = r.id
      WHERE m.user_id = ? AND (r.cover_key = ? OR EXISTS (
        SELECT 1 FROM release_items ri JOIN songs s ON s.id = ri.song_id
         WHERE ri.release_id = r.id AND s.cover_key = ?))
      LIMIT 1`,
  )
    .bind(userId, key, key)
    .first();
  return !!row;
}

/**
 * Al dejar de ser miembro se quitan de sus playlists las canciones de ese lanzamiento
 * que no son suyas: si no, seguirían apareciendo (y sonando por un enlace público).
 */
export async function dropMemberPlaylistItems(env: Env, releaseId: string, userId: string): Promise<void> {
  await env.DB.prepare(
    `DELETE FROM playlist_items
      WHERE playlist_id IN (SELECT id FROM playlists WHERE user_id = ?)
        AND song_id IN (SELECT ri.song_id FROM release_items ri JOIN songs s ON s.id = ri.song_id
                         WHERE ri.release_id = ? AND s.user_id != ?)
        AND song_id NOT IN (${SHARED_SONG_IDS.replace('m.user_id = ?', 'm.user_id = ? AND m.release_id != ?')})`,
  )
    .bind(userId, releaseId, userId, userId, releaseId)
    .run();
}
