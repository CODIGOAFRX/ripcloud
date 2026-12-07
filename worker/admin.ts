import type { AdminUser } from '../shared/contract';
import { createUser, publicUser, validateCredentials } from './auth';
import type { UserRow } from './env';
import { HttpError, json, readJson, requireAdmin, type Ctx } from './http';
import { deleteObjects } from './storage';

export async function adminListUsers(ctx: Ctx): Promise<Response> {
  requireAdmin(ctx);
  const { results } = await ctx.env.DB.prepare(
    `SELECT u.id, u.username, u.role, u.quota_bytes, u.used_bytes, u.created_at,
            (SELECT COUNT(*) FROM songs s WHERE s.user_id = u.id) AS songs
       FROM users u ORDER BY u.created_at ASC`,
  ).all<UserRow & { songs: number }>();
  const users: AdminUser[] = results.map((u) => ({ ...publicUser(u), songs: u.songs, createdAt: u.created_at }));
  return json({ users });
}

export async function adminCreateUser(ctx: Ctx): Promise<Response> {
  requireAdmin(ctx);
  const body = await readJson<{ username?: unknown; password?: unknown; unlimited?: unknown }>(ctx.request);
  const { username, password } = validateCredentials(body);
  const user = await createUser(ctx.env, username, password, body.unlimited === true ? { quotaBytes: null } : {});
  return json({ user: publicUser(user) }, 201);
}

export async function adminPatchUser(ctx: Ctx): Promise<Response> {
  requireAdmin(ctx);
  const body = await readJson<{ quotaBytes?: unknown }>(ctx.request);
  if (!('quotaBytes' in body)) throw new HttpError(400, 'Indica la nueva cuota (o null para quitar el límite).');
  let quota: number | null = null;
  if (body.quotaBytes !== null) {
    quota = Number(body.quotaBytes);
    if (!Number.isInteger(quota) || quota < 0) throw new HttpError(400, 'La cuota debe ser un número de bytes positivo o null.');
  }
  const target = await ctx.env.DB.prepare('SELECT role FROM users WHERE id = ?').bind(ctx.params.id).first<{ role: string }>();
  if (!target) throw new HttpError(404, 'Ese usuario no existe.');
  await ctx.env.DB.prepare('UPDATE users SET quota_bytes = ? WHERE id = ?').bind(quota, ctx.params.id).run();
  return json({ ok: true, quotaBytes: quota });
}

export async function adminDeleteUser(ctx: Ctx): Promise<Response> {
  const admin = requireAdmin(ctx);
  const id = ctx.params.id;
  if (id === admin.id) throw new HttpError(400, 'No puedes borrar tu propia cuenta de administrador desde aquí.');
  const target = await ctx.env.DB.prepare('SELECT role FROM users WHERE id = ?').bind(id).first<{ role: string }>();
  if (!target) throw new HttpError(404, 'Ese usuario no existe.');
  if (target.role === 'demo') throw new HttpError(403, 'La cuenta demo está protegida: no se puede borrar.');
  const { results: objects } = await ctx.env.DB.prepare(
    `SELECT r2_key AS k FROM versions WHERE user_id = ?
     UNION ALL SELECT cover_key FROM songs WHERE user_id = ? AND cover_key IS NOT NULL
     UNION ALL SELECT cover_key FROM releases WHERE user_id = ? AND cover_key IS NOT NULL`,
  )
    .bind(id, id, id)
    .all<{ k: string }>();
  const { results: uploads } = await ctx.env.DB.prepare('SELECT r2_key, r2_upload_id FROM uploads WHERE user_id = ?')
    .bind(id)
    .all<{ r2_key: string; r2_upload_id: string }>();
  for (const up of uploads) {
    try {
      await ctx.env.AUDIO.resumeMultipartUpload(up.r2_key, up.r2_upload_id).abort();
    } catch {
      /* ya no existe */
    }
  }
  await deleteObjects(ctx.env, objects.map((o) => o.k));
  // Canciones, versiones, lanzamientos, enlaces, sesiones y subidas caen por las claves foráneas.
  await ctx.env.DB.prepare('DELETE FROM users WHERE id = ?').bind(id).run();
  return json({ ok: true });
}
