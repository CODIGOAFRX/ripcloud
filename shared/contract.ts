// Contrato entre el Worker y la interfaz: ruta, límites y forma de los datos de la API.
// Lo importan los dos lados; un cambio aquí lo ven ambos compiladores.

export const BASE = '/proyecto/ripcloud';
export const API = `${BASE}/api`;

const MB = 1024 * 1024;
export const MAX_FILE_BYTES = 100 * MB;
export const DEFAULT_QUOTA_BYTES = 100 * MB;
export const MAX_COVER_BYTES = 5 * MB;

/** Extensiones de audio aceptadas y su tipo MIME (algunos navegadores no informan del tipo). */
export const AUDIO_TYPES: Record<string, string> = {
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  wav: 'audio/wav',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
  opus: 'audio/ogg',
  aif: 'audio/aiff',
  aiff: 'audio/aiff',
};

/** Extensión de un nombre de archivo, en minúsculas ('' si no tiene). */
export function extensionOf(filename: string): string {
  const i = filename.lastIndexOf('.');
  return i >= 0 ? filename.slice(i + 1).toLowerCase() : '';
}

export const COVER_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export type Role = 'user' | 'admin' | 'demo';

export interface User {
  id: string;
  username: string;
  role: Role;
  /** null = sin límite. */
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
  /** Portada efectiva (la del álbum o la propia) como `usuario/archivo`; null = se dibuja la onda. */
  cover: string | null;
  releaseId: string | null;
  /** true si es de otro usuario y me llega por un lanzamiento compartido. */
  shared: boolean;
  owner: string;
  activeVersionId: string | null;
  createdAt: number;
  versions: Version[];
}

export type ReleaseKind = 'album' | 'singles';

export interface Release {
  id: string;
  owner: string;
  /** true si otro usuario me lo ha compartido. */
  shared: boolean;
  title: string;
  kind: ReleaseKind;
  cover: string | null;
  releaseDate: string | null;
  createdAt: number;
  songIds: string[];
}

export type ShareKind = 'song' | 'release';

export interface Share {
  token: string;
  kind: ShareKind;
  targetId: string;
  name: string;
  createdAt: number;
}

export interface Member {
  userId: string;
  username: string;
  addedAt: number;
}

/** Todo lo que la app necesita de una sesión, en una sola respuesta. */
export interface Library {
  user: User | null;
  songs: Song[];
  releases: Release[];
  shares: Share[];
}

export interface PublicShare {
  kind: ShareKind;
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
