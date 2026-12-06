import { SHARED_SONG_IDS } from './access';
import { HttpError, json, newId, now, readJson, requireUser, str, type Ctx } from './http';

interface PlaylistRow {
  id: string;
  user_id: string;
  name: string;
  created_at: number;
}

async function ownPlaylist(ctx: Ctx): Promise<PlaylistRow> {
  const user = requireUser(ctx);
  const p = await ctx.env.DB.prepare('SELECT * FROM playlists WHERE id = ? AND user_id = ?')
    .bind(ctx.params.id, user.id)
    .first<PlaylistRow>();
  if (!p) throw new HttpError(404, 'No encuentro esa playlist. Puede que se haya borrado.');
  return p;
}

export async function listPlaylists(ctx: Ctx): Promise<Response> {
  const user = requireUser(ctx);
  const { results: lists } = await ctx.env.DB.prepare('SELECT * FROM playlists WHERE user_id = ? ORDER BY created_at DESC')
    .bind(user.id)
    .all<PlaylistRow>();
  const { results: items } = await ctx.env.DB.prepare(
    `SELECT pi.playlist_id, pi.song_id FROM playlist_items pi
       JOIN playlists p ON p.id = pi.playlist_id
      WHERE p.user_id = ? ORDER BY pi.position ASC`,
  )
    .bind(user.id)
    .all<{ playlist_id: string; song_id: string }>();
  const byList = new Map<string, string[]>();
  for (const it of items) {
    const arr = byList.get(it.playlist_id) ?? [];
    arr.push(it.song_id);
    byList.set(it.playlist_id, arr);
  }
  return json({
    playlists: lists.map((p) => ({ id: p.id, name: p.name, createdAt: p.created_at, songIds: byList.get(p.id) ?? [] })),
  });
}

export async function createPlaylist(ctx: Ctx): Promise<Response> {
  const user = requireUser(ctx);
  const body = await readJson<{ name?: unknown }>(ctx.request);
  const name = str(body.name, 'nombre', { min: 1, max: 100 });
  const p = { id: newId(), name, createdAt: now(), songIds: [] as string[] };
  await ctx.env.DB.prepare('INSERT INTO playlists (id, user_id, name, created_at) VALUES (?, ?, ?, ?)')
    .bind(p.id, user.id, name, p.createdAt)
    .run();
  return json({ playlist: p }, 201);
}

export async function patchPlaylist(ctx: Ctx): Promise<Response> {
  const p = await ownPlaylist(ctx);
  const body = await readJson<{ name?: unknown }>(ctx.request);
  const name = str(body.name, 'nombre', { min: 1, max: 100 });
  await ctx.env.DB.prepare('UPDATE playlists SET name = ? WHERE id = ?').bind(name, p.id).run();
  return json({ ok: true, name });
}

export async function deletePlaylist(ctx: Ctx): Promise<Response> {
  const p = await ownPlaylist(ctx);
  await ctx.env.DB.batch([
    ctx.env.DB.prepare('DELETE FROM playlist_items WHERE playlist_id = ?').bind(p.id),
    ctx.env.DB.prepare("DELETE FROM shares WHERE kind = 'playlist' AND target_id = ?").bind(p.id),
    ctx.env.DB.prepare('DELETE FROM playlists WHERE id = ?').bind(p.id),
  ]);
  return json({ ok: true });
}

/** Sustituye el contenido completo de la playlist por la lista ordenada recibida. */
export async function putPlaylistItems(ctx: Ctx): Promise<Response> {
  const p = await ownPlaylist(ctx);
  const body = await readJson<{ songIds?: unknown }>(ctx.request);
  if (!Array.isArray(body.songIds)) throw new HttpError(400, 'Falta la lista de canciones.');
  const ids = [...new Set(body.songIds.map(String))];
  if (ids.length > 1000) throw new HttpError(400, 'Una playlist puede tener como mucho 1000 canciones.');
  if (ids.length > 0) {
    const owned = new Set<string>();
    for (let i = 0; i < ids.length; i += 90) {
      const chunk = ids.slice(i, i + 90);
      const { results } = await ctx.env.DB.prepare(
        `SELECT id FROM songs WHERE (user_id = ? OR id IN (${SHARED_SONG_IDS})) AND id IN (${chunk.map(() => '?').join(',')})`,
      )
        .bind(p.user_id, p.user_id, ...chunk)
        .all<{ id: string }>();
      results.forEach((r) => owned.add(r.id));
    }
    if (owned.size !== ids.length) throw new HttpError(400, 'Alguna de esas canciones no es tuya o ya no existe.');
  }
  await ctx.env.DB.batch([
    ctx.env.DB.prepare('DELETE FROM playlist_items WHERE playlist_id = ?').bind(p.id),
    ...ids.map((songId, position) =>
      ctx.env.DB.prepare('INSERT INTO playlist_items (playlist_id, song_id, position) VALUES (?, ?, ?)').bind(p.id, songId, position),
    ),
  ]);
  return json({ ok: true, songIds: ids });
}
