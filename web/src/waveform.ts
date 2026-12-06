// La forma de onda es la identidad de cada pista y el scrubber del reproductor.
import { h, reducedMotion } from './dom';
import { spokenTime, time } from './format';

const FLAT = 0.1;

/** Reduce (o estira) los picos guardados al número de barras que caben. */
export function resample(peaks: number[] | null | undefined, n: number): Float32Array {
  const out = new Float32Array(Math.max(1, n));
  if (!peaks || peaks.length === 0) return out.fill(FLAT);
  const ratio = peaks.length / out.length;
  for (let i = 0; i < out.length; i++) {
    const a = Math.floor(i * ratio);
    const b = Math.max(a + 1, Math.floor((i + 1) * ratio));
    let max = 0;
    for (let j = a; j < b && j < peaks.length; j++) max = Math.max(max, peaks[j]);
    out[i] = max;
  }
  return out;
}

interface Palette {
  idle: string;
  played: string;
  hover: string;
}

function palette(el: Element): Palette {
  const cs = getComputedStyle(el);
  return {
    idle: cs.getPropertyValue('--wave-idle').trim() || '#666',
    played: cs.getPropertyValue('--wave-played').trim() || '#F5B8CB',
    hover: cs.getPropertyValue('--wave-hover').trim() || '#A3A3A3',
  };
}

function drawBars(
  ctx: CanvasRenderingContext2D,
  values: Float32Array,
  w: number,
  hgt: number,
  bar: number,
  gap: number,
  colors: Palette,
  played: number,
  hover: number | null,
) {
  ctx.clearRect(0, 0, w, hgt);
  const mid = hgt / 2;
  const step = bar + gap;
  const radius = Math.min(bar / 2, 1.5);
  for (let i = 0; i < values.length; i++) {
    const x = i * step;
    const frac = (x + bar / 2) / w;
    const barH = Math.max(2, values[i] * (hgt - 2));
    ctx.fillStyle = frac <= played ? colors.played : hover !== null && frac <= hover ? colors.hover : colors.idle;
    ctx.beginPath();
    ctx.roundRect(x, mid - barH / 2, bar, barH, radius);
    ctx.fill();
  }
}

