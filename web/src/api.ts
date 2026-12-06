// Cliente de la API: JSON, errores en español y aviso de sesión caducada.

export const BASE = import.meta.env.BASE_URL.replace(/\/$/, ''); // /proyecto/ripcloud
export const API = `${BASE}/api`;

export type Role = 'user' | 'admin' | 'demo';

export interface User {
  id: string;
  username: string;
  role: Role;
  quotaBytes: number | null;
  usedBytes: number;
}

export interface Version {
  id: string;
  label: string;
  sizeBytes: number;
  mime: string;
  durationS: number | null;
  peaks: number[] | null;
  createdAt: number;
}

export interface Song {
  id: string;
  title: string;
  artist: string;
  /** Portada efectiva (la del álbum o la propia), como `usuario/archivo`; null = se usa la onda. */
  cover: string | null;
  releaseId: string | null;
  /** true si la canción es de otro usuario y me llega por un lanzamiento compartido. */
  shared?: boolean;
  /** Usuario dueño (solo en /songs). */
  owner?: string;
  activeVersionId: string | null;
  createdAt: number;
  versions: Version[];
}

export interface Playlist {
  id: string;
  name: string;
  createdAt: number;
  songIds: string[];
}

export type ReleaseKind = 'album' | 'singles';

export interface Release {
  id: string;
  /** Usuario dueño; con `shared` = true, me lo ha compartido. */
  owner: string;
  shared: boolean;
  title: string;
  kind: ReleaseKind;
  cover: string | null;
  releaseDate: string | null;
  createdAt: number;
  songIds: string[];
}

export interface Member {
  userId: string;
  username: string;
  addedAt: number;
}

export interface Share {
  token: string;
  kind: 'song' | 'playlist' | 'release';
  targetId: string;
  name: string;
  createdAt: number;
}

export interface PublicShare {
  kind: 'song' | 'playlist' | 'release';
  name: string;
  owner: string;
  cover: string | null;
  releaseKind: ReleaseKind | null;
  releaseDate: string | null;
  songs: Song[];
}

export interface AdminUser extends User {
  songs: number;
  createdAt: number;
}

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
    if (res.status === 401 && !path.startsWith('/auth/') && path !== '/me') onUnauthorized();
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
export const shareUrl = (token: string) => `${location.origin}${BASE}/#/s/${token}`;

/** URL de una portada; con `token`, la ruta pública del enlace compartido. */
export function coverUrl(ref: string, token?: string): string {
  return token ? `${API}/public/${encodeURIComponent(token)}/covers/${ref}` : `${API}/covers/${ref}`;
}

/** Sube una imagen ya preparada (PUT binario). */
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
