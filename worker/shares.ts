import { HttpError, json, now, readJson, requireUser, type Ctx } from './http';
import { serveCover } from './covers';
import { coverRef, songsWithVersions, type SongRow, type VersionRow } from './library';
import { streamObject } from './stream';

interface ShareRow {
  token: string;
  user_id: string;
  kind: 'song' | 'playlist' | 'release';
  target_id: string;
  created_at: number;
}

function newToken(): string {
  const raw = crypto.getRandomValues(new Uint8Array(12));
  return btoa(String.fromCharCode(...raw)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function createShare(ctx: Ctx): Promise<Response> {
  const user = requireUser(ctx);
  const body = await readJson<{ kind?: unknown; targetId?: unknown }>(ctx.request);
  const kind = body.kind === 'song' || body.kind === 'playlist' || body.kind === 'release' ? body.kind : null;
  if (!kind) throw new HttpError(400, 'Solo se pueden compartir canciones, playlists o lanzamientos.');
  const targetId = String(body.targetId ?? '');
  const table = kind === 'song' ? 'songs' : kind === 'playlist' ? 'playlists' : 'releases';
  const owned = await ctx.env.DB.prepare(`SELECT 1 FROM ${table} WHERE id = ? AND user_id = ?`).bind(targetId, user.id).first();
  if (!owned) throw new HttpError(404, 'No encuentro lo que quieres compartir.');
  const existing = await ctx.env.DB.prepare('SELECT token FROM shares WHERE user_id = ? AND kind = ? AND target_id = ?')
    .bind(user.id, kind, targetId)
    .first<{ token: string }>();
  if (existing) return json({ token: existing.token });
  const token = newToken();
  await ctx.env.DB.prepare('INSERT INTO shares (token, user_id, kind, target_id, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(token, user.id, kind, targetId, now())
    .run();
  return json({ token }, 201);
}

export async function listShares(ctx: Ctx): Promise<Response> {
  const user = requireUser(ctx);
  const { results } = await ctx.env.DB.prepare(
    `SELECT s.token, s.kind, s.target_id, s.created_at,
            COALESCE(so.title, pl.name, re.title) AS name
       FROM shares s
       LEFT JOIN songs so ON s.kind = 'song' AND so.id = s.target_id
       LEFT JOIN playlists pl ON s.kind = 'playlist' AND pl.id = s.target_id
       LEFT JOIN releases re ON s.kind = 'release' AND re.id = s.target_id
      WHERE s.user_id = ? ORDER BY s.created_at DESC`,
  )
    .bind(user.id)
    .all<{ token: string; kind: string; target_id: string; created_at: number; name: string | null }>();
  return json({
    shares: results.map((s) => ({ token: s.token, kind: s.kind, targetId: s.target_id, name: s.name ?? '', createdAt: s.created_at })),
  });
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

async function sharedSongs(
  ctx: Ctx,
  share: ShareRow,
): Promise<{ name: string; songs: SongRow[]; cover?: string | null; releaseKind?: string; releaseDate?: string | null }> {
  if (share.kind === 'song') {
    const song = await ctx.env.DB.prepare('SELECT * FROM songs WHERE id = ? AND user_id = ?')
      .bind(share.target_id, share.user_id)
      .first<SongRow>();
    if (!song) throw new HttpError(404, 'La canción de este enlace ya no existe.');
    return { name: song.title, songs: [song] };
  }
  if (share.kind === 'release') {
    const rel = await ctx.env.DB.prepare('SELECT title, kind, cover_key, release_date FROM releases WHERE id = ? AND user_id = ?')
      .bind(share.target_id, share.user_id)
      .first<{ title: string; kind: string; cover_key: string | null; release_date: string | null }>();
    if (!rel) throw new HttpError(404, 'El lanzamiento de este enlace ya no existe.');
    const { results } = await ctx.env.DB.prepare(
      `SELECT s.* FROM release_items ri JOIN songs s ON s.id = ri.song_id
        WHERE ri.release_id = ? ORDER BY ri.position ASC`,
    )
      .bind(share.target_id)
      .all<SongRow>();
    return { name: rel.title, songs: results, cover: rel.cover_key, releaseKind: rel.kind, releaseDate: rel.release_date };
  }
  const list = await ctx.env.DB.prepare('SELECT name FROM playlists WHERE id = ? AND user_id = ?')
    .bind(share.target_id, share.user_id)
    .first<{ name: string }>();
  if (!list) throw new HttpError(404, 'La playlist de este enlace ya no existe.');
  const { results } = await ctx.env.DB.prepare(
    `SELECT s.* FROM playlist_items pi JOIN songs s ON s.id = pi.song_id
      WHERE pi.playlist_id = ? ORDER BY pi.position ASC`,
  )
    .bind(share.target_id)
    .all<SongRow>();
  return { name: list.name, songs: results };
}

export async function publicShare(ctx: Ctx): Promise<Response> {
  const share = await loadShare(ctx);
  const { name, songs, cover, releaseKind, releaseDate } = await sharedSongs(ctx, share);
  const owner = await ctx.env.DB.prepare('SELECT username FROM users WHERE id = ?').bind(share.user_id).first<{ username: string }>();
  return json({
    kind: share.kind,
    name,
    owner: owner?.username ?? '',
    cover: coverRef(cover),
    releaseKind: releaseKind ?? null,
    releaseDate: releaseDate ?? null,
    songs: await songsWithVersions(ctx.env, songs),
  });
}

export async function publicStream(ctx: Ctx): Promise<Response> {
  const share = await loadShare(ctx);
  // En una playlist puede haber canciones de lanzamientos compartidos con su dueño:
  // ahí basta con que la canción esté en la playlist (y al dejar de ser miembro se quitan).
  const v =
    share.kind === 'playlist'
      ? await ctx.env.DB.prepare('SELECT * FROM versions WHERE id = ?').bind(ctx.params.versionId).first<VersionRow>()
      : await ctx.env.DB.prepare('SELECT * FROM versions WHERE id = ? AND user_id = ?')
          .bind(ctx.params.versionId, share.user_id)
          .first<VersionRow>();
  if (!v) throw new HttpError(404, 'Esa versión no forma parte del enlace.');
  const allowed =
    share.kind === 'song'
      ? v.song_id === share.target_id
      : !!(await ctx.env.DB.prepare(
          share.kind === 'playlist'
            ? 'SELECT 1 FROM playlist_items WHERE playlist_id = ? AND song_id = ?'
            : 'SELECT 1 FROM release_items WHERE release_id = ? AND song_id = ?',
        )
          .bind(share.target_id, v.song_id)
          .first());
  if (!allowed) throw new HttpError(404, 'Esa versión no forma parte del enlace.');
  return streamObject(ctx.env, ctx.request, v);
}

/** Portadas de lo compartido: solo las que aparecen en el propio enlace. */
export async function publicCover(ctx: Ctx): Promise<Response> {
  const share = await loadShare(ctx);
  const ref = `${ctx.params.user}/${ctx.params.file}`;
  if (share.kind !== 'playlist' && ctx.params.user !== share.user_id) throw new HttpError(404, 'Esa portada no forma parte del enlace.');
  const { songs, cover } = await sharedSongs(ctx, share);
  const refs = new Set((await songsWithVersions(ctx.env, songs)).map((s) => s.cover));
  if (coverRef(cover) !== ref && !refs.has(ref)) throw new HttpError(404, 'Esa portada no forma parte del enlace.');
  return serveCover(ctx.env, `covers/${ref}`);
}
