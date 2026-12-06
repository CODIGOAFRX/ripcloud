import { dropMemberPlaylistItems } from './access';
import { storeCover } from './covers';
import { HttpError, json, newId, now, readJson, requireUser, str, type Ctx } from './http';
import { coverRef, freeObjects, ownSong } from './library';

export interface ReleaseRow {
  id: string;
  user_id: string;
  title: string;
  kind: 'album' | 'singles';
  cover_key: string | null;
  cover_bytes: number;
  release_date: string | null;
  created_at: number;
}

function dto(r: ReleaseRow, songIds: string[], viewer: { id: string; username: string }, ownerName?: string) {
  const shared = r.user_id !== viewer.id;
  return {
    owner: shared ? (ownerName ?? '') : viewer.username,
    shared,
    id: r.id,
    title: r.title,
    kind: r.kind,
    cover: coverRef(r.cover_key),
    releaseDate: r.release_date,
    createdAt: r.created_at,
    songIds,
  };
}

function kindOf(value: unknown): 'album' | 'singles' {
  if (value === 'album' || value === 'singles') return value;
  throw new HttpError(400, 'El tipo de lanzamiento debe ser «album» o «singles».');
}

function dateOf(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new HttpError(400, 'La fecha de lanzamiento debe tener el formato AAAA-MM-DD.');
  }
  return value;
}

/** Lanzamiento visible para el usuario: suyo o compartido con él. */
async function loadRelease(ctx: Ctx): Promise<{ r: ReleaseRow & { owner_name: string }; isOwner: boolean }> {
  const user = requireUser(ctx);
  const r = await ctx.env.DB.prepare(
    `SELECT r.*, u.username AS owner_name FROM releases r JOIN users u ON u.id = r.user_id
      WHERE r.id = ? AND (r.user_id = ? OR EXISTS (SELECT 1 FROM release_members m WHERE m.release_id = r.id AND m.user_id = ?))`,
  )
    .bind(ctx.params.id, user.id, user.id)
    .first<ReleaseRow & { owner_name: string }>();
  if (!r) throw new HttpError(404, 'No encuentro ese lanzamiento. Puede que se haya borrado o que ya no lo compartan contigo.');
  return { r, isOwner: r.user_id === user.id };
}

/** Solo el dueño puede cambiar un lanzamiento; un miembro recibe 403. */
async function ownRelease(ctx: Ctx): Promise<ReleaseRow> {
  const { r, isOwner } = await loadRelease(ctx);
  if (!isOwner) throw new HttpError(403, `Este lanzamiento es de ${r.owner_name}: puedes escucharlo, pero solo su dueño puede cambiarlo.`);
  return r;
}

async function itemsOf(ctx: Ctx, releaseId: string): Promise<string[]> {
  const { results } = await ctx.env.DB.prepare('SELECT song_id FROM release_items WHERE release_id = ? ORDER BY position ASC')
    .bind(releaseId)
    .all<{ song_id: string }>();
  return results.map((r) => r.song_id);
}

const VISIBLE = `r.user_id = ? OR r.id IN (SELECT release_id FROM release_members WHERE user_id = ?)`;

/** Los propios y los compartidos conmigo, mezclados por fecha. */
export async function listReleases(ctx: Ctx): Promise<Response> {
  const user = requireUser(ctx);
  const { results } = await ctx.env.DB.prepare(
    `SELECT r.*, u.username AS owner_name FROM releases r JOIN users u ON u.id = r.user_id
      WHERE ${VISIBLE} ORDER BY r.created_at DESC`,
  )
    .bind(user.id, user.id)
    .all<ReleaseRow & { owner_name: string }>();
  const { results: items } = await ctx.env.DB.prepare(
    `SELECT ri.release_id, ri.song_id FROM release_items ri JOIN releases r ON r.id = ri.release_id
      WHERE ${VISIBLE} ORDER BY ri.position ASC`,
  )
    .bind(user.id, user.id)
    .all<{ release_id: string; song_id: string }>();
  const by = new Map<string, string[]>();
  for (const it of items) by.set(it.release_id, [...(by.get(it.release_id) ?? []), it.song_id]);
  return json({ releases: results.map((r) => dto(r, by.get(r.id) ?? [], user, r.owner_name)) });
}

export async function getRelease(ctx: Ctx): Promise<Response> {
  const { r } = await loadRelease(ctx);
  return json({ release: dto(r, await itemsOf(ctx, r.id), requireUser(ctx), r.owner_name) });
}

