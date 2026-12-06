// Motor de reproducción: cola, aleatorio, repetir, versiones y Media Session.
import { BASE, coverUrl, publicStreamUrl, streamUrl, type Song, type Version } from './api';

export interface QueueItem {
  song: Song;
  versionId: string;
  /** Token del enlace público si la canción viene de uno. */
  token?: string;
}

export type Repeat = 'off' | 'all' | 'one';
type Topic = 'track' | 'state' | 'time' | 'queue' | 'error';

const audio = document.getElementById('audio') as HTMLAudioElement;
const listeners = new Map<Topic, Set<() => void>>();

const state = {
  items: [] as QueueItem[],
  order: [] as number[],
  pos: -1,
  shuffle: false,
  repeat: 'off' as Repeat,
  source: '',
  error: '',
  loading: false,
  pendingSeek: null as number | null,
  resumeAfterLoad: false,
};

function emit(t: Topic) {
  listeners.get(t)?.forEach((fn) => fn());
}

export function onPlayer(t: Topic, fn: () => void): () => void {
  const set = listeners.get(t) ?? new Set();
  set.add(fn);
  listeners.set(t, set);
  return () => set.delete(fn);
}

export const player = {
  get current(): QueueItem | null {
    return state.pos >= 0 ? state.items[state.order[state.pos]] ?? null : null;
  },
  get version(): Version | null {
    const c = this.current;
    return c ? c.song.versions.find((v) => v.id === c.versionId) ?? null : null;
  },
  get playing() {
    return !audio.paused && !audio.ended;
  },
  get loading() {
    return state.loading;
  },
  get time() {
    return state.pendingSeek ?? audio.currentTime;
  },
  get duration() {
    const d = audio.duration;
    if (Number.isFinite(d) && d > 0) return d;
    return this.version?.durationS ?? 0;
  },
  get shuffle() {
    return state.shuffle;
  },
  get repeat() {
    return state.repeat;
  },
  get source() {
    return state.source;
  },
  get error() {
    return state.error;
  },
  get volume() {
    return audio.volume;
  },
  get muted() {
    return audio.muted;
  },
  /** Lo que queda por sonar después de la actual, en orden de reproducción. */
  upcoming(): QueueItem[] {
    return state.order.slice(state.pos + 1).map((i) => state.items[i]);
  },
  hasNext() {
    return state.pos < state.order.length - 1 || state.repeat === 'all';
  },
  hasPrev() {
    return state.pos > 0 || audio.currentTime > 3;
  },
};

function srcFor(item: QueueItem): string {
  return item.token ? publicStreamUrl(item.token, item.versionId) : streamUrl(item.versionId);
}

function buildOrder(startIndex: number) {
  const idx = state.items.map((_, i) => i);
  if (state.shuffle) {
    const rest = idx.filter((i) => i !== startIndex);
    for (let i = rest.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [rest[i], rest[j]] = [rest[j], rest[i]];
    }
    state.order = [startIndex, ...rest];
    state.pos = 0;
  } else {
    state.order = idx;
    state.pos = startIndex;
  }
}

function load(autoplay: boolean, seekTo: number | null = null) {
  const item = player.current;
  if (!item) return;
  state.error = '';
  state.loading = true;
  state.pendingSeek = seekTo;
  state.resumeAfterLoad = autoplay;
  audio.src = srcFor(item);
  audio.load();
  if (autoplay) void playSafe();
  updateMediaSession();
  emit('track');
  emit('state');
}

async function playSafe() {
  try {
    await audio.play();
  } catch (err) {
    // El navegador puede bloquear la reproducción automática: queda en pausa sin error.
    if (err instanceof DOMException && err.name === 'NotAllowedError') {
      state.loading = false;
      emit('state');
      return;
    }
    if (err instanceof DOMException && err.name === 'AbortError') return;
  }
}

/** Reproduce una lista empezando por `index`. */
export function playList(songs: Song[], index: number, opts: { source?: string; token?: string; shuffle?: boolean } = {}) {
  const playable = songs.filter((s) => s.versions.length > 0);
  if (playable.length === 0) return;
  const startSong = songs[index];
  const start = Math.max(0, playable.indexOf(startSong));
  state.items = playable.map((song) => ({
    song,
    versionId: song.activeVersionId ?? song.versions[song.versions.length - 1].id,
    token: opts.token,
  }));
  state.source = opts.source ?? '';
  if (opts.shuffle !== undefined) state.shuffle = opts.shuffle;
  buildOrder(opts.shuffle ? Math.floor(Math.random() * playable.length) : start);
  emit('queue');
  load(true);
}

