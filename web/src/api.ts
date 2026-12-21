// Cliente de la API: JSON, errores en español y aviso de sesión caducada.

import { API, BASE, parseSharePath, sharePath } from '../../shared/contract';

export type * from '../../shared/contract';
export { API, BASE, parseSharePath, sharePath };

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

let onUnauthorized: () => void = () => {};
export function setUnauthorizedHandler(fn: () => void): void {
  onUnauthorized = fn;
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'No hay conexión con el servidor. Comprueba tu conexión y vuelve a intentarlo.');
  }
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    /* respuesta sin cuerpo */
  }
  if (!res.ok) {
    const fromServer = data && typeof data === 'object' && 'error' in data ? String((data as { error: unknown }).error) : '';
    const message = fromServer || `El servidor respondió con un error (${res.status}). Vuelve a intentarlo.`;
    if (res.status === 401 && !path.startsWith('/auth/')) onUnauthorized();
    throw new ApiError(res.status, message);
  }
  return data as T;
}

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error && err.message) return err.message;
  return 'Algo ha fallado. Vuelve a intentarlo.';
}

export const streamUrl = (versionId: string) => `${API}/versions/${encodeURIComponent(versionId)}/stream`;
export const publicStreamUrl = (token: string, versionId: string) =>
  `${API}/public/${encodeURIComponent(token)}/stream/${encodeURIComponent(versionId)}`;
export const shareUrl = (token: string, name?: string) => `${location.origin}${sharePath(token, name)}`;

export function coverUrl(ref: string, token?: string): string {
  return token ? `${API}/public/${encodeURIComponent(token)}/covers/${ref}` : `${API}/covers/${ref}`;
}

export async function putCover(path: string, blob: Blob): Promise<{ cover: string }> {
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, { method: 'PUT', credentials: 'same-origin', headers: { 'content-type': blob.type }, body: blob });
  } catch {
    throw new ApiError(0, 'No hay conexión con el servidor. Comprueba tu conexión y vuelve a intentarlo.');
  }
  const data = (await res.json().catch(() => null)) as { error?: string; cover?: string } | null;
  if (!res.ok) throw new ApiError(res.status, data?.error ?? `No se pudo subir la portada (${res.status}).`);
  return { cover: String(data?.cover ?? '') };
}
