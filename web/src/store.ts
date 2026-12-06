// Estado compartido de la sesión con suscripción mínima.
import { api, type Playlist, type Release, type Share, type Song, type User } from './api';

type Topic = 'user' | 'songs' | 'playlists' | 'shares' | 'releases';

export const store = {
  user: null as User | null,
  songs: null as Song[] | null,
  playlists: null as Playlist[] | null,
  shares: null as Share[] | null,
  releases: null as Release[] | null,
};

const listeners = new Map<Topic, Set<() => void>>();

export function on(topic: Topic, fn: () => void): () => void {
  const set = listeners.get(topic) ?? new Set();
  set.add(fn);
  listeners.set(topic, set);
  return () => set.delete(fn);
}

export function emit(topic: Topic): void {
  listeners.get(topic)?.forEach((fn) => fn());
}

export const isDemo = () => store.user?.role === 'demo';

export async function refreshUser(): Promise<User | null> {
  try {
    const { user } = await api<{ user: User | null }>('GET', '/me');
    store.user = user;
  } catch {
    store.user = null;
  }
  emit('user');
  return store.user;
}

export async function loadSongs(force = false): Promise<Song[]> {
  if (!store.songs || force) {
    store.songs = (await api<{ songs: Song[] }>('GET', '/songs')).songs;
    emit('songs');
  }
  return store.songs;
}

export async function loadPlaylists(force = false): Promise<Playlist[]> {
  if (!store.playlists || force) {
    store.playlists = (await api<{ playlists: Playlist[] }>('GET', '/playlists')).playlists;
    emit('playlists');
  }
  return store.playlists;
}

export async function loadShares(force = false): Promise<Share[]> {
  if (!store.shares || force) {
    store.shares = (await api<{ shares: Share[] }>('GET', '/shares')).shares;
    emit('shares');
  }
  return store.shares;
}

export function resetStore(): void {
  store.user = null;
  store.songs = null;
  store.playlists = null;
  store.shares = null;
  store.releases = null;
}

export async function loadReleases(force = false): Promise<Release[]> {
  if (!store.releases || force) {
    store.releases = (await api<{ releases: Release[] }>('GET', '/releases')).releases;
    emit('releases');
  }
  return store.releases;
}

export function songById(id: string): Song | undefined {
  return store.songs?.find((s) => s.id === id);
}

export function activeVersion(song: Song) {
  return song.versions.find((v) => v.id === song.activeVersionId) ?? song.versions[song.versions.length - 1];
}

export function songDuration(song: Song): number | null {
  return activeVersion(song)?.durationS ?? null;
}