export function togglePlay() {
  if (!player.current) return;
  if (audio.paused) void playSafe();
  else audio.pause();
}

export function seek(seconds: number) {
  if (!player.current) return;
  const d = player.duration;
  const t = Math.max(0, Math.min(seconds, d ? d - 0.05 : seconds));
  if (audio.readyState >= 1) {
    audio.currentTime = t;
  } else {
    state.pendingSeek = t;
  }
  emit('time');
  updatePosition();
}

export function next(auto = false) {
  if (state.order.length === 0) return;
  if (state.pos < state.order.length - 1) {
    state.pos++;
    load(true);
  } else if (state.repeat === 'all') {
    state.pos = 0;
    load(true);
  } else if (!auto) {
    // Al final de la cola sin repetir: vuelve a la primera, en pausa.
    state.pos = 0;
    load(false);
  } else {
    emit('state');
  }
}

export function prev() {
  if (audio.currentTime > 3 || state.pos <= 0) {
    seek(0);
    return;
  }
  state.pos--;
  load(true);
}

export function jumpTo(upcomingIndex: number) {
  state.pos = Math.min(state.order.length - 1, state.pos + 1 + upcomingIndex);
  load(true);
}

export function setShuffle(on: boolean) {
  state.shuffle = on;
  const cur = state.order[state.pos];
  if (cur === undefined) {
    emit('queue');
    return;
  }
  if (on) {
    buildOrder(cur);
  } else {
    state.order = state.items.map((_, i) => i);
    state.pos = cur;
  }
  emit('queue');
  emit('state');
}

export function cycleRepeat() {
  state.repeat = state.repeat === 'off' ? 'all' : state.repeat === 'all' ? 'one' : 'off';
  emit('state');
}

export function setVolume(v: number) {
  audio.volume = Math.max(0, Math.min(1, v));
  audio.muted = audio.volume === 0;
  try {
    localStorage.setItem('rc.volume', String(audio.volume));
  } catch {
    /* almacenamiento no disponible */
  }
  emit('state');
}

export function toggleMute() {
  audio.muted = !audio.muted;
  emit('state');
}

/** Cambia de versión manteniendo el segundo exacto (y si sonaba, sigue sonando). */
export function switchVersion(versionId: string) {
  const item = player.current;
  if (!item || item.versionId === versionId) return;
  if (!item.song.versions.some((v) => v.id === versionId)) return;
  const t = audio.currentTime;
  const wasPlaying = player.playing;
  item.versionId = versionId;
  load(wasPlaying, t);
}

/** Actualiza la canción en la cola si se ha editado (título, versiones…). */
export function refreshSong(song: Song) {
  let touched = false;
  for (const item of state.items) {
    if (item.song.id !== song.id) continue;
    item.song = song;
    if (!song.versions.some((v) => v.id === item.versionId)) {
      item.versionId = song.activeVersionId ?? song.versions[0]?.id ?? item.versionId;
    }
    touched = true;
  }
  if (touched) {
    updateMediaSession();
    emit('track');
    emit('queue');
  }
}

/** Quita una canción borrada de la cola; si era la actual, se detiene. */
export function removeSong(songId: string) {
  const cur = player.current;
  if (cur?.song.id === songId) {
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    state.items = [];
    state.order = [];
    state.pos = -1;
    emit('track');
    emit('state');
    emit('queue');
    return;
  }
  const keep = state.items.filter((it) => it.song.id !== songId);
  if (keep.length === state.items.length) return;
  const curIdx = cur ? state.items.indexOf(cur) : -1;
  state.items = keep;
  const newCur = cur ? keep.indexOf(cur) : -1;
  state.order = keep.map((_, i) => i);
  state.pos = newCur >= 0 ? newCur : curIdx;
  emit('queue');
}

export function stop() {
  removeSong(player.current?.song.id ?? '');
}

// ───────── eventos del elemento de audio ─────────

