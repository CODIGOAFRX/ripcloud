// Estado de la sesión: la instantánea de GET /library. Se pinta al instante con la última
// copia guardada en el dispositivo y se revalida en segundo plano; cada cambio vuelve a leerla.
import { api, type Library, type Release, type Song } from './api';

const CACHE_KEY = 'rc.library';

export const store: Library & { ready: boolean } = { user: null, songs: [], releases: [], shares: [], ready: false };

const listeners = new Set<() => void>();

export function onLibrary(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function set(lib: Library): void {
  Object.assign(store, lib, { ready: true });
  try {
    if (lib.user) localStorage.setItem(CACHE_KEY, JSON.stringify(lib));
    else localStorage.removeItem(CACHE_KEY);
  } catch {
    /* sin almacenamiento o lleno: solo se pierde el arranque instantáneo */
  }
  listeners.forEach((fn) => fn());
}

/** Carga la copia guardada en este dispositivo. Devuelve true si había una sesión. */
export function hydrate(): boolean {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return false;
    Object.assign(store, JSON.parse(raw) as Library, { ready: true });
    return !!store.user;
  } catch {
    return false;
  }
}

export async function syncLibrary(): Promise<void> {
  set(await api<Library>('GET', '/library'));
}

export function clearSession(): void {
  set({ user: null, songs: [], releases: [], shares: [] });
}

export const isDemo = () => store.user?.role === 'demo';

/** La demo no cambia nada; lo compartido conmigo tampoco. */
export function canEdit(item?: { shared: boolean }): boolean {
  return !!store.user && !isDemo() && !item?.shared;
}

/** Mis canciones: las que puedo poner en un lanzamiento y las que ocupan mi espacio. */
export const ownSongs = (): Song[] => store.songs.filter((s) => !s.shared);

export const songById = (id: string): Song | undefined => store.songs.find((s) => s.id === id);
export const releaseById = (id: string): Release | undefined => store.releases.find((r) => r.id === id);

export function songsOf(r: Release): Song[] {
  return r.songIds.map(songById).filter((s): s is Song => !!s);
}

export function activeVersion(song: Song) {
  return song.versions.find((v) => v.id === song.activeVersionId) ?? song.versions[song.versions.length - 1];
}

export function songDuration(song: Song): number | null {
  return activeVersion(song)?.durationS ?? null;
}
