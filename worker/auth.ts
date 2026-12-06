import { DEFAULT_QUOTA_BYTES, SESSION_DAYS, type Env, type UserRow } from './env';
import { HttpError, json, newId, now, readJson, type Ctx } from './http';

const ITERATIONS = 100_000; // máximo que admite PBKDF2 en Workers
const COOKIE = 'rc_session';
const USERNAME_RE = /^[a-z0-9_.-]{3,32}$/;
const RATE_LIMIT_PER_MINUTE = 10;

const enc = new TextEncoder();

export function toHex(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function fromHex(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export async function hashPassword(password: string, saltHex?: string): Promise<{ hash: string; salt: string }> {
  const salt = saltHex ? fromHex(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS },
    key,
    256,
  );
  return { hash: toHex(bits), salt: toHex(salt) };
}

/** Comparación en tiempo constante (no se corta en el primer byte distinto). */
export function safeEqual(a: string, b: string): boolean {
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  const len = Math.max(x.length, y.length);
  for (let i = 0; i < len; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

async function sha256Hex(text: string): Promise<string> {
  return toHex(await crypto.subtle.digest('SHA-256', enc.encode(text)));
}

function cookieHeader(url: URL, value: string, maxAge: number): string {
  const parts = [`${COOKIE}=${value}`, 'Path=/proyecto/ripcloud', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAge}`];
  // En producción siempre es HTTPS; en local (http://localhost) la cookie Secure no viajaría con curl.
  if (url.protocol === 'https:') parts.push('Secure');
  return parts.join('; ');
}

function readCookie(request: Request): string | null {
  const header = request.headers.get('cookie');
  if (!header) return null;
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === COOKIE) return v.join('=');
  }
  return null;
}

export async function loadSessionUser(request: Request, env: Env): Promise<UserRow | null> {
  const token = readCookie(request);
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  return env.DB.prepare(
    `SELECT u.id, u.username, u.role, u.quota_bytes, u.used_bytes, u.created_at
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ? AND s.expires_at > ?`,
  )
    .bind(tokenHash, now())
    .first<UserRow>();
}

async function createSession(env: Env, url: URL, userId: string): Promise<string> {
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const token = btoa(String.fromCharCode(...raw)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const maxAge = SESSION_DAYS * 24 * 3600;
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now()),
    env.DB.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').bind(
      await sha256Hex(token),
      userId,
      now() + maxAge * 1000,
    ),
  ]);
  return cookieHeader(url, token, maxAge);
}

function clientIp(request: Request): string {
  return request.headers.get('cf-connecting-ip') ?? 'local';
}

/** Cuenta un intento y lanza 429 si la IP supera el límite en el minuto actual. */
async function rateLimit(env: Env, request: Request): Promise<void> {
  const bucket = Math.floor(now() / 60_000);
  const row = await env.DB.prepare(
    `INSERT INTO rate_limits (ip, bucket, count) VALUES (?, ?, 1)
     ON CONFLICT (ip, bucket) DO UPDATE SET count = count + 1
     RETURNING count`,
  )
    .bind(clientIp(request), bucket)
    .first<{ count: number }>();
  if (Math.random() < 0.05) {
    await env.DB.prepare('DELETE FROM rate_limits WHERE bucket < ?').bind(bucket - 5).run();
  }
  if (row && row.count > RATE_LIMIT_PER_MINUTE) {
    throw new HttpError(429, 'Demasiados intentos seguidos. Espera un minuto y vuelve a probar.');
  }
}

export function publicUser(user: UserRow) {
  return {
    id: user.id,
    username: user.username,
    role: user.role,
    quotaBytes: user.quota_bytes,
    usedBytes: user.used_bytes,
  };
}

export function validateCredentials(body: { username?: unknown; password?: unknown }): { username: string; password: string } {
  const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!USERNAME_RE.test(username)) {
    throw new HttpError(400, 'El usuario debe tener entre 3 y 32 caracteres: letras minúsculas, números, punto, guion o guion bajo.');
  }
  if (password.length < 8) throw new HttpError(400, 'La contraseña debe tener al menos 8 caracteres.');
  if (password.length > 256) throw new HttpError(400, 'La contraseña es demasiado larga.');
  return { username, password };
}

export async function createUser(
  env: Env,
  username: string,
  password: string,
  opts: { role?: 'user' | 'admin'; quotaBytes?: number | null } = {},
): Promise<UserRow> {
  const exists = await env.DB.prepare('SELECT 1 FROM users WHERE username = ?').bind(username).first();
  if (exists) throw new HttpError(409, 'Ese nombre de usuario ya existe. Elige otro.');
  const { hash, salt } = await hashPassword(password);
  const user: UserRow = {
    id: newId(),
    username,
    role: opts.role ?? 'user',
    quota_bytes: opts.quotaBytes === undefined ? DEFAULT_QUOTA_BYTES : opts.quotaBytes,
    used_bytes: 0,
    created_at: now(),
  };
  await env.DB.prepare(
    'INSERT INTO users (id, username, pass_hash, pass_salt, role, quota_bytes, used_bytes, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)',
  )
    .bind(user.id, username, hash, salt, user.role, user.quota_bytes, user.created_at)
    .run();
  return user;
}

export async function register(ctx: Ctx): Promise<Response> {
  await rateLimit(ctx.env, ctx.request);
  const { username, password } = validateCredentials(await readJson(ctx.request));
  const user = await createUser(ctx.env, username, password);
  const cookie = await createSession(ctx.env, ctx.url, user.id);
  return json({ user: publicUser(user) }, 201, { 'set-cookie': cookie });
}

export async function login(ctx: Ctx): Promise<Response> {
  await rateLimit(ctx.env, ctx.request);
  const body = await readJson<{ username?: unknown; password?: unknown }>(ctx.request);
  const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const row = await ctx.env.DB.prepare(
    'SELECT id, username, role, quota_bytes, used_bytes, created_at, pass_hash, pass_salt FROM users WHERE username = ?',
  )
    .bind(username)
    .first<UserRow & { pass_hash: string; pass_salt: string }>();
  // Se calcula el hash aunque el usuario no exista, para no delatarlo por el tiempo de respuesta.
  const { hash } = await hashPassword(password, row?.pass_salt ?? '00000000000000000000000000000000');
  if (!row || !safeEqual(hash, row.pass_hash)) {
    throw new HttpError(401, 'Usuario o contraseña incorrectos.');
  }
  const { pass_hash: _h, pass_salt: _s, ...user } = row;
  const cookie = await createSession(ctx.env, ctx.url, user.id);
  return json({ user: publicUser(user) }, 200, { 'set-cookie': cookie });
}

export async function logout(ctx: Ctx): Promise<Response> {
  const token = readCookie(ctx.request);
  if (token) {
    await ctx.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256Hex(token)).run();
  }
  return json({ ok: true }, 200, { 'set-cookie': cookieHeader(ctx.url, '', 0) });
}

export async function me(ctx: Ctx): Promise<Response> {
  // Sin sesión no es un error: la app pregunta al arrancar y decide si muestra el acceso.
  return json({ user: ctx.user ? publicUser(ctx.user) : null });
}
