// Enlaces públicos: una canción o un lanzamiento que se escucha sin cuenta.
import { API, BASE, sharePath, type PublicShare, type ReleaseKind, type ShareKind } from '../shared/contract';
import { serveCover } from './covers';
import type { Env } from './env';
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

interface ShareContents {
  name: string;
  songIds: string[];
  cover: string | null;
  releaseKind: ReleaseKind | null;
  releaseDate: string | null;
}

const TABLE: Record<ShareKind, string> = { song: 'songs', release: 'releases' };

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) return '';
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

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

async function findShareContents(env: Env, share: ShareRow): Promise<ShareContents | null> {
  if (share.kind === 'song') {
    const song = await env.DB.prepare('SELECT title FROM songs WHERE id = ? AND user_id = ?')
      .bind(share.target_id, share.user_id)
      .first<{ title: string }>();
    if (!song) return null;
    return { name: song.title, songIds: [share.target_id], cover: null, releaseKind: null, releaseDate: null };
  }
  const rel = await env.DB.prepare('SELECT title, kind, cover_key, release_date FROM releases WHERE id = ? AND user_id = ?')
    .bind(share.target_id, share.user_id)
    .first<{ title: string; kind: ReleaseKind; cover_key: string | null; release_date: string | null }>();
  if (!rel) return null;
  const { results } = await env.DB.prepare('SELECT song_id FROM release_items WHERE release_id = ? ORDER BY position ASC')
    .bind(share.target_id)
    .all<{ song_id: string }>();
  return { name: rel.title, songIds: results.map((r) => r.song_id), cover: rel.cover_key, releaseKind: rel.kind, releaseDate: rel.release_date };
}

async function shareContents(ctx: Ctx, share: ShareRow): Promise<ShareContents> {
  const contents = await findShareContents(ctx.env, share);
  if (!contents) {
    throw new HttpError(404, share.kind === 'song' ? 'La canción de este enlace ya no existe.' : 'El lanzamiento de este enlace ya no existe.');
  }
  return contents;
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
  return serveCover(ctx.env, `covers/${ref}`, { isPublic: true, head: ctx.request.method === 'HEAD' });
}

