// Espacio de cada usuario: lo que ocupan sus archivos en R2 cuenta en `users.used_bytes`.
import type { Env } from './env';
import { HttpError } from './http';

function mb(bytes: number): string {
  return `${(bytes / 1024 / 1024).toLocaleString('es-ES', { maximumFractionDigits: 1 })} MB`;
}

/**
 * Lanza 507 si `bytes` más no caben en la cuota. Las subidas a medias también reservan
 * espacio; `exceptUpload` excluye la que se está completando.
 */
export async function assertRoom(env: Env, userId: string, bytes: number, exceptUpload = ''): Promise<void> {
  const row = await env.DB.prepare(
    `SELECT quota_bytes, used_bytes,
            (SELECT COALESCE(SUM(size_bytes), 0) FROM uploads WHERE user_id = u.id AND id != ?) AS pending
       FROM users u WHERE id = ?`,
  )
    .bind(exceptUpload, userId)
    .first<{ quota_bytes: number | null; used_bytes: number; pending: number }>();
  if (!row || row.quota_bytes === null) return;
  const free = Math.max(0, row.quota_bytes - row.used_bytes - row.pending);
  if (bytes > free) {
    throw new HttpError(
      507,
      `No te queda espacio: esto ocupa ${mb(bytes)} y te quedan ${mb(free)} de tu cuota. Borra alguna canción o versión para hacer sitio.`,
    );
  }
}

/** Sentencia que suma (o resta) espacio usado; va dentro del mismo batch que el cambio. */
export function usage(env: Env, userId: string, delta: number): D1PreparedStatement {
  return env.DB.prepare('UPDATE users SET used_bytes = MAX(0, used_bytes + ?) WHERE id = ?').bind(delta, userId);
}

/** Borra objetos de R2 (R2 admite 1000 claves por llamada). */
export async function deleteObjects(env: Env, keys: (string | null | undefined)[]): Promise<void> {
  const list = keys.filter((k): k is string => !!k);
  for (let i = 0; i < list.length; i += 1000) await env.AUDIO.delete(list.slice(i, i + 1000));
}