// ───────── compartir con usuarios registrados ─────────

export async function listMembers(ctx: Ctx): Promise<Response> {
  const r = await ownRelease(ctx);
  const { results } = await ctx.env.DB.prepare(
    `SELECT m.user_id, u.username, m.created_at FROM release_members m JOIN users u ON u.id = m.user_id
      WHERE m.release_id = ? ORDER BY m.created_at ASC`,
  )
    .bind(r.id)
    .all<{ user_id: string; username: string; created_at: number }>();
  return json({ members: results.map((m) => ({ userId: m.user_id, username: m.username, addedAt: m.created_at })) });
}

export async function addMember(ctx: Ctx): Promise<Response> {
  const user = requireUser(ctx);
  const r = await ownRelease(ctx);
  const body = await readJson<{ username?: unknown }>(ctx.request);
  const name = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
  if (!name) throw new HttpError(400, 'Escribe el nombre de usuario con quien quieres compartirlo.');
  const target = await ctx.env.DB.prepare('SELECT id, username, role FROM users WHERE username = ? COLLATE NOCASE')
    .bind(name)
    .first<{ id: string; username: string; role: string }>();
  if (!target) throw new HttpError(404, 'No existe ningún usuario con ese nombre.');
  if (target.id === user.id) throw new HttpError(400, 'Este lanzamiento ya es tuyo: no hace falta compartirlo contigo.');
  if (target.role === 'demo') throw new HttpError(400, 'No se puede compartir con la cuenta demo.');
  const res = await ctx.env.DB.prepare(
    'INSERT OR IGNORE INTO release_members (release_id, user_id, added_by, created_at) VALUES (?, ?, ?, ?)',
  )
    .bind(r.id, target.id, user.id, now())
    .run();
  if (!res.meta.changes) throw new HttpError(409, `Ya lo compartías con ${target.username}.`);
  return json({ member: { userId: target.id, username: target.username, addedAt: now() } }, 201);
}

/** El dueño quita a alguien, o el propio miembro se quita ("Quitar de mis lanzamientos"). */
export async function removeMember(ctx: Ctx): Promise<Response> {
  const user = requireUser(ctx);
  const { r, isOwner } = await loadRelease(ctx);
  const target = ctx.params.userId;
  if (!isOwner && target !== user.id) {
    throw new HttpError(403, 'Solo el dueño del lanzamiento puede quitar a otras personas.');
  }
  const res = await ctx.env.DB.prepare('DELETE FROM release_members WHERE release_id = ? AND user_id = ?').bind(r.id, target).run();
  if (!res.meta.changes) throw new HttpError(404, 'Esa persona ya no tenía acceso a este lanzamiento.');
  await dropMemberPlaylistItems(ctx.env, r.id, target);
  return json({ ok: true });
}

