// Enlaces públicos: una canción o un lanzamiento que se escucha sin cuenta.
import type { PublicShare, ReleaseKind, ShareKind } from '../shared/contract';
import { serveCover } from './covers';
import { HttpError, json, randomToken, readJson, requireUser, type Ctx } from './http';
import { coverRef, songsByIds, type VersionRow } from './library';
import { streamObject } from './stream';

interface ShareRow {
  token: string;
  user_id: string;
  kind: ShareKind;
  target_id: string;
  created_at: number;
}

const TABLE: Record<ShareKind, string> = { song: 'songs', release: 'releases' };

export async function createShare(ctx: Ctx): Promise<Response> {
  const user = requireUser(ctx);
  const body = await readJson<{ kind?: unknown; targetId?: unknown }>(ctx.request);
  const kind = body.kind === 'song' || body.kind === 'release' ? body.kind : null;
  if (!kind) throw new HttpError(400, 'Solo se pueden compartir canciones o lanzamientos.');
  const targetId = String(body.targetId ?? '');
  const owned = await ctx.env.DB.prepare(`SELECT 1 FROM ${TABLE[kind]} WHERE id = ? AND user_id = ?`).bind(targetId, user.id).first();
  if (!owned) throw new HttpError(404, 'No encuentro lo que quieres compartir.');
  const existing = await ctx.env.DB.prepare('SELECT token FROM shares WHERE user_id = ? AND kind = ? AND target_id = ?')
    .bind(user.id, kind, targetId)
    .first<{ token: string }>();
  if (existing) return json({ token: existing.token });
  const token = randomToken(12);
  await ctx.env.DB.prepare('INSERT INTO shares (token, user_id, kind, target_id, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(token, user.id, kind, targetId, Date.now())
    .run();
  return json({ token }, 201);
}

export async function deleteShare(ctx: Ctx): Promise<Response> {
  const user = requireUser(ctx);
  const res = await ctx.env.DB.prepare('DELETE FROM shares WHERE token = ? AND user_id = ?').bind(ctx.params.token, user.id).run();
  if (!res.meta.changes) throw new HttpError(404, 'Ese enlace ya no existe.');
  return json({ ok: true });
}

async function loadShare(ctx: Ctx): Promise<ShareRow> {
  const share = await ctx.env.DB.prepare('SELECT * FROM shares WHERE token = ?').bind(ctx.params.token).first<ShareRow>();
  if (!share) throw new HttpError(404, 'Este enlace no existe o su dueño lo ha retirado.');
  return share;
}

async function shareContents(ctx: Ctx, share: ShareRow) {
  if (share.kind === 'song') {
    const song = await ctx.env.DB.prepare('SELECT title FROM songs WHERE id = ? AND user_id = ?')
      .bind(share.target_id, share.user_id)
      .first<{ title: string }>();
    if (!song) throw new HttpError(404, 'La canción de este enlace ya no existe.');
    return { name: song.title, songIds: [share.target_id], cover: null, releaseKind: null, releaseDate: null };
  }
  const rel = await ctx.env.DB.prepare('SELECT title, kind, cover_key, release_date FROM releases WHERE id = ? AND user_id = ?')
    .bind(share.target_id, share.user_id)
    .first<{ title: string; kind: ReleaseKind; cover_key: string | null; release_date: string | null }>();
  if (!rel) throw new HttpError(404, 'El lanzamiento de este enlace ya no existe.');
  const { results } = await ctx.env.DB.prepare('SELECT song_id FROM release_items WHERE release_id = ? ORDER BY position ASC')
    .bind(share.target_id)
    .all<{ song_id: string }>();
  return { name: rel.title, songIds: results.map((r) => r.song_id), cover: rel.cover_key, releaseKind: rel.kind, releaseDate: rel.release_date };
}

export async function publicShare(ctx: Ctx): Promise<Response> {
  const share = await loadShare(ctx);
  const c = await shareContents(ctx, share);
  const owner = await ctx.env.DB.prepare('SELECT username FROM users WHERE id = ?').bind(share.user_id).first<{ username: string }>();
  const data: PublicShare = {
    kind: share.kind,
    name: c.name,
    owner: owner?.username ?? '',
    cover: coverRef(c.cover),
    releaseKind: c.releaseKind,
    releaseDate: c.releaseDate,
    songs: await songsByIds(ctx.env, c.songIds),
  };
  return json(data);
}

export async function publicStream(ctx: Ctx): Promise<Response> {
  const share = await loadShare(ctx);
  const v = await ctx.env.DB.prepare('SELECT * FROM versions WHERE id = ? AND user_id = ?')
    .bind(ctx.params.versionId, share.user_id)
    .first<VersionRow>();
  if (!v || !(await shareContents(ctx, share)).songIds.includes(v.song_id)) {
    throw new HttpError(404, 'Esa versión no forma parte del enlace.');
  }
  return streamObject(ctx.env, ctx.request, v);
}

export async function publicCover(ctx: Ctx): Promise<Response> {
  const share = await loadShare(ctx);
  const ref = `${ctx.params.user}/${ctx.params.file}`;
  const c = await shareContents(ctx, share);
  const refs = new Set([coverRef(c.cover), ...(await songsByIds(ctx.env, c.songIds)).map((s) => s.cover)]);
  if (!refs.has(ref)) throw new HttpError(404, 'Esa portada no forma parte del enlace.');
  return serveCover(ctx.env, `covers/${ref}`);
}
