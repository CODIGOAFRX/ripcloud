import type { Library, Release, Share, Song, Version } from '../shared/contract';
import { releaseVisible, songVisible } from './access';
import { publicUser } from './auth';
import type { Env } from './env';
import { HttpError, inChunks, json, placeholders, readJson, requireUser, str, type Ctx } from './http';
import { deleteObjects, usage } from './storage';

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
  owner_name: string;
}

export interface ReleaseRow {
  id: string;
  user_id: string;
  title: string;
  kind: 'album' | 'singles';
  cover_key: string | null;
  cover_bytes: number;
  release_date: string | null;
  created_at: number;
  owner_name: string;
}

interface MembershipRow {
  song_id: string;
  release_id: string;
  kind: 'album' | 'singles';
  cover_key: string | null;
}

const SONG_COLUMNS = 's.*, u.username AS owner_name';
const MEMBERSHIP_SQL = `SELECT ri.song_id, ri.release_id, r.kind, r.cover_key
  FROM release_items ri JOIN releases r ON r.id = ri.release_id`;

export function coverRef(key: string | null | undefined): string | null {
  return key ? key.replace(/^covers\//, '') : null;
}

function versionDto(v: VersionRow): Version {
  let peaks: number[] | null = null;
  try {
    peaks = v.peaks ? JSON.parse(v.peaks) : null;
  } catch {
    peaks = null;
  }
  return { id: v.id, label: v.label, sizeBytes: v.size_bytes, mime: v.mime, durationS: v.duration_s, peaks, createdAt: v.created_at };
}

function buildSongs(songs: SongRow[], versions: VersionRow[], memberships: MembershipRow[], viewerId: string | null): Song[] {
  const bySong = new Map<string, VersionRow[]>();
  for (const v of versions) bySong.set(v.song_id, [...(bySong.get(v.song_id) ?? []), v]);
  const release = new Map(memberships.map((m) => [m.song_id, m]));
  return songs.map((s) => {
    const r = release.get(s.id);
    const cover = r?.kind === 'album' && r.cover_key ? r.cover_key : s.cover_key;
    return {
      id: s.id,
      title: s.title,
      artist: s.artist,
      cover: coverRef(cover),
      releaseId: r?.release_id ?? null,
      shared: viewerId !== null && s.user_id !== viewerId,
      owner: s.owner_name,
      activeVersionId: s.active_version_id,
      createdAt: s.created_at,
      versions: (bySong.get(s.id) ?? []).map(versionDto),
    };
  });
}

export async function songsByIds(env: Env, ids: string[]): Promise<Song[]> {
  const songs: SongRow[] = [];
  const versions: VersionRow[] = [];
  const memberships: MembershipRow[] = [];
  for (const chunk of inChunks(ids)) {
    const marks = placeholders(chunk.length);
    const [s, v, m] = await env.DB.batch([
      env.DB.prepare(`SELECT ${SONG_COLUMNS} FROM songs s JOIN users u ON u.id = s.user_id WHERE s.id IN (${marks})`).bind(...chunk),
      env.DB.prepare(`SELECT * FROM versions WHERE song_id IN (${marks}) ORDER BY created_at ASC`).bind(...chunk),
      env.DB.prepare(`${MEMBERSHIP_SQL} WHERE ri.song_id IN (${marks})`).bind(...chunk),
    ]);
    songs.push(...(s.results as SongRow[]));
    versions.push(...(v.results as VersionRow[]));
    memberships.push(...(m.results as MembershipRow[]));
  }
  const order = new Map(ids.map((id, i) => [id, i]));
  songs.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  return buildSongs(songs, versions, memberships, null);
}

export function releaseDto(r: ReleaseRow, songIds: string[], viewerId: string): Release {
  return {
    id: r.id,
    owner: r.owner_name,
    shared: r.user_id !== viewerId,
    title: r.title,
    kind: r.kind,
    cover: coverRef(r.cover_key),
    releaseDate: r.release_date,
    createdAt: r.created_at,
    songIds,
  };
}

/**
 * GET /library: usuario, canciones, lanzamientos y enlaces en una sola ida a la base de datos.
 * Sin sesión devuelve `user: null` (la app enseña el acceso).
 */
export async function getLibrary(ctx: Ctx): Promise<Response> {
  const user = ctx.user;
  if (!user) return json({ user: null, songs: [], releases: [], shares: [] } satisfies Library);
  const db = ctx.env.DB;
  const both = [user.id, user.id];
  const [songs, versions, memberships, releases, items, shares] = await db.batch([
    db.prepare(`SELECT ${SONG_COLUMNS} FROM songs s JOIN users u ON u.id = s.user_id WHERE ${songVisible('s')} ORDER BY s.created_at DESC`).bind(...both),
    db.prepare(`SELECT v.* FROM versions v JOIN songs s ON s.id = v.song_id WHERE ${songVisible('s')} ORDER BY v.created_at ASC`).bind(...both),
    db.prepare(`${MEMBERSHIP_SQL} JOIN songs s ON s.id = ri.song_id WHERE ${songVisible('s')}`).bind(...both),
    db.prepare(`SELECT r.*, u.username AS owner_name FROM releases r JOIN users u ON u.id = r.user_id WHERE ${releaseVisible('r')} ORDER BY r.created_at DESC`).bind(...both),
    db.prepare(`SELECT ri.release_id, ri.song_id FROM release_items ri JOIN releases r ON r.id = ri.release_id WHERE ${releaseVisible('r')} ORDER BY ri.position ASC`).bind(...both),
    db.prepare(
      `SELECT s.token, s.kind, s.target_id, s.created_at, COALESCE(so.title, re.title, '') AS name
         FROM shares s
         LEFT JOIN songs so ON s.kind = 'song' AND so.id = s.target_id
         LEFT JOIN releases re ON s.kind = 'release' AND re.id = s.target_id
        WHERE s.user_id = ? ORDER BY s.created_at DESC`,
    ).bind(user.id),
  ]);
  const byRelease = new Map<string, string[]>();
  for (const it of items.results as { release_id: string; song_id: string }[]) {
    byRelease.set(it.release_id, [...(byRelease.get(it.release_id) ?? []), it.song_id]);
  }
  const library: Library = {
    user: publicUser(user),
    songs: buildSongs(songs.results as SongRow[], versions.results as VersionRow[], memberships.results as MembershipRow[], user.id),
    releases: (releases.results as ReleaseRow[]).map((r) => releaseDto(r, byRelease.get(r.id) ?? [], user.id)),
    shares: (shares.results as { token: string; kind: Share['kind']; target_id: string; created_at: number; name: string }[]).map((s) => ({
      token: s.token,
      kind: s.kind,
      targetId: s.target_id,
      name: s.name,
      createdAt: s.created_at,
    })),
  };
  return json(library);
}

export async function ownSong(ctx: Ctx, id: string): Promise<Omit<SongRow, 'owner_name'>> {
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
  return json({ ok: true });
}

/** Borra la canción: sus versiones y su sitio en lanzamientos caen por las claves foráneas. */
export async function deleteSong(ctx: Ctx): Promise<Response> {
  const song = await ownSong(ctx, ctx.params.id);
  const { results } = await ctx.env.DB.prepare('SELECT r2_key, size_bytes FROM versions WHERE song_id = ?')
    .bind(song.id)
    .all<{ r2_key: string; size_bytes: number }>();
  const freed = results.reduce((n, v) => n + v.size_bytes, song.cover_bytes);
  await ctx.env.DB.batch([
    ctx.env.DB.prepare("DELETE FROM shares WHERE kind = 'song' AND target_id = ?").bind(song.id),
    ctx.env.DB.prepare('DELETE FROM songs WHERE id = ?').bind(song.id),
    usage(ctx.env, song.user_id, -freed),
  ]);
  await deleteObjects(ctx.env, [...results.map((v) => v.r2_key), song.cover_key]);
  return json({ ok: true });
}

export async function deleteVersion(ctx: Ctx): Promise<Response> {
  const v = await ownVersion(ctx, ctx.params.id);
  const sibling = await ctx.env.DB.prepare('SELECT id FROM versions WHERE song_id = ? AND id != ? ORDER BY created_at DESC')
    .bind(v.song_id, v.id)
    .first<{ id: string }>();
  if (!sibling) throw new HttpError(409, 'Es la única versión de la canción. Si no la quieres, borra la canción entera.');
  await ctx.env.DB.batch([
    ctx.env.DB.prepare('DELETE FROM versions WHERE id = ?').bind(v.id),
    ctx.env.DB.prepare('UPDATE songs SET active_version_id = ? WHERE id = ? AND active_version_id = ?').bind(sibling.id, v.song_id, v.id),
    usage(ctx.env, v.user_id, -v.size_bytes),
  ]);
  await deleteObjects(ctx.env, [v.r2_key]);
  return json({ ok: true });
}

export async function patchVersion(ctx: Ctx): Promise<Response> {
  const v = await ownVersion(ctx, ctx.params.id);
  const body = await readJson<{ label?: unknown }>(ctx.request);
  const label = str(body.label, 'etiqueta', { min: 1, max: 60 });
  await ctx.env.DB.prepare('UPDATE versions SET label = ? WHERE id = ?').bind(label, v.id).run();
  return json({ ok: true });
}