export async function createRelease(ctx: Ctx): Promise<Response> {
  const user = requireUser(ctx);
  const body = await readJson<{ title?: unknown; kind?: unknown; releaseDate?: unknown }>(ctx.request);
  const r: ReleaseRow = {
    id: newId(),
    user_id: user.id,
    title: str(body.title, 'título', { min: 1, max: 120 }),
    kind: kindOf(body.kind),
    cover_key: null,
    cover_bytes: 0,
    release_date: dateOf(body.releaseDate),
    created_at: now(),
  };
  await ctx.env.DB.prepare('INSERT INTO releases (id, user_id, title, kind, release_date, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(r.id, r.user_id, r.title, r.kind, r.release_date, r.created_at)
    .run();
  return json({ release: dto(r, [], user) }, 201);
}

export async function patchRelease(ctx: Ctx): Promise<Response> {
  const r = await ownRelease(ctx);
  const body = await readJson<{ title?: unknown; kind?: unknown; releaseDate?: unknown }>(ctx.request);
  const next: ReleaseRow = {
    ...r,
    title: body.title !== undefined ? str(body.title, 'título', { min: 1, max: 120 }) : r.title,
    kind: body.kind !== undefined ? kindOf(body.kind) : r.kind,
    release_date: body.releaseDate !== undefined ? dateOf(body.releaseDate) : r.release_date,
  };
  await ctx.env.DB.prepare('UPDATE releases SET title = ?, kind = ?, release_date = ? WHERE id = ?')
    .bind(next.title, next.kind, next.release_date, r.id)
    .run();
  return json({ release: dto(next, await itemsOf(ctx, r.id), requireUser(ctx)) });
}

export async function deleteRelease(ctx: Ctx): Promise<Response> {
  const r = await ownRelease(ctx);
  const { results: members } = await ctx.env.DB.prepare('SELECT user_id FROM release_members WHERE release_id = ?')
    .bind(r.id)
    .all<{ user_id: string }>();
  for (const m of members) await dropMemberPlaylistItems(ctx.env, r.id, m.user_id);
  await ctx.env.DB.batch([
    ctx.env.DB.prepare('DELETE FROM release_members WHERE release_id = ?').bind(r.id),
    ctx.env.DB.prepare('DELETE FROM release_items WHERE release_id = ?').bind(r.id),
    ctx.env.DB.prepare("DELETE FROM shares WHERE kind = 'release' AND target_id = ?").bind(r.id),
    ctx.env.DB.prepare('DELETE FROM releases WHERE id = ?').bind(r.id),
  ]);
  await freeObjects(ctx.env, r.user_id, [r.cover_key], r.cover_bytes);
  return json({ ok: true });
}

/** Orden completo. Una canción solo puede estar en un lanzamiento: si estaba en otro, se mueve. */
export async function putReleaseItems(ctx: Ctx): Promise<Response> {
  const r = await ownRelease(ctx);
  const body = await readJson<{ songIds?: unknown }>(ctx.request);
  if (!Array.isArray(body.songIds)) throw new HttpError(400, 'Falta la lista de canciones.');
  const ids = [...new Set(body.songIds.map(String))];
  if (ids.length > 500) throw new HttpError(400, 'Un lanzamiento puede tener como mucho 500 canciones.');
  for (let i = 0; i < ids.length; i += 90) {
    const chunk = ids.slice(i, i + 90);
    const row = await ctx.env.DB.prepare(`SELECT COUNT(*) AS n FROM songs WHERE user_id = ? AND id IN (${chunk.map(() => '?').join(',')})`)
      .bind(r.user_id, ...chunk)
      .first<{ n: number }>();
    if ((row?.n ?? 0) !== chunk.length) throw new HttpError(400, 'Alguna de esas canciones no es tuya o ya no existe.');
  }
  await ctx.env.DB.batch([
    ctx.env.DB.prepare('DELETE FROM release_items WHERE release_id = ?').bind(r.id),
    ...ids.map((songId) => ctx.env.DB.prepare('DELETE FROM release_items WHERE song_id = ?').bind(songId)),
    ...ids.map((songId, position) =>
      ctx.env.DB.prepare('INSERT INTO release_items (release_id, song_id, position) VALUES (?, ?, ?)').bind(r.id, songId, position),
    ),
  ]);
  return json({ ok: true, songIds: ids });
}

export async function putReleaseCover(ctx: Ctx): Promise<Response> {
  const r = await ownRelease(ctx);
  const { key, bytes } = await storeCover(ctx, { key: r.cover_key, bytes: r.cover_bytes });
  await ctx.env.DB.prepare('UPDATE releases SET cover_key = ?, cover_bytes = ? WHERE id = ?').bind(key, bytes, r.id).run();
  return json({ cover: coverRef(key) });
}

export async function deleteReleaseCover(ctx: Ctx): Promise<Response> {
  const r = await ownRelease(ctx);
  await ctx.env.DB.prepare('UPDATE releases SET cover_key = NULL, cover_bytes = 0 WHERE id = ?').bind(r.id).run();
  await freeObjects(ctx.env, r.user_id, [r.cover_key], r.cover_bytes);
  return json({ ok: true });
}

export async function putSongCover(ctx: Ctx): Promise<Response> {
  const s = await ownSong(ctx, ctx.params.id);
  const { key, bytes } = await storeCover(ctx, { key: s.cover_key, bytes: s.cover_bytes });
  await ctx.env.DB.prepare('UPDATE songs SET cover_key = ?, cover_bytes = ? WHERE id = ?').bind(key, bytes, s.id).run();
  return json({ cover: coverRef(key) });
}

export async function deleteSongCover(ctx: Ctx): Promise<Response> {
  const s = await ownSong(ctx, ctx.params.id);
  await ctx.env.DB.prepare('UPDATE songs SET cover_key = NULL, cover_bytes = 0 WHERE id = ?').bind(s.id).run();
  await freeObjects(ctx.env, s.user_id, [s.cover_key], s.cover_bytes);
  return json({ ok: true });
}
