import type { Env, UserRow } from './env';

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function json(data: unknown, status = 200, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...headers,
    },
  });
}

export function errorResponse(status: number, message: string): Response {
  return json({ error: message }, status);
}

export async function readJson<T = Record<string, unknown>>(request: Request): Promise<T> {
  const type = request.headers.get('content-type') ?? '';
  if (!type.includes('application/json')) {
    throw new HttpError(415, 'La petición debe enviarse como JSON.');
  }
  try {
    return (await request.json()) as T;
  } catch {
    throw new HttpError(400, 'El cuerpo de la petición no es JSON válido.');
  }
}

export interface Ctx {
  request: Request;
  env: Env;
  url: URL;
  params: Record<string, string>;
  /** Usuario de la sesión, si la hay. */
  user: UserRow | null;
  waitUntil(p: Promise<unknown>): void;
}

export type Handler = (ctx: Ctx) => Promise<Response>;

interface Route {
  method: string;
  pattern: RegExp;
  keys: string[];
  handler: Handler;
}

/** Enrutador mínimo: patrones con segmentos `:param`. */
export class Router {
  private routes: Route[] = [];

  on(method: string, path: string, handler: Handler): this {
    const keys: string[] = [];
    const source = path
      .split('/')
      .map((seg) => {
        if (seg.startsWith(':')) {
          keys.push(seg.slice(1));
          return '([^/]+)';
        }
        return seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      })
      .join('/');
    this.routes.push({ method, pattern: new RegExp(`^${source}$`), keys, handler });
    return this;
  }

  match(method: string, path: string): { handler: Handler; params: Record<string, string> } | 'method' | null {
    let pathMatched = false;
    for (const route of this.routes) {
      const m = route.pattern.exec(path);
      if (!m) continue;
      pathMatched = true;
      if (route.method !== method) continue;
      const params: Record<string, string> = {};
      route.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1])));
      return { handler: route.handler, params };
    }
    return pathMatched ? 'method' : null;
  }
}

export function newId(): string {
  return crypto.randomUUID().replace(/-/g, '');
}

export function now(): number {
  return Date.now();
}

export function requireUser(ctx: Ctx): UserRow {
  if (!ctx.user) throw new HttpError(401, 'Tu sesión ha caducado. Vuelve a entrar.');
  return ctx.user;
}

export function requireAdmin(ctx: Ctx): UserRow {
  const user = requireUser(ctx);
  if (user.role !== 'admin') throw new HttpError(403, 'Solo un administrador puede hacer esto.');
  return user;
}

export function str(value: unknown, field: string, { min = 0, max = 200 } = {}): string {
  if (typeof value !== 'string') throw new HttpError(400, `Falta el campo «${field}».`);
  const v = value.trim();
  if (v.length < min) throw new HttpError(400, `El campo «${field}» está vacío.`);
  if (v.length > max) throw new HttpError(400, `El campo «${field}» supera los ${max} caracteres.`);
  return v;
}
