// Miniatura de una canción: su portada si la tiene; si no, su forma de onda.
import { coverUrl, type Song } from './api';
import { activeVersion } from './store';
import { h } from './dom';
import { MiniWave } from './waveform';

export interface Art {
  el: HTMLElement;
  /** Ondas que deben reflejar el progreso de lo que suena. */
  waves: MiniWave[];
}

/**
 * Casilla cuadrada de portada. Nunca queda vacía: sin portada, dibuja dentro
 * una mini onda con los picos de la canción sobre la superficie elevada.
 */
export function coverSlot(song: Song, token?: string, px = 40): Art {
  if (song.cover) {
    return {
      el: h('img', { class: 'cover cover-slot', src: coverUrl(song.cover, token), alt: '', loading: 'lazy', decoding: 'async', width: px, height: px, style: `width:${px}px;height:${px}px` }),
      waves: [],
    };
  }
  const inner = Math.round(px * 0.7);
  const wave = new MiniWave(activeVersion(song)?.peaks ?? null, inner, Math.round(px * 0.55));
  wave.el.classList.add('slot-wave');
  return { el: h('span', { class: 'cover-slot cover-slot--wave', style: `width:${px}px;height:${px}px`, 'aria-hidden': 'true' }, wave.el), waves: [wave] };
}

export function songArt(song: Song, token?: string, size: 'row' | 'bar' = 'row'): Art {
  if (size === 'bar') return coverSlot(song, token, 48);
  // En las listas, la casilla de portada va siempre seguida de la onda ancha: la onda es la firma.
  const slot = coverSlot(song, token, 40);
  const wave = new MiniWave(activeVersion(song)?.peaks ?? null, 96, 24);
  wave.el.classList.add('row-wave');
  return { el: h('span', { class: 'art' }, slot.el, wave.el), waves: [...slot.waves, wave] };
}

/** Portada grande (lanzamientos, vista reproduciendo); hueco neutro si no hay imagen. */
export function bigCover(ref: string | null, token?: string, alt = ''): HTMLElement {
  if (!ref) return h('div', { class: 'cover cover--empty', 'aria-hidden': 'true' });
  return h('img', { class: 'cover cover--big', src: coverUrl(ref, token), alt, decoding: 'async', draggable: 'false' });
}

/**
 * Prepara la imagen elegida: recorte cuadrado centrado, como mucho 1200 px,
 * a WebP (o JPEG si el navegador no sabe codificar WebP). Así la portada pesa poco.
 */
export async function prepareCover(file: File): Promise<Blob> {
  if (!/^image\//.test(file.type)) throw new Error('Ese archivo no es una imagen. Elige un JPEG, PNG o WebP.');
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('No pude leer esa imagen. Prueba con un JPEG o PNG.');
  }
  const side = Math.min(bitmap.width, bitmap.height);
  const out = Math.min(1200, side);
  const canvas = document.createElement('canvas');
  canvas.width = out;
  canvas.height = out;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, out, out);
  bitmap.close();
  const toBlob = (type: string, q: number) => new Promise<Blob | null>((r) => canvas.toBlob(r, type, q));
  let blob = await toBlob('image/webp', 0.86);
  if (!blob || blob.type !== 'image/webp') blob = await toBlob('image/jpeg', 0.88);
  if (!blob) throw new Error('No pude preparar la imagen. Prueba con otra.');
  return blob;
}

/** Abre el selector de imágenes y devuelve el archivo elegido (o null). */
export function pickImage(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp' });
    input.addEventListener('change', () => resolve(input.files?.[0] ?? null), { once: true });
    input.addEventListener('cancel', () => resolve(null), { once: true });
    input.click();
  });
}
