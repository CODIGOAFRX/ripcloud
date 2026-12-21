import { COVER_TYPES, MAX_COVER_BYTES } from '../shared/contract';
import { canReadCover } from './access';
import type { Env } from './env';
import { HttpError, json, newId, requireUser, type Ctx } from './http';
import { coverRef, ownSong } from './library';
import { ownRelease } from './releases';
import { assertRoom, deleteObjects, usage } from './storage';

type CoverTable = 'songs' | 'releases';
interface CoverOwner {
  id: string;
  user_id: string;
  cover_key: string | null;
  cover_bytes: number;
}

const tooBig = () =>
  new HttpError(413, 'La imagen pesa más de 5 MB. Elige una más ligera (la app la reduce sola a 1200 px si la subes desde aquí).');

function looksLike(type: string, b: Uint8Array): boolean {
  if (type === 'image/jpeg') return b[0] === 0xff && b[1] === 0xd8;
  if (type === 'image/png') return b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  return String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP';
}

async function replaceCover(ctx: Ctx, table: CoverTable, row: CoverOwner): Promise<Response> {
  const user = requireUser(ctx);
  const type = (ctx.request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (!COVER_TYPES.includes(type)) throw new HttpError(415, 'La portada debe ser una imagen JPEG, PNG o WebP.');
  if (Number(ctx.request.headers.get('content-length') ?? '0') > MAX_COVER_BYTES) throw tooBig();
  const data = await ctx.request.arrayBuffer();
  if (data.byteLength === 0) throw new HttpError(400, 'La imagen llegó vacía. Vuelve a elegirla.');
  if (data.byteLength > MAX_COVER_BYTES) throw tooBig();
  if (!looksLike(type, new Uint8Array(data, 0, Math.min(16, data.byteLength)))) {
    throw new HttpError(415, 'El archivo no es una imagen válida. Elige un JPEG, PNG o WebP.');
  }
  await assertRoom(ctx.env, user.id, data.byteLength - row.cover_bytes);
  const key = `covers/${user.id}/${newId()}`;
  await ctx.env.AUDIO.put(key, data, { httpMetadata: { contentType: type } });
  await ctx.env.DB.batch([
    ctx.env.DB.prepare(`UPDATE ${table} SET cover_key = ?, cover_bytes = ? WHERE id = ?`).bind(key, data.byteLength, row.id),
    usage(ctx.env, user.id, data.byteLength - row.cover_bytes),
  ]);
  await deleteObjects(ctx.env, [row.cover_key]);
  return json({ cover: coverRef(key) });
}

async function removeCover(ctx: Ctx, table: CoverTable, row: CoverOwner): Promise<Response> {
  await ctx.env.DB.batch([
    ctx.env.DB.prepare(`UPDATE ${table} SET cover_key = NULL, cover_bytes = 0 WHERE id = ?`).bind(row.id),
    usage(ctx.env, row.user_id, -row.cover_bytes),
  ]);
  await deleteObjects(ctx.env, [row.cover_key]);
  return json({ ok: true });
}

export const putSongCover = async (ctx: Ctx) => replaceCover(ctx, 'songs', await ownSong(ctx, ctx.params.id));
export const deleteSongCover = async (ctx: Ctx) => removeCover(ctx, 'songs', await ownSong(ctx, ctx.params.id));
export const putReleaseCover = async (ctx: Ctx) => replaceCover(ctx, 'releases', await ownRelease(ctx));
export const deleteReleaseCover = async (ctx: Ctx) => removeCover(ctx, 'releases', await ownRelease(ctx));

export async function serveCover(
  env: Env,
  key: string,
  opts: { isPublic?: boolean; head?: boolean } = {},
): Promise<Response> {
  const obj = opts.head ? await env.AUDIO.head(key) : await env.AUDIO.get(key);
  if (!obj) throw new HttpError(404, 'Esa portada ya no existe.');
  const headers: HeadersInit = {
    'content-type': obj.httpMetadata?.contentType ?? 'image/webp',
    'content-length': String(obj.size),
    // La clave es única por imagen: al cambiar la portada cambia la URL.
    'cache-control': `${opts.isPublic ? 'public' : 'private'}, max-age=31536000, immutable`,
    etag: obj.httpEtag,
    'x-content-type-options': 'nosniff',
  };
  if (opts.head) return new Response(null, { headers });
  return new Response((obj as R2ObjectBody).body, { headers });
}

export async function getCover(ctx: Ctx): Promise<Response> {
  const user = requireUser(ctx);
  const key = `covers/${ctx.params.user}/${ctx.params.file}`;
  if (!(await canReadCover(ctx.env, user.id, key))) throw new HttpError(404, 'Esa portada no existe.');
  return serveCover(ctx.env, key);
}
