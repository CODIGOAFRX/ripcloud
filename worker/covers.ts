import { MB, type Env, type UserRow } from './env';
import { HttpError, newId, requireUser, type Ctx } from './http';
import { canReadCover } from './access';
import { freeObjects } from './library';

export const MAX_COVER_BYTES = 5 * MB;
const TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

/**
 * Guarda una portada enviada en bruto (PUT con el binario de la imagen).
 * Comprueba tipo, tamaño (5 MB) y cuota; sustituye la anterior y descuenta su espacio.
 */
export async function storeCover(
  ctx: Ctx,
  previous: { key: string | null; bytes: number },
): Promise<{ key: string; bytes: number }> {
  const user = requireUser(ctx);
  const type = (ctx.request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (!TYPES.has(type)) throw new HttpError(415, 'La portada debe ser una imagen JPEG, PNG o WebP.');
  const declared = Number(ctx.request.headers.get('content-length') ?? '0');
  if (declared > MAX_COVER_BYTES) throw tooBig();
  const data = await ctx.request.arrayBuffer();
  if (data.byteLength === 0) throw new HttpError(400, 'La imagen llegó vacía. Vuelve a elegirla.');
  if (data.byteLength > MAX_COVER_BYTES) throw tooBig();
  if (!looksLike(type, new Uint8Array(data, 0, Math.min(16, data.byteLength)))) {
    throw new HttpError(415, 'El archivo no es una imagen válida. Elige un JPEG, PNG o WebP.');
  }
  await checkQuota(ctx.env, user, data.byteLength - previous.bytes);
  const key = `covers/${user.id}/${newId()}`;
  await ctx.env.AUDIO.put(key, data, { httpMetadata: { contentType: type } });
  await ctx.env.DB.prepare('UPDATE users SET used_bytes = used_bytes + ? WHERE id = ?').bind(data.byteLength, user.id).run();
  await freeObjects(ctx.env, user.id, [previous.key], previous.bytes);
  return { key, bytes: data.byteLength };
}

function tooBig() {
  return new HttpError(413, 'La imagen pesa más de 5 MB. Elige una más ligera (la app la reduce sola a 1200 px si la subes desde aquí).');
}

/** Firma de los primeros bytes: evita guardar como imagen algo que no lo es. */
function looksLike(type: string, b: Uint8Array): boolean {
  if (type === 'image/jpeg') return b[0] === 0xff && b[1] === 0xd8;
  if (type === 'image/png') return b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  return String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP';
}

async function checkQuota(env: Env, user: UserRow, delta: number) {
  const fresh = await env.DB.prepare('SELECT quota_bytes, used_bytes FROM users WHERE id = ?')
    .bind(user.id)
    .first<{ quota_bytes: number | null; used_bytes: number }>();
  if (fresh && fresh.quota_bytes !== null && fresh.used_bytes + delta > fresh.quota_bytes) {
    throw new HttpError(507, 'No te queda espacio para esta portada. Borra alguna canción o versión para hacer sitio.');
  }
}

export async function serveCover(env: Env, key: string): Promise<Response> {
  const obj = await env.AUDIO.get(key);
  if (!obj) throw new HttpError(404, 'Esa portada ya no existe.');
  return new Response(obj.body, {
    headers: {
      'content-type': obj.httpMetadata?.contentType ?? 'image/webp',
      'content-length': String(obj.size),
      // Las claves son únicas por imagen: se pueden cachear mucho tiempo en el navegador.
      'cache-control': 'private, max-age=31536000, immutable',
      etag: obj.httpEtag,
      'x-content-type-options': 'nosniff',
    },
  });
}

/** GET /covers/:user/:id — solo portadas propias. */
export async function getCover(ctx: Ctx): Promise<Response> {
  const user = requireUser(ctx);
  const key = `covers/${ctx.params.user}/${ctx.params.file}`;
  if (ctx.params.user !== user.id && !(await canReadCover(ctx.env, user.id, key))) {
    throw new HttpError(404, 'Esa portada no existe.');
  }
  return serveCover(ctx.env, key);
}
