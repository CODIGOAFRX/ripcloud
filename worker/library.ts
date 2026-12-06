import { SHARED_SONG_IDS } from './access';
import type { Env } from './env';
import { HttpError, json, readJson, requireUser, str, type Ctx } from './http';

export interface VersionRow {
  id: string;
  song_id: string;
  user_id: string;
  label: string;
  r2_key: string;
  size_bytes: number;
  mime: string;
  duration_s: number | null;
  peaks: string | null;
  created_at: number;
}

export interface SongRow {
  id: string;
  user_id: string;
  title: string;
  artist: string;
  active_version_id: string | null;
  cover_key: string | null;
  cover_bytes: number;
  created_at: number;
}

/** Clave pública de una portada: se quita el prefijo `covers/` de R2. */
export function coverRef(key: string | null | undefined): string | null {
  return key ? key.replace(/^covers\//, '') : null;
}

export function versionDto(v: VersionRow) {
  let peaks: number[] | null = null;
  if (v.peaks) {
    try {
      peaks = JSON.parse(v.peaks);
    } catch {
      peaks = null;
    }
  }
  return {
    id: v.id,
    label: v.label,
    sizeBytes: v.size_bytes,
    mime: v.mime,
    durationS: v.duration_s,
    peaks,
    createdAt: v.created_at,
  };
}

/** Canciones con sus versiones, en el orden pedido. */
export async function songsWithVersions(env: Env, songs: SongRow[]) {
  if (songs.length === 0) return [];
  const ids = songs.map((s) => s.id);
  const byS = new Map<string, VersionRow[]>();
  const rel = new Map<string, { release_id: string; kind: string; cover_key: string | null }>();
  // D1 limita los parámetros por consulta: se trocea.
  for (let i = 0; i < ids.length; i += 90) {
    const chunk = ids.slice(i, i + 90);
    const { results } = await env.DB.prepare(
      `SELECT * FROM versions WHERE song_id IN (${chunk.map(() => '?').join(',')}) ORDER BY created_at ASC`,
    )
      .bind(...chunk)
      .all<VersionRow>();
    for (const v of results) {
      const list = byS.get(v.song_id) ?? [];
      list.push(v);
      byS.set(v.song_id, list);
    }
    const { results: rels } = await env.DB.prepare(
      `SELECT ri.song_id, ri.release_id, r.kind, r.cover_key FROM release_items ri JOIN releases r ON r.id = ri.release_id
        WHERE ri.song_id IN (${chunk.map(() => '?').join(',')})`,
    )
      .bind(...chunk)
      .all<{ song_id: string; release_id: string; kind: string; cover_key: string | null }>();
    for (const r of rels) rel.set(r.song_id, r);
  }
  return songs.map((s) => {
    const r = rel.get(s.id);
    // Portada efectiva: la del álbum si la canción está en uno con portada; si no, la suya.
    const cover = r?.kind === 'album' && r.cover_key ? r.cover_key : s.cover_key;
    return {
    id: s.id,
    title: s.title,
    artist: s.artist,
    cover: coverRef(cover),
    releaseId: r?.release_id ?? null,
    activeVersionId: s.active_version_id,
    createdAt: s.created_at,
    versions: (byS.get(s.id) ?? []).map(versionDto),
    };
  });
}

export async function ownSong(ctx: Ctx, id: string): Promise<SongRow> {
  const user = requireUser(ctx);
  const song = await ctx.env.DB.prepare('SELECT * FROM songs WHERE id = ? AND user_id = ?').bind(id, user.id).first<SongRow>();
  if (!song) throw new HttpError(404, 'No encuentro esa canción. Puede que se haya borrado.');
  return song;
}

async function ownVersion(ctx: Ctx, id: string): Promise<VersionRow> {
  const user = requireUser(ctx);
  const v = await ctx.env.DB.prepare('SELECT * FROM versions WHERE id = ? AND user_id = ?').bind(id, user.id).first<VersionRow>();
  if (!v) throw new HttpError(404, 'No encuentro esa versión. Puede que se haya borrado.');
  return v;
}

export async function listSongs(ctx: Ctx): Promise<Response> {
  const user = requireUser(ctx);
  // Las propias y las de los lanzamientos que otros me han compartido (marcadas con `shared`).
  const { results } = await ctx.env.DB.prepare(
    `SELECT s.*, u.username AS owner_name FROM songs s JOIN users u ON u.id = s.user_id
      WHERE s.user_id = ? OR s.id IN (${SHARED_SONG_IDS})
      ORDER BY s.created_at DESC`,
  )
    .bind(user.id, user.id)
    .all<SongRow & { owner_name: string }>();
  const dtos = await songsWithVersions(ctx.env, results);
  return json({
    songs: dtos.map((d, i) => ({ ...d, shared: results[i].user_id !== user.id, owner: results[i].owner_name })),
  });
}

export async function patchSong(ctx: Ctx): Promise<Response> {
  const song = await ownSong(ctx, ctx.params.id);
  const body = await readJson<{ title?: unknown; artist?: unknown; activeVersionId?: unknown }>(ctx.request);
  const title = body.title !== undefined ? str(body.title, 'título', { min: 1, max: 200 }) : song.title;
  const artist = body.artist !== undefined ? str(body.artist, 'artista', { max: 200 }) : song.artist;
  let active = song.active_version_id;
  if (body.activeVersionId !== undefined) {
    const v = await ctx.env.DB.prepare('SELECT id FROM versions WHERE id = ? AND song_id = ?')
      .bind(String(body.activeVersionId), song.id)
      .first();
    if (!v) throw new HttpError(400, 'Esa versión no pertenece a esta canción.');
    active = String(body.activeVersionId);
  }
  await ctx.env.DB.prepare('UPDATE songs SET title = ?, artist = ?, active_version_id = ? WHERE id = ?')
    .bind(title, artist, active, song.id)
    .run();
  const [dto] = await songsWithVersions(ctx.env, [{ ...song, title, artist, active_version_id: active }]);
  return json({ song: dto });
}

/** Borra objetos de R2 y descuenta la cuota del usuario. */
async function removeVersions(env: Env, userId: string, versions: VersionRow[]): Promise<void> {
  if (versions.length === 0) return;
  const keys = versions.map((v) => v.r2_key);
  for (let i = 0; i < keys.length; i += 1000) await env.AUDIO.delete(keys.slice(i, i + 1000));
  const freed = versions.reduce((n, v) => n + v.size_bytes, 0);
  await env.DB.prepare('UPDATE users SET used_bytes = MAX(0, used_bytes - ?) WHERE id = ?').bind(freed, userId).run();
}

export async function deleteSong(ctx: Ctx): Promise<Response> {
  const song = await ownSong(ctx, ctx.params.id);
  const { results } = await ctx.env.DB.prepare('SELECT * FROM versions WHERE song_id = ?').bind(song.id).all<VersionRow>();
  await ctx.env.DB.batch([
    ctx.env.DB.prepare('DELETE FROM playlist_items WHERE song_id = ?').bind(song.id),
    ctx.env.DB.prepare('DELETE FROM release_items WHERE song_id = ?').bind(song.id),
    ctx.env.DB.prepare("DELETE FROM shares WHERE kind = 'song' AND target_id = ?").bind(song.id),
    ctx.env.DB.prepare('DELETE FROM versions WHERE song_id = ?').bind(song.id),
    ctx.env.DB.prepare('DELETE FROM songs WHERE id = ?').bind(song.id),
  ]);
  await removeVersions(ctx.env, song.user_id, results);
  await freeObjects(ctx.env, song.user_id, [song.cover_key], song.cover_bytes);
  return json({ ok: true });
}

export async function deleteVersion(ctx: Ctx): Promise<Response> {
  const v = await ownVersion(ctx, ctx.params.id);
  const { results: siblings } = await ctx.env.DB.prepare(
    'SELECT id FROM versions WHERE song_id = ? AND id != ? ORDER BY created_at DESC',
  )
    .bind(v.song_id, v.id)
    .all<{ id: string }>();
  if (siblings.length === 0) {
    throw new HttpError(409, 'Es la única versión de la canción. Si no la quieres, borra la canción entera.');
  }
  await ctx.env.DB.batch([
    ctx.env.DB.prepare('DELETE FROM versions WHERE id = ?').bind(v.id),
    ctx.env.DB.prepare('UPDATE songs SET active_version_id = ? WHERE id = ? AND active_version_id = ?').bind(
      siblings[0].id,
      v.song_id,
      v.id,
    ),
  ]);
  await removeVersions(ctx.env, v.user_id, [v]);
  return json({ ok: true });
}

export async function patchVersion(ctx: Ctx): Promise<Response> {
  const v = await ownVersion(ctx, ctx.params.id);
  const body = await readJson<{ label?: unknown }>(ctx.request);
  const label = str(body.label, 'etiqueta', { min: 1, max: 60 });
  await ctx.env.DB.prepare('UPDATE versions SET label = ? WHERE id = ?').bind(label, v.id).run();
  return json({ version: versionDto({ ...v, label }) });
}

/** Borra objetos sueltos (portadas) de R2 y devuelve su espacio a la cuota. */
export async function freeObjects(env: Env, userId: string, keys: (string | null)[], bytes: number): Promise<void> {
  const list = keys.filter((k): k is string => !!k);
  if (list.length) await env.AUDIO.delete(list);
  if (bytes > 0) await env.DB.prepare('UPDATE users SET used_bytes = MAX(0, used_bytes - ?) WHERE id = ?').bind(bytes, userId).run();
}

export { removeVersions };