function sizeCanvas(canvas: HTMLCanvasElement, w: number, hgt: number): CanvasRenderingContext2D {
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const pw = Math.round(w * dpr);
  const ph = Math.round(hgt * dpr);
  if (canvas.width !== pw || canvas.height !== ph) {
    canvas.width = pw;
    canvas.height = ph;
  }
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

/** Miniatura de onda para las listas; se rellena en rosa si es la que suena. */
export class MiniWave {
  readonly el: HTMLCanvasElement;
  private progress = 0;
  private colors: Palette | null = null;

  constructor(private peaks: number[] | null, private w = 96, private hgt = 24) {
    this.el = h('canvas', { class: 'mini-wave', width: w, height: hgt, 'aria-hidden': 'true' });
    this.el.style.width = `${w}px`;
    this.el.style.height = `${hgt}px`;
    requestAnimationFrame(() => this.draw());
  }

  setProgress(f: number): void {
    if (Math.abs(f - this.progress) < 0.002) return;
    this.progress = f;
    this.draw();
  }

  draw(): void {
    if (!this.el.isConnected) return;
    this.colors ??= palette(this.el);
    const ctx = sizeCanvas(this.el, this.w, this.hgt);
    const n = Math.floor((this.w + 1) / 3);
    drawBars(ctx, resample(this.peaks, n), this.w, this.hgt, 2, 1, this.colors, this.progress, null);
  }
}

export interface ScrubberOptions {
  label: string;
  bar?: number;
  gap?: number;
  onSeek: (seconds: number) => void;
  /** Avisa mientras se arrastra (null al soltar), para actualizar el tiempo mostrado. */
  onScrub?: (seconds: number | null) => void;
}

/**
 * Scrubber de forma de onda accesible: role="slider" con aria-valuenow en segundos,
 * flechas ±5 s, RePág/AvPág ±30 s, Inicio/Fin; arrastrable con ratón y dedo.
 */
export class WaveScrubber {
  readonly el: HTMLDivElement;
  private canvas: HTMLCanvasElement;
  private from: number[] | null = null;
  private to: number[] | null = null;
  private morph = 1;
  private morphStart = 0;
  private duration = 0;
  private current = 0;
  private dragging: number | null = null;
  private hover: number | null = null;
  private colors: Palette | null = null;
  private raf = 0;
  private bar: number;
  private gap: number;

  constructor(private opts: ScrubberOptions) {
    this.bar = opts.bar ?? 2;
    this.gap = opts.gap ?? 1;
    this.canvas = h('canvas', { 'aria-hidden': 'true' });
    this.el = h(
      'div',
      {
        class: 'scrubber',
        role: 'slider',
        tabindex: 0,
        'aria-label': opts.label,
        'aria-valuemin': 0,
        'aria-valuemax': 0,
        'aria-valuenow': 0,
        'aria-valuetext': '0 segundos',
      },
      this.canvas,
    );
    this.el.addEventListener('pointerdown', this.onDown);
    this.el.addEventListener('pointermove', this.onMove);
    this.el.addEventListener('pointerup', this.onUp);
    this.el.addEventListener('pointercancel', () => this.endDrag(false));
    this.el.addEventListener('pointerleave', () => {
      this.hover = null;
      this.schedule();
    });
    this.el.addEventListener('keydown', this.onKey);
    new ResizeObserver(() => this.schedule()).observe(this.el);
  }

  /** Cambia la forma; con `animate` transforma la anterior en la nueva (cambio de versión). */
  setPeaks(peaks: number[] | null, animate = false): void {
    if (animate && this.to && !reducedMotion()) {
      this.from = this.currentShape();
      this.morph = 0;
      this.morphStart = performance.now();
    } else {
      this.morph = 1;
    }
    this.to = peaks;
    this.schedule();
  }

  setDuration(d: number): void {
    this.duration = Number.isFinite(d) && d > 0 ? d : 0;
    this.el.setAttribute('aria-valuemax', String(Math.round(this.duration)));
    this.setTime(this.current);
  }

  setTime(t: number): void {
    this.current = Math.max(0, Math.min(t, this.duration || t));
    if (this.dragging === null) this.updateAria(this.current);
    this.schedule();
  }

  private updateAria(t: number) {
    this.el.setAttribute('aria-valuenow', String(Math.round(t)));
    this.el.setAttribute(
      'aria-valuetext',
      this.duration ? `${spokenTime(t)} de ${spokenTime(this.duration)}` : spokenTime(t),
    );
    this.el.title = this.duration ? `${time(t)} / ${time(this.duration)}` : '';
  }

  private currentShape(): number[] {
    const n = 200;
    const a = resample(this.from, n);
    const b = resample(this.to, n);
    const k = this.ease(this.morph);
    return Array.from(b, (v, i) => a[i] + (v - a[i]) * k);
  }

  private ease(x: number) {
    return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
  }

  private fractionAt(clientX: number): number {
    const r = this.el.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - r.left) / r.width));
  }

  private onDown = (e: PointerEvent) => {
    if (e.button !== 0 || !this.duration) return;
    this.el.setPointerCapture(e.pointerId);
    this.dragging = this.fractionAt(e.clientX) * this.duration;
    this.el.classList.add('is-dragging');
    this.opts.onScrub?.(this.dragging);
    this.updateAria(this.dragging);
    this.schedule();
  };

  private onMove = (e: PointerEvent) => {
    if (this.dragging !== null) {
      this.dragging = this.fractionAt(e.clientX) * this.duration;
      this.opts.onScrub?.(this.dragging);
      this.updateAria(this.dragging);
    } else if (e.pointerType === 'mouse') {
      this.hover = this.fractionAt(e.clientX);
    }
    this.schedule();
  };

  private onUp = () => this.endDrag(true);

  private endDrag(commit: boolean) {
    if (this.dragging === null) return;
    const t = this.dragging;
    this.dragging = null;
    this.el.classList.remove('is-dragging');
    this.opts.onScrub?.(null);
    if (commit) {
      this.current = t;
      this.opts.onSeek(t);
    }
    this.updateAria(this.current);
    this.schedule();
  }

  private onKey = (e: KeyboardEvent) => {
    if (!this.duration) return;
    const steps: Record<string, number> = {
      ArrowLeft: -5,
      ArrowDown: -5,
      ArrowRight: 5,
      ArrowUp: 5,
      PageDown: -30,
      PageUp: 30,
    };
    let t: number | null = null;
    if (e.key in steps) t = this.current + steps[e.key];
    else if (e.key === 'Home') t = 0;
    else if (e.key === 'End') t = this.duration - 0.5;
    if (t === null) return;
    e.preventDefault();
    e.stopPropagation();
    t = Math.max(0, Math.min(this.duration, t));
    this.current = t;
    this.updateAria(t);
    this.opts.onSeek(t);
    this.schedule();
  };

  private schedule() {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.draw();
    });
  }

  private draw() {
    const w = this.el.clientWidth;
    const hgt = this.el.clientHeight;
    if (!w || !hgt) return;
    this.colors ??= palette(this.el);
    const ctx = sizeCanvas(this.canvas, w, hgt);
    const n = Math.max(1, Math.floor((w + this.gap) / (this.bar + this.gap)));
    let values: Float32Array;
    if (this.morph < 1) {
      this.morph = Math.min(1, (performance.now() - this.morphStart) / 220);
      const a = resample(this.from, n);
      const b = resample(this.to, n);
      const k = this.ease(this.morph);
      values = b.map((v, i) => a[i] + (v - a[i]) * k);
      this.schedule();
    } else {
      values = resample(this.to, n);
    }
    const t = this.dragging ?? this.current;
    const played = this.duration ? t / this.duration : 0;
    drawBars(ctx, values, w, hgt, this.bar, this.gap, this.colors, played, this.hover);
  }
}

