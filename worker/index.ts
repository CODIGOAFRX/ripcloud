import { adminCreateUser, adminDeleteUser, adminListUsers, adminPatchUser } from './admin';
import { loadSessionUser, login, logout, me, register } from './auth';
import { API, BASE, type Env } from './env';
import { errorResponse, HttpError, Router, type Ctx } from './http';
import { deleteSong, deleteVersion, listSongs, patchSong, patchVersion } from './library';
import { createPlaylist, deletePlaylist, listPlaylists, patchPlaylist, putPlaylistItems } from './playlists';
import { getCover } from './covers';
import {
  createRelease,
  deleteRelease,
  deleteReleaseCover,
  deleteSongCover,
  addMember,
  getRelease,
  listMembers,
  listReleases,
  removeMember,
  patchRelease,
  putReleaseCover,
  putReleaseItems,
  putSongCover,
} from './releases';
import { createShare, deleteShare, listShares, publicCover, publicShare, publicStream } from './shares';
import { streamVersion } from './stream';
import { abortUpload, completeUpload, startUpload, sweepStaleUploads, uploadPart } from './uploads';

const router = new Router()
  .on('POST', '/auth/register', register)
  .on('POST', '/auth/login', login)
  .on('POST', '/auth/logout', logout)
  .on('GET', '/me', me)
  .on('GET', '/songs', listSongs)
  .on('PATCH', '/songs/:id', patchSong)
  .on('DELETE', '/songs/:id', deleteSong)
  .on('PUT', '/songs/:id/cover', putSongCover)
  .on('DELETE', '/songs/:id/cover', deleteSongCover)
  .on('GET', '/releases', listReleases)
  .on('POST', '/releases', createRelease)
  .on('GET', '/releases/:id', getRelease)
  .on('PATCH', '/releases/:id', patchRelease)
  .on('DELETE', '/releases/:id', deleteRelease)
  .on('PUT', '/releases/:id/items', putReleaseItems)
  .on('PUT', '/releases/:id/cover', putReleaseCover)
  .on('DELETE', '/releases/:id/cover', deleteReleaseCover)
  .on('GET', '/releases/:id/members', listMembers)
  .on('POST', '/releases/:id/members', addMember)
  .on('DELETE', '/releases/:id/members/:userId', removeMember)
  .on('GET', '/covers/:user/:file', getCover)
  .on('PATCH', '/versions/:id', patchVersion)
  .on('DELETE', '/versions/:id', deleteVersion)
  .on('GET', '/versions/:id/stream', streamVersion)
  .on('HEAD', '/versions/:id/stream', streamVersion)
  .on('POST', '/uploads', startUpload)
  .on('PUT', '/uploads/:id/parts/:n', uploadPart)
  .on('POST', '/uploads/:id/complete', completeUpload)
  .on('DELETE', '/uploads/:id', abortUpload)
  .on('GET', '/playlists', listPlaylists)
  .on('POST', '/playlists', createPlaylist)
  .on('PATCH', '/playlists/:id', patchPlaylist)
  .on('DELETE', '/playlists/:id', deletePlaylist)
  .on('PUT', '/playlists/:id/items', putPlaylistItems)
  .on('GET', '/shares', listShares)
  .on('POST', '/shares', createShare)
  .on('DELETE', '/shares/:token', deleteShare)
  .on('GET', '/public/:token', publicShare)
  .on('GET', '/public/:token/stream/:versionId', publicStream)
  .on('HEAD', '/public/:token/stream/:versionId', publicStream)
  .on('GET', '/public/:token/covers/:user/:file', publicCover)
  .on('GET', '/admin/users', adminListUsers)
  .on('POST', '/admin/users', adminCreateUser)
  .on('PATCH', '/admin/users/:id', adminPatchUser)
  .on('DELETE', '/admin/users/:id', adminDeleteUser);

/** Rutas que la cuenta demo puede usar aunque no sean GET. */
const DEMO_ALLOWED = new Set(['POST /auth/login', 'POST /auth/logout', 'POST /auth/register']);
const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

async function handleApi(request: Request, env: Env, url: URL, exec: ExecutionContext): Promise<Response> {
  const path = url.pathname.slice(API.length) || '/';
  const method = request.method;

  // Defensa CSRF: además de SameSite=Lax, las escrituras deben venir del mismo origen.
  if (!SAFE.has(method)) {
    const origin = request.headers.get('origin');
    if (origin && origin !== url.origin) throw new HttpError(403, 'Petición rechazada: origen no permitido.');
  }

  const found = router.match(method, path);
  if (found === null) throw new HttpError(404, 'Esa dirección de la API no existe.');
  if (found === 'method') throw new HttpError(405, 'Método no permitido en esta dirección.');

  const user = await loadSessionUser(request, env);
  if (user?.role === 'demo' && !SAFE.has(method) && !DEMO_ALLOWED.has(`${method} ${path}`)) {
    throw new HttpError(403, 'La cuenta demo es de solo lectura: puedes escuchar y curiosear, pero no subir, cambiar ni borrar. Crea tu propia cuenta para probarlo todo.');
  }

  const ctx: Ctx = { request, env, url, params: found.params, user, waitUntil: (p) => exec.waitUntil(p) };
  if (method === 'POST' && path === '/uploads') exec.waitUntil(sweepStaleUploads(env).catch(() => undefined));
  return found.handler(ctx);
}

export default {
  async fetch(request: Request, env: Env, exec: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === API || url.pathname.startsWith(`${API}/`)) {
      try {
        return await handleApi(request, env, url, exec);
      } catch (err) {
        if (err instanceof HttpError) return errorResponse(err.status, err.message);
        console.error(err);
        return errorResponse(500, 'Algo ha fallado en el servidor. Vuelve a intentarlo en un momento.');
      }
    }
    // Fuera del prefijo no hay nada: en workers.dev o en local se redirige a la app.
    if (!url.pathname.startsWith(BASE)) {
      return Response.redirect(`${url.origin}${BASE}/`, 302);
    }
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