/** Sirve la SPA con metadatos Open Graph / Twitter Card del enlace público para vistas previas. */
export async function renderSharePage(request: Request, env: Env, url: URL, token: string): Promise<Response> {
  let assetRes = await env.ASSETS.fetch(new Request(new URL(`${BASE}/`, url.origin), { method: 'GET' }));
  if (assetRes.status >= 300 && assetRes.status < 400) {
    const loc = assetRes.headers.get('location');
    if (loc) {
      await assetRes.body?.cancel();
      assetRes = await env.ASSETS.fetch(new Request(new URL(loc, url.origin), { method: 'GET' }));
    }
  }

  const share = await env.DB.prepare('SELECT * FROM shares WHERE token = ?').bind(token).first<ShareRow>();
  const contents = share ? await findShareContents(env, share) : null;

  let status = 404;
  let pageTitle = 'Enlace no disponible · RIPCLOUD';
  let description = 'Este enlace no existe o su dueño lo ha retirado.';
  let extraHeadTags = '<meta name="robots" content="noindex" />';

  if (share && contents) {
    const ownerRow = await env.DB.prepare('SELECT username FROM users WHERE id = ?').bind(share.user_id).first<{ username: string }>();
    const owner = ownerRow?.username ?? '';
    const songs = await songsByIds(env, contents.songIds);
    const canonicalUrl = `${url.origin}${sharePath(share.token, contents.name)}`;
    let ogTitle: string;
    let ogType: string;
    let cover: string | null;

    if (share.kind === 'song') {
      const song = songs[0];
      const titleLine = song?.artist ? `${contents.name} — ${song.artist}` : contents.name;
      pageTitle = `${titleLine} · RIPCLOUD`;
      ogTitle = pageTitle;
      ogType = 'music.song';
      const active = song?.versions.find((v) => v.id === song.activeVersionId) ?? song?.versions.at(-1);
      const dur = formatDuration(active?.durationS);
      const versionsPart = song && song.versions.length > 1 ? `${song.versions.length} versiones` : '';
      const ownerPart = owner ? `Compartida por ${owner}` : 'Escúchala en streaming en RIPCLOUD';
      description = ['Canción', versionsPart, dur, ownerPart].filter(Boolean).join(' · ');
      cover = song?.cover ?? null;
    } else {
      pageTitle = `${contents.name} · RIPCLOUD`;
      ogTitle = pageTitle;
      ogType = 'music.album';
      const kindLabel = contents.releaseKind === 'album' ? 'Álbum' : 'Singles';
      const countLabel = songs.length === 1 ? '1 canción' : `${songs.length} canciones`;
      const total = songs.reduce((n, s) => {
        const active = s.versions.find((v) => v.id === s.activeVersionId) ?? s.versions.at(-1);
        return n + (active?.durationS ?? 0);
      }, 0);
      const totalDur = formatDuration(total);
      const ownerPart = owner ? `Compartido por ${owner}` : 'Escúchalo en streaming en RIPCLOUD';
      description = [kindLabel, countLabel, totalDur, ownerPart].filter(Boolean).join(' · ');
      cover = coverRef(contents.cover) ?? songs.find((s) => s.cover)?.cover ?? null;
    }

    const imageIsIcon = !cover;
    const imageUrl = cover
      ? `${url.origin}${API}/public/${encodeURIComponent(share.token)}/covers/${cover}`
      : `${url.origin}${BASE}/icons/icon-512.png`;
    const imageAlt = cover ? `Portada de ${contents.name}` : 'RIPCLOUD';

    status = 200;
    const tags = [
      `<link rel="canonical" href="${escapeHtml(canonicalUrl)}" />`,
      '<meta property="og:site_name" content="RIPCLOUD" />',
      '<meta property="og:locale" content="es_ES" />',
      `<meta property="og:type" content="${escapeHtml(ogType)}" />`,
      `<meta property="og:title" content="${escapeHtml(ogTitle)}" />`,
      `<meta property="og:description" content="${escapeHtml(description)}" />`,
      `<meta property="og:url" content="${escapeHtml(canonicalUrl)}" />`,
      `<meta property="og:image" content="${escapeHtml(imageUrl)}" />`,
      `<meta property="og:image:alt" content="${escapeHtml(imageAlt)}" />`,
    ];
    if (imageIsIcon) {
      tags.push(
        '<meta property="og:image:type" content="image/png" />',
        '<meta property="og:image:width" content="512" />',
        '<meta property="og:image:height" content="512" />',
      );
    }
    tags.push(
      '<meta name="twitter:card" content="summary" />',
      `<meta name="twitter:title" content="${escapeHtml(ogTitle)}" />`,
      `<meta name="twitter:description" content="${escapeHtml(description)}" />`,
      `<meta name="twitter:image" content="${escapeHtml(imageUrl)}" />`,
    );
    extraHeadTags = tags.join('\n    ');
  }

  const headers = new Headers(assetRes.headers);
  headers.delete('content-length');
  headers.delete('etag');
  headers.set('content-type', 'text/html; charset=utf-8');
  headers.set('cache-control', 'no-cache');

  if (request.method === 'HEAD') {
    await assetRes.body?.cancel();
    return new Response(null, { status, headers });
  }

  const rewriter = new HTMLRewriter()
    .on('title', {
      element(el) {
        el.setInnerContent(pageTitle);
      },
    })
    .on('meta[name="description"]', {
      element(el) {
        el.setAttribute('content', description);
      },
    })
    .on('head', {
      element(el) {
        el.append(extraHeadTags, { html: true });
      },
    });

  return rewriter.transform(new Response(assetRes.body, { status, headers }));
}
