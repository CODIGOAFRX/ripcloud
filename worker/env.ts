import type { Role } from '../shared/contract';

export interface Env {
  DB: D1Database;
  AUDIO: R2Bucket;
  ASSETS: Fetcher;
}

const MB = 1024 * 1024;
/** Tamaño de cada parte de la subida multiparte. R2 exige ≥ 5 MB salvo la última. */
export const PART_SIZE = 8 * MB;
export const SESSION_DAYS = 30;

export interface UserRow {
  id: string;
  username: string;
  role: Role;
  quota_bytes: number | null;
  used_bytes: number;
  created_at: number;
}
