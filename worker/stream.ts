import type { Env } from './env';
import { HttpError, requireUser, type Ctx } from './http';
import { canReadSong } from './access';
import type { VersionRow } from './library';

/**
 * Sirve un objeto de R2 respetando `Range`. Safari en iOS no reproduce audio
 * si no recibe 206 + Content-Range a su petición `bytes=0-1`.
 */
export async function streamObject(env: Env, request: Request, v: Pick<VersionRow, 'r2_key' | 'size_bytes' | 'mime'>): Promise<Response> {
  const size = v.size_bytes;
  const header = request.headers.get('range');
  const base: Record<string, string> = {
    'accept-ranges': 'bytes',
    'content-type': v.mime || 'application/octet-stream',
    'cache-control': 'private, max-age=3600',
    'x-content-type-options': 'nosniff',
  };

  if (!header) {
    const obj = await env.AUDIO.get(v.r2_key);
    if (!obj) throw new HttpError(404, 'El archivo de audio no está en el almacenamiento.');
    return new Response(obj.body, {
      status: 200,
      headers: { ...base, 'content-length': String(obj.size), etag: obj.httpEtag },
    });
  }

  const range = parseRange(header, size);
  if (!range) {
    return new Response(null, { status: 416, headers: { ...base, 'content-range': `bytes */${size}` } });
  }
  const obj = await env.AUDIO.get(v.r2_key, { range: { offset: range.start, length: range.end - range.start + 1 } });
  if (!obj) throw new HttpError(404, 'El archivo de audio no está en el almacenamiento.');
  return new Response(obj.body, {
    status: 206,
    headers: {
      ...base,
      'content-length': String(range.end - range.start + 1),
      'content-range': `bytes ${range.start}-${range.end}/${size}`,
      etag: obj.httpEtag,
    },
  });
}

/** `bytes=a-b`, `bytes=a-` o `bytes=-n`. Solo un rango; si hay varios se usa el primero. */
export function parseRange(header: string, size: number): { start: number; end: number } | null {
  const m = /^bytes=(\d*)-(\d*)/.exec(header.trim());
  if (!m || (m[1] === '' && m[2] === '') || size === 0) return null;
  let start: number;
  let end: number;
  if (m[1] === '') {
    const suffix = Number(m[2]);
    if (suffix === 0) return null;
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (start > end || start >= size) return null;
  return { start, end };
}

export async function streamVersion(ctx: Ctx): Promise<Response> {
  const user = requireUser(ctx);
  const v = await ctx.env.DB.prepare('SELECT song_id, user_id, r2_key, size_bytes, mime FROM versions WHERE id = ?')
    .bind(ctx.params.id)
    .first<VersionRow>();
  // Dueño, o miembro de un lanzamiento que contiene la canción.
  if (!v || (v.user_id !== user.id && !(await canReadSong(ctx.env, user.id, v.song_id)))) {
    throw new HttpError(404, 'No encuentro esa versión. Puede que se haya borrado o que ya no la compartan contigo.');
  }
  return streamObject(ctx.env, ctx.request, v);
}
