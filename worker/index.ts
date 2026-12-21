import { API, BASE, parseSharePath } from '../shared/contract';
import { adminCreateUser, adminDeleteUser, adminListUsers, adminPatchUser } from './admin';
import { loadSessionUser, login, logout, register } from './auth';
import { deleteReleaseCover, deleteSongCover, getCover, putReleaseCover, putSongCover } from './covers';
import type { Env } from './env';
import { HttpError, json, Router, type Ctx } from './http';
import { deleteSong, deleteVersion, getLibrary, patchSong, patchVersion } from './library';
import { addMember, createRelease, deleteRelease, listMembers, patchRelease, putReleaseItems, removeMember } from './releases';
import { createShare, deleteShare, publicCover, publicShare, publicStream, renderSharePage } from './shares';
import { streamVersion } from './stream';
import { abortUpload, completeUpload, startUpload, uploadPart } from './uploads';

const router = new Router()
  .on('POST', '/auth/register', register)
  .on('POST', '/auth/login', login)
  .on('POST', '/auth/logout', logout)
  .on('GET', '/library', getLibrary)
  .on('PATCH', '/songs/:id', patchSong)
  .on('DELETE', '/songs/:id', deleteSong)
  .on('PUT', '/songs/:id/cover', putSongCover)
  .on('DELETE', '/songs/:id/cover', deleteSongCover)
  .on('POST', '/releases', createRelease)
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
  .on('POST', '/shares', createShare)
  .on('DELETE', '/shares/:token', deleteShare)
  .on('GET', '/public/:token', publicShare)
  .on('GET', '/public/:token/stream/:versionId', publicStream)
  .on('HEAD', '/public/:token/stream/:versionId', publicStream)
  .on('GET', '/public/:token/covers/:user/:file', publicCover)
  .on('HEAD', '/public/:token/covers/:user/:file', publicCover)
  .on('GET', '/admin/users', adminListUsers)
  .on('POST', '/admin/users', adminCreateUser)
  .on('PATCH', '/admin/users/:id', adminPatchUser)
  .on('DELETE', '/admin/users/:id', adminDeleteUser);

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
  return found.handler(ctx);
}

export default {
  async fetch(request: Request, env: Env, exec: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === API || url.pathname.startsWith(`${API}/`)) {
      try {
        return await handleApi(request, env, url, exec);
      } catch (err) {
        if (err instanceof HttpError) return json({ error: err.message }, err.status);
        console.error(err);
        return json({ error: 'Algo ha fallado en el servidor. Vuelve a intentarlo en un momento.' }, 500);
      }
    }
    const shareToken = parseSharePath(url.pathname);
    if (shareToken && (request.method === 'GET' || request.method === 'HEAD')) {
      return renderSharePage(request, env, url, shareToken);
    }
    // Fuera del prefijo no hay nada: en workers.dev o en local se redirige a la app.
    if (!url.pathname.startsWith(BASE)) {
      return Response.redirect(`${url.origin}${BASE}/`, 302);
    }
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
