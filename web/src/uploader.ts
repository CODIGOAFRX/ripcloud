// Gestor de subidas: varias a la vez, multiparte con progreso real (XHR) y reintentos por parte.
import { API, api, ApiError, errorMessage, type Song } from './api';
import { loadReleases, loadSongs, refreshUser, store } from './store';
import { toast } from './ui';
import { analyzeFile } from './waveform';

export const MAX_FILE = 100 * 1024 * 1024;
export const ACCEPT = 'audio/*,.mp3,.m4a,.aac,.wav,.flac,.ogg,.opus,.aif,.aiff';
const EXT = /\.(mp3|m4a|aac|wav|flac|ogg|opus|aiff?)$/i;

export type JobStatus = 'queued' | 'analyzing' | 'uploading' | 'finishing' | 'done' | 'error' | 'cancelled';

export interface Job {
  id: number;
  file: File;
  songId?: string;
  /** Al terminar, la canción nueva se añade a este lanzamiento. */
  releaseId?: string;
  status: JobStatus;
  progress: number;
  message: string;
  uploadId?: string;
  xhr?: XMLHttpRequest;
  song?: Song;
}

export const jobs: Job[] = [];
const listeners = new Set<(job?: Job) => void>();
let seq = 0;
let running = 0;
const CONCURRENCY = 2;

export function onJobs(fn: (job?: Job) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function changed(job?: Job) {
  listeners.forEach((fn) => fn(job));
}

function set(job: Job, patch: Partial<Job>) {
  Object.assign(job, patch);
  changed(job);
}

/** "Artista - Título.mp3" → { artist, title }. */
function parseName(filename: string): { title: string; artist: string } {
  const base = filename.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();
  const m = /^(.+?)\s+[-–—]\s+(.+)$/.exec(base);
  return m ? { artist: m[1].trim(), title: m[2].trim() } : { title: base, artist: '' };
}

export function enqueue(files: File[], opts: { songId?: string; releaseId?: string } = {}): Job[] {
  const added: Job[] = [];
  for (const file of files) {
    const job: Job = { id: ++seq, file, songId: opts.songId, releaseId: opts.releaseId, status: 'queued', progress: 0, message: 'En cola' };
    if (!file.type.startsWith('audio/') && !EXT.test(file.name)) {
      job.status = 'error';
      job.message = 'No es un archivo de audio. Sube MP3, M4A, AAC, WAV, FLAC, OGG, Opus o AIFF.';
    } else if (file.size > MAX_FILE) {
      job.status = 'error';
      job.message = 'Pesa más de 100 MB, el máximo por canción. Exporta una versión más ligera (MP3 o M4A) y súbela.';
    } else if (file.size === 0) {
      job.status = 'error';
      job.message = 'El archivo está vacío.';
    }
    jobs.unshift(job);
    added.push(job);
  }
  changed();
  pump();
  return added;
}

export function cancel(job: Job) {
  if (job.status === 'done' || job.status === 'error' || job.status === 'cancelled') return;
  job.xhr?.abort();
  if (job.uploadId) void api('DELETE', `/uploads/${job.uploadId}`).catch(() => undefined);
  set(job, { status: 'cancelled', message: 'Cancelada' });
}

export function clearFinished() {
  for (let i = jobs.length - 1; i >= 0; i--) {
    if (['done', 'error', 'cancelled'].includes(jobs[i].status)) jobs.splice(i, 1);
  }
  changed();
}

export const busy = () => jobs.some((j) => ['queued', 'analyzing', 'uploading', 'finishing'].includes(j.status));

function pump() {
  while (running < CONCURRENCY) {
    const job = [...jobs].reverse().find((j) => j.status === 'queued');
    if (!job) return;
    running++;
    void run(job).finally(() => {
      running--;
      pump();
    });
  }
}

function putPart(job: Job, uploadId: string, n: number, blob: Blob, onProgress: (loaded: number) => void): Promise<{ partNumber: number; etag: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    job.xhr = xhr;
    xhr.open('PUT', `${API}/uploads/${uploadId}/parts/${n}`);
    xhr.setRequestHeader('content-type', 'application/octet-stream');
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onload = () => {
      let data: { error?: string; partNumber?: number; etag?: string } = {};
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        /* sin cuerpo */
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve({ partNumber: Number(data.partNumber), etag: String(data.etag) });
      else reject(new ApiError(xhr.status, data.error ?? `La subida falló (${xhr.status}).`));
    };
    xhr.onerror = () => reject(new ApiError(0, 'Se cortó la conexión durante la subida.'));
    xhr.onabort = () => reject(new ApiError(-1, 'Cancelada'));
    xhr.send(blob);
  });
}

async function run(job: Job) {
  try {
    if (store.user && store.user.quotaBytes !== null && store.user.usedBytes + job.file.size > store.user.quotaBytes) {
      throw new ApiError(507, 'No te queda espacio para este archivo. Borra alguna canción o versión para hacer sitio.');
    }
    set(job, { status: 'analyzing', message: 'Leyendo la forma de onda…' });
    const { peaks, durationS } = await analyzeFile(job.file);
    if ((job.status as JobStatus) === 'cancelled') return;

    set(job, { status: 'uploading', message: 'Subiendo…', progress: 0 });
    const start = await api<{ uploadId: string; partSize: number; partCount: number }>('POST', '/uploads', {
      filename: job.file.name,
      size: job.file.size,
      mime: job.file.type,
      songId: job.songId,
    });
    job.uploadId = start.uploadId;
    const parts: { partNumber: number; etag: string }[] = [];
    let done = 0;
    for (let n = 1; n <= start.partCount; n++) {
      const blob = job.file.slice((n - 1) * start.partSize, Math.min(job.file.size, n * start.partSize));
      let attempt = 0;
      for (;;) {
        try {
          const part = await putPart(job, start.uploadId, n, blob, (loaded) => {
            set(job, { progress: (done + loaded) / job.file.size });
          });
          parts.push(part);
          break;
        } catch (err) {
          if (err instanceof ApiError && (err.status === -1 || err.status >= 400) && err.status !== 500) throw err;
          if (++attempt >= 3) throw err;
          set(job, { message: `Reintentando (${attempt}/2)…` });
          await new Promise((r) => setTimeout(r, 800 * attempt));
        }
      }
      done += blob.size;
      set(job, { progress: done / job.file.size, message: 'Subiendo…' });
    }

    set(job, { status: 'finishing', message: 'Guardando…', progress: 1 });
    const { title, artist } = parseName(job.file.name);
    const res = await api<{ song: Song }>('POST', `/uploads/${start.uploadId}/complete`, { parts, title, artist, durationS, peaks });
    job.uploadId = undefined;
    if (job.releaseId) {
      const rel = await api<{ release: { songIds: string[] } }>('GET', `/releases/${job.releaseId}`);
      await api('PUT', `/releases/${job.releaseId}/items`, { songIds: [...rel.release.songIds, res.song.id] });
    }
    set(job, {
      status: 'done',
      song: res.song,
      message: job.songId ? 'Nueva versión lista' : peaks ? 'Lista' : 'Lista (sin forma de onda: el navegador no pudo leerla)',
    });
    await Promise.all([loadSongs(true), refreshUser(), job.releaseId ? loadReleases(true) : null]);
    changed(job);
  } catch (err) {
    if (err instanceof ApiError && err.status === -1) return;
    if (job.uploadId) void api('DELETE', `/uploads/${job.uploadId}`).catch(() => undefined);
    set(job, { status: 'error', message: errorMessage(err) });
    if (err instanceof ApiError && err.status === 403) toast(err.message, 'error');
  }
}
