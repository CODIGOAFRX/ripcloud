// Quién puede leer qué. Un usuario lee lo suyo y lo de los lanzamientos que otro le ha
// compartido (release_members); cambiar algo sigue siendo solo del dueño.
import type { Env } from './env';

/** Condición SQL: la canción `alias` es visible para el usuario. Lleva 2 parámetros: (userId, userId). */
export const songVisible = (alias: string) =>
  `(${alias}.user_id = ? OR ${alias}.id IN (SELECT ri.song_id FROM release_items ri
     JOIN release_members m ON m.release_id = ri.release_id WHERE m.user_id = ?))`;

/** Condición SQL: el lanzamiento `alias` es visible para el usuario. Lleva 2 parámetros: (userId, userId). */
export const releaseVisible = (alias: string) =>
  `(${alias}.user_id = ? OR ${alias}.id IN (SELECT release_id FROM release_members WHERE user_id = ?))`;

/** ¿Puede `userId` ver esta portada? (de un lanzamiento o una canción que puede ver) */
export async function canReadCover(env: Env, userId: string, key: string): Promise<boolean> {
  const row = await env.DB.prepare(
    `SELECT 1 FROM releases r WHERE r.cover_key = ? AND ${releaseVisible('r')}
     UNION ALL
     SELECT 1 FROM songs s WHERE s.cover_key = ? AND ${songVisible('s')}
     LIMIT 1`,
  )
    .bind(key, userId, userId, key, userId, userId)
    .first();
  return !!row;
}
