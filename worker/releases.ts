import type { Member, ReleaseKind } from '../shared/contract';
import { releaseVisible } from './access';
import { normalizeUsername } from './auth';
import { HttpError, inChunks, json, newId, placeholders, readJson, requireUser, str, type Ctx } from './http';
import type { ReleaseRow } from './library';
import { deleteObjects, usage } from './storage';

function kindOf(value: unknown): ReleaseKind {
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

async function loadRelease(ctx: Ctx, id = ctx.params.id): Promise<{ r: ReleaseRow; isOwner: boolean }> {
  const user = requireUser(ctx);
  const r = await ctx.env.DB.prepare(
    `SELECT r.*, u.username AS owner_name FROM releases r JOIN users u ON u.id = r.user_id WHERE r.id = ? AND ${releaseVisible('r')}`,
  )
    .bind(id, user.id, user.id)
    .first<ReleaseRow>();
  if (!r) throw new HttpError(404, 'No encuentro ese lanzamiento. Puede que se haya borrado o que ya no lo compartan contigo.');
  return { r, isOwner: r.user_id === user.id };
}

export async function ownRelease(ctx: Ctx, id = ctx.params.id): Promise<ReleaseRow> {
  const { r, isOwner } = await loadRelease(ctx, id);
  if (!isOwner) throw new HttpError(403, `Este lanzamiento es de ${r.owner_name}: puedes escucharlo, pero solo su dueño puede cambiarlo.`);
  return r;
}

/** Sentencias que colocan `songIds` desde `start`. Una canción solo está en un lanzamiento: si estaba en otro, se mueve. */
function placeSongs(ctx: Ctx, releaseId: string, songIds: string[], start: number): D1PreparedStatement[] {
  return songIds.flatMap((songId, i) => [
    ctx.env.DB.prepare('DELETE FROM release_items WHERE song_id = ?').bind(songId),
    ctx.env.DB.prepare('INSERT INTO release_items (release_id, song_id, position) VALUES (?, ?, ?)').bind(releaseId, songId, start + i),
  ]);
}

export async function appendToRelease(ctx: Ctx, releaseId: string, songIds: string[]): Promise<void> {
  const last = await ctx.env.DB.prepare('SELECT COALESCE(MAX(position), -1) AS p FROM release_items WHERE release_id = ?')
    .bind(releaseId)
    .first<{ p: number }>();
  await ctx.env.DB.batch(placeSongs(ctx, releaseId, songIds, (last?.p ?? -1) + 1));
}

export async function listMembers(ctx: Ctx): Promise<Response> {
  const r = await ownRelease(ctx);
  const { results } = await ctx.env.DB.prepare(
    `SELECT m.user_id, u.username, m.created_at FROM release_members m JOIN users u ON u.id = m.user_id
      WHERE m.release_id = ? ORDER BY m.created_at ASC`,
  )
    .bind(r.id)
    .all<{ user_id: string; username: string; created_at: number }>();
  const members: Member[] = results.map((m) => ({ userId: m.user_id, username: m.username, addedAt: m.created_at }));
  return json({ members });
}

export async function addMember(ctx: Ctx): Promise<Response> {
  const user = requireUser(ctx);
  const r = await ownRelease(ctx);
  const name = normalizeUsername((await readJson<{ username?: unknown }>(ctx.request)).username);
  if (!name) throw new HttpError(400, 'Escribe el nombre de usuario con quien quieres compartirlo.');
  const target = await ctx.env.DB.prepare('SELECT id, username, role FROM users WHERE username = ?')
    .bind(name)
    .first<{ id: string; username: string; role: string }>();
  if (!target) throw new HttpError(404, 'No existe ningún usuario con ese nombre.');
  if (target.id === user.id) throw new HttpError(400, 'Este lanzamiento ya es tuyo: no hace falta compartirlo contigo.');
  if (target.role === 'demo') throw new HttpError(400, 'No se puede compartir con la cuenta demo.');
  const addedAt = Date.now();
  const res = await ctx.env.DB.prepare('INSERT OR IGNORE INTO release_members (release_id, user_id, added_by, created_at) VALUES (?, ?, ?, ?)')
    .bind(r.id, target.id, user.id, addedAt)
    .run();
  if (!res.meta.changes) throw new HttpError(409, `Ya lo compartías con ${target.username}.`);
  const member: Member = { userId: target.id, username: target.username, addedAt };
  return json({ member }, 201);
}

export async function removeMember(ctx: Ctx): Promise<Response> {
  const user = requireUser(ctx);
  const { r, isOwner } = await loadRelease(ctx);
  const target = ctx.params.userId;
  if (!isOwner && target !== user.id) throw new HttpError(403, 'Solo el dueño del lanzamiento puede quitar a otras personas.');
  const res = await ctx.env.DB.prepare('DELETE FROM release_members WHERE release_id = ? AND user_id = ?').bind(r.id, target).run();
  if (!res.meta.changes) throw new HttpError(404, 'Esa persona ya no tenía acceso a este lanzamiento.');
  return json({ ok: true });
}

export async function createRelease(ctx: Ctx): Promise<Response> {
  const user = requireUser(ctx);
  const body = await readJson<{ title?: unknown; kind?: unknown; releaseDate?: unknown }>(ctx.request);
  const id = newId();
  await ctx.env.DB.prepare('INSERT INTO releases (id, user_id, title, kind, release_date, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, user.id, str(body.title, 'título', { min: 1, max: 120 }), kindOf(body.kind), dateOf(body.releaseDate), Date.now())
    .run();
  return json({ id }, 201);
}

export async function patchRelease(ctx: Ctx): Promise<Response> {
  const r = await ownRelease(ctx);
  const body = await readJson<{ title?: unknown; kind?: unknown; releaseDate?: unknown }>(ctx.request);
  await ctx.env.DB.prepare('UPDATE releases SET title = ?, kind = ?, release_date = ? WHERE id = ?')
    .bind(
      body.title !== undefined ? str(body.title, 'título', { min: 1, max: 120 }) : r.title,
      body.kind !== undefined ? kindOf(body.kind) : r.kind,
      body.releaseDate !== undefined ? dateOf(body.releaseDate) : r.release_date,
      r.id,
    )
    .run();
  return json({ ok: true });
}

/** Borra el lanzamiento; sus canciones siguen en la biblioteca (canciones y miembros caen por las claves foráneas). */
export async function deleteRelease(ctx: Ctx): Promise<Response> {
  const r = await ownRelease(ctx);
  await ctx.env.DB.batch([
    ctx.env.DB.prepare("DELETE FROM shares WHERE kind = 'release' AND target_id = ?").bind(r.id),
    ctx.env.DB.prepare('DELETE FROM releases WHERE id = ?').bind(r.id),
    usage(ctx.env, r.user_id, -r.cover_bytes),
  ]);
  await deleteObjects(ctx.env, [r.cover_key]);
  return json({ ok: true });
}

export async function putReleaseItems(ctx: Ctx): Promise<Response> {
  const r = await ownRelease(ctx);
  const body = await readJson<{ songIds?: unknown }>(ctx.request);
  if (!Array.isArray(body.songIds)) throw new HttpError(400, 'Falta la lista de canciones.');
  const ids = [...new Set(body.songIds.map(String))];
  if (ids.length > 500) throw new HttpError(400, 'Un lanzamiento puede tener como mucho 500 canciones.');
  for (const chunk of inChunks(ids)) {
    const row = await ctx.env.DB.prepare(`SELECT COUNT(*) AS n FROM songs WHERE user_id = ? AND id IN (${placeholders(chunk.length)})`)
      .bind(r.user_id, ...chunk)
      .first<{ n: number }>();
    if ((row?.n ?? 0) !== chunk.length) throw new HttpError(400, 'Alguna de esas canciones no es tuya o ya no existe.');
  }
  await ctx.env.DB.batch([ctx.env.DB.prepare('DELETE FROM release_items WHERE release_id = ?').bind(r.id), ...placeSongs(ctx, r.id, ids, 0)]);
  return json({ ok: true });
}