audio.addEventListener('loadedmetadata', () => {
  if (state.pendingSeek !== null) {
    audio.currentTime = Math.min(state.pendingSeek, Math.max(0, audio.duration - 0.05));
    state.pendingSeek = null;
  }
  updatePosition();
  emit('time');
});
audio.addEventListener('canplay', () => {
  state.loading = false;
  emit('state');
});
audio.addEventListener('waiting', () => {
  state.loading = true;
  emit('state');
});
audio.addEventListener('playing', () => {
  state.loading = false;
  emit('state');
});
audio.addEventListener('play', () => emit('state'));
audio.addEventListener('pause', () => {
  emit('state');
  updatePosition();
});
audio.addEventListener('seeked', () => updatePosition());
audio.addEventListener('timeupdate', () => emit('time'));
audio.addEventListener('ended', () => {
  if (state.repeat === 'one') {
    audio.currentTime = 0;
    void playSafe();
    return;
  }
  next(true);
});
audio.addEventListener('error', () => {
  if (!audio.getAttribute('src')) return;
  state.loading = false;
  state.error =
    audio.error?.code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED
      ? 'Este navegador no puede reproducir este formato o el archivo ya no está. Prueba otra versión o súbela como MP3/M4A.'
      : 'No se pudo cargar la canción. Comprueba tu conexión y vuelve a darle a reproducir.';
  emit('error');
  emit('state');
});

// Tiempo fluido mientras suena (timeupdate solo llega ~4 veces por segundo).
let raf = 0;
function tick() {
  emit('time');
  raf = player.playing ? requestAnimationFrame(tick) : 0;
}
onPlayer('state', () => {
  if (player.playing && !raf) raf = requestAnimationFrame(tick);
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = player.playing ? 'playing' : player.current ? 'paused' : 'none';
});

try {
  const v = Number(localStorage.getItem('rc.volume'));
  if (localStorage.getItem('rc.volume') !== null && Number.isFinite(v)) audio.volume = Math.max(0, Math.min(1, v));
} catch {
  /* sin almacenamiento */
}

// ───────── Media Session: pantalla de bloqueo y teclas multimedia ─────────

function updateMediaSession() {
  if (!('mediaSession' in navigator)) return;
  const item = player.current;
  if (!item) {
    navigator.mediaSession.metadata = null;
    return;
  }
  const v = player.version;
  const icon = (size: number, file: string) => ({ src: `${BASE}/icons/${file}`, sizes: `${size}x${size}`, type: 'image/png' });
  navigator.mediaSession.metadata = new MediaMetadata({
    title: item.song.title,
    artist: item.song.artist || 'Artista desconocido',
    album: v && item.song.versions.length > 1 ? `RIPCLOUD · ${v.label}` : 'RIPCLOUD',
    // La portada (si la hay) llega a la pantalla de bloqueo; si no, el icono de la app.
    artwork: item.song.cover
      ? [{ src: new URL(coverUrl(item.song.cover, item.token), location.href).href, sizes: '1200x1200' }]
      : [icon(192, 'icon-192.png'), icon(512, 'icon-512.png')],
  });
}

function updatePosition() {
  if (!('mediaSession' in navigator) || !navigator.mediaSession.setPositionState) return;
  const d = audio.duration;
  if (!Number.isFinite(d) || d <= 0) return;
  try {
    navigator.mediaSession.setPositionState({
      duration: d,
      position: Math.min(audio.currentTime, d),
      playbackRate: audio.playbackRate || 1,
    });
  } catch {
    /* valores fuera de rango durante la carga */
  }
}

if ('mediaSession' in navigator) {
  const ms = navigator.mediaSession;
  const set = (action: MediaSessionAction, fn: MediaSessionActionHandler) => {
    try {
      ms.setActionHandler(action, fn);
    } catch {
      /* acción no admitida en este navegador */
    }
  };
  set('play', () => void playSafe());
  set('pause', () => audio.pause());
  set('previoustrack', () => prev());
  set('nexttrack', () => next());
  set('seekto', (d) => {
    if (typeof d.seekTime === 'number') seek(d.seekTime);
  });
  // Sin seekbackward/seekforward a propósito: en iOS sustituyen a anterior/siguiente.
  set('stop', () => audio.pause());
}
