export interface Env {
  DB: D1Database;
  AUDIO: R2Bucket;
  ASSETS: Fetcher;
}

export const BASE = '/proyecto/ripcloud';
export const API = `${BASE}/api`;

export const MB = 1024 * 1024;
/** Tamaño máximo de un archivo y cuota por defecto: 100 MB. */
export const MAX_FILE_BYTES = 100 * MB;
export const DEFAULT_QUOTA_BYTES = 100 * MB;
/** Tamaño de cada parte de la subida multiparte. R2 exige ≥ 5 MB salvo la última. */
export const PART_SIZE = 8 * MB;
export const SESSION_DAYS = 30;

export type Role = 'user' | 'admin' | 'demo';

export interface UserRow {
  id: string;
  username: string;
  role: Role;
  quota_bytes: number | null;
  used_bytes: number;
  created_at: number;
}