/**
 * Calcula ~200 picos y la duración decodificando el archivo con Web Audio.
 * Si el archivo es enorme o el navegador se queda sin memoria, devuelve null
 * y la canción se guarda sin forma de onda.
 */
export async function analyzeFile(file: File): Promise<{ peaks: number[] | null; durationS: number | null }> {
  let durationS: number | null = null;
  if (file.size <= 80 * 1024 * 1024) {
    try {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new Ctx();
      try {
        const audio = await ctx.decodeAudioData(await file.arrayBuffer());
        durationS = audio.duration;
        const ch = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i));
        const n = 200;
        const size = audio.length / n;
        const peaks: number[] = [];
        let global = 0;
        for (let i = 0; i < n; i++) {
          let max = 0;
          const end = Math.min(audio.length, Math.floor((i + 1) * size));
          for (let s = Math.floor(i * size); s < end; s += 4) {
            for (const c of ch) max = Math.max(max, Math.abs(c[s]));
          }
          peaks.push(max);
          global = Math.max(global, max);
        }
        return { peaks: peaks.map((p) => Math.round((global ? p / global : 0) * 1000) / 1000), durationS };
      } finally {
        void ctx.close();
      }
    } catch {
      /* formato no decodificable aquí o sin memoria: se sigue sin picos */
    }
  }
  durationS = await durationFromElement(file);
  return { peaks: null, durationS };
}

function durationFromElement(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const a = new Audio();
    a.preload = 'metadata';
    const done = (v: number | null) => {
      URL.revokeObjectURL(url);
      resolve(v);
    };
    a.onloadedmetadata = () => done(Number.isFinite(a.duration) ? a.duration : null);
    a.onerror = () => done(null);
    setTimeout(() => done(null), 8000);
    a.src = url;
  });
}
