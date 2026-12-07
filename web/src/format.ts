import type { ReleaseKind, Song } from './api';

const nf1 = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });
const nf0 = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0 });
const df = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });

export function time(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) return '–:––';
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/** Duración para lectores de pantalla: "1 minuto y 23 segundos". */
export function spokenTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  const parts = [];
  if (m) parts.push(`${m} ${m === 1 ? 'minuto' : 'minutos'}`);
  parts.push(`${r} ${r === 1 ? 'segundo' : 'segundos'}`);
  return parts.join(' y ');
}

export function bytes(n: number): string {
  if (n <= 0) return '0 MB';
  if (n < 1024 * 1024) return `${nf0.format(Math.max(1, n / 1024))} KB`;
  if (n < 1024 ** 3) return `${nf1.format(n / 1024 / 1024)} MB`;
  return `${nf1.format(n / 1024 ** 3)} GB`;
}

export function date(ms: number): string {
  return df.format(new Date(ms));
}

export function plural(n: number, one: string, many: string): string {
  return `${nf0.format(n)} ${n === 1 ? one : many}`;
}

export const artistName = (song: Song): string => song.artist || 'Artista desconocido';

export function artistLine(song: Song): string {
  if (song.shared) return song.artist ? `${song.artist} · de ${song.owner}` : `de ${song.owner}`;
  return artistName(song);
}

export const KIND_LABEL: Record<ReleaseKind, string> = { album: 'Álbum', singles: 'Singles' };

export function longDate(isoDay: string): string {
  return new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(`${isoDay}T12:00:00`));
}
