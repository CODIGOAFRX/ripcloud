// Siembra la cuenta demo de RIPCLOUD.
//
//   npm run seed:demo              → D1 y R2 locales (.wrangler/)
//   npm run seed:demo -- --remote  → D1 y R2 de Cloudflare (producción)
//
// Todas las pistas se sintetizan aquí mismo, muestra a muestra, sin samples ni
// grabaciones de terceros. Se escriben como WAV y ffmpeg las codifica a MP3.
// Los picos de la forma de onda se calculan del PCM, igual que hace el cliente.

import { spawnSync } from 'node:child_process';
import { pbkdf2Sync, randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { ROOT, sqlString, wrangler } from './lib.mjs';

const REMOTE = process.argv.includes('--remote');
const WHERE = REMOTE ? '--remote' : '--local';
const OUT = join(ROOT, 'scripts', '.demo-audio');
const SR = 44100;
const PEAKS = 200;
const COMMENT = 'Pista de demostración sintetizada por RIPCLOUD. Sin derechos de terceros.';

mkdirSync(OUT, { recursive: true });

// ───────────────────────── utilidades de síntesis ─────────────────────────

/** Generador pseudoaleatorio con semilla: cada pista suena igual en cada siembra. */
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const mtof = (m) => 440 * 2 ** ((m - 69) / 12);
const TAU = Math.PI * 2;

function buffer(seconds) {
  return new Float32Array(Math.round(seconds * SR));
}

/** Filtro de estado variable (Chamberlin): paso bajo con resonancia. */
function svf() {
  let low = 0;
  let band = 0;
  return (x, cutoff, q = 0.7) => {
    const f = 2 * Math.sin((Math.PI * Math.min(cutoff, SR / 6)) / SR);
    const damp = 1 / q;
    low += f * band;
    const high = x - low - damp * band;
    band += f * high;
    return { low, band, high };
  };
}

function onePoleLP(coef) {
  let y = 0;
  return (x) => (y += coef * (x - y));
}

/** Reverberación de Schroeder/Freeverb reducida (4 peines + 2 pasatodo). */
function reverb(input, { mix = 0.3, room = 0.84, damp = 0.25 } = {}) {
  const combs = [1116, 1188, 1277, 1356].map((n) => ({ buf: new Float32Array(n), i: 0, store: 0 }));
  const aps = [556, 441].map((n) => ({ buf: new Float32Array(n), i: 0 }));
  const out = new Float32Array(input.length);
  for (let n = 0; n < input.length; n++) {
    const x = input[n] * 0.2;
    let acc = 0;
    for (const c of combs) {
      const y = c.buf[c.i];
      c.store = y * (1 - damp) + c.store * damp;
      c.buf[c.i] = x + c.store * room;
      c.i = (c.i + 1) % c.buf.length;
      acc += y;
    }
    for (const a of aps) {
      const b = a.buf[a.i];
      a.buf[a.i] = acc + b * 0.5;
      acc = b - acc;
      a.i = (a.i + 1) % a.buf.length;
    }
    out[n] = input[n] * (1 - mix) + acc * mix * 3;
  }
  return out;
}

function delay(input, seconds, feedback, mix) {
  const len = Math.round(seconds * SR);
  const line = new Float32Array(len);
  const out = new Float32Array(input.length);
  const tone = onePoleLP(0.35);
  let i = 0;
  for (let n = 0; n < input.length; n++) {
    const d = line[i];
    line[i] = input[n] + tone(d) * feedback;
    i = (i + 1) % len;
    out[n] = input[n] + d * mix;
  }
  return out;
}

function fade(buf, inS, outS) {
  const a = Math.round(inS * SR);
  const b = Math.round(outS * SR);
  for (let n = 0; n < a && n < buf.length; n++) buf[n] *= n / a;
  for (let n = 0; n < b && n < buf.length; n++) buf[buf.length - 1 - n] *= n / b;
  return buf;
}

function normalize(buf, peakDb = -1) {
  let max = 0;
  for (const v of buf) max = Math.max(max, Math.abs(v));
  const target = 10 ** (peakDb / 20);
  const g = max > 0 ? target / max : 1;
  for (let n = 0; n < buf.length; n++) buf[n] = Math.tanh(buf[n] * g * 1.05) / Math.tanh(1.05);
  return buf;
}

/** Suma una nota con envolvente ADSR y un oscilador dado. */
function note(buf, { start, dur, freq, amp, osc = 'sine', a = 0.01, d = 0.1, s = 0.7, r = 0.2, detune = 0, cutoff = 0, q = 0.8, env2 = 0 }) {
  const n0 = Math.round(start * SR);
  const total = Math.round((dur + r) * SR);
  const filt = cutoff ? svf() : null;
  let ph = 0;
  let ph2 = 0.25;
  const f2 = freq * 2 ** (detune / 1200);
  for (let k = 0; k < total; k++) {
    const n = n0 + k;
    if (n >= buf.length) break;
    if (n < 0) continue;
    const t = k / SR;
    let e;
    if (t < a) e = t / a;
    else if (t < a + d) e = 1 - (1 - s) * ((t - a) / d);
    else if (t < dur) e = s;
    else e = s * Math.max(0, 1 - (t - dur) / r);
    ph = (ph + freq / SR) % 1;
    ph2 = (ph2 + f2 / SR) % 1;
    let v = wave(osc, ph);
    if (detune) v = (v + wave(osc, ph2)) * 0.5;
    if (filt) {
      const c = cutoff * (1 + env2 * Math.exp(-t * 18));
      v = filt(v, c, q).low;
    }
    buf[n] += v * e * amp;
  }
}

function wave(osc, ph) {
  switch (osc) {
    case 'saw':
      return 2 * ph - 1;
    case 'square':
      return ph < 0.5 ? 1 : -1;
    case 'tri':
      return 1 - 4 * Math.abs(ph - 0.5);
    case 'epiano':
      return Math.sin(TAU * ph) * 0.8 + Math.sin(TAU * ph * 2) * 0.15 + Math.sin(TAU * ph * 3) * 0.05;
    default:
      return Math.sin(TAU * ph);
  }
}

/** Piano aditivo: parciales ligeramente inarmónicos con caída exponencial. */
function piano(buf, start, freq, amp, length = 2.5) {
  const n0 = Math.round(start * SR);
  const total = Math.round(length * SR);
  const partials = [1, 2.003, 3.01, 4.02, 5.04];
  const gains = [1, 0.45, 0.22, 0.1, 0.05];
  for (let k = 0; k < total; k++) {
    const n = n0 + k;
    if (n >= buf.length) break;
    const t = k / SR;
    let v = 0;
    for (let p = 0; p < partials.length; p++) {
      v += Math.sin(TAU * freq * partials[p] * t) * gains[p] * Math.exp(-t * (1.6 + p * 1.1));
    }
    const attack = Math.min(1, t / 0.004);
    buf[n] += v * amp * attack;
  }
}

function kick(buf, start, amp = 0.9) {
  const n0 = Math.round(start * SR);
  let ph = 0;
  for (let k = 0; k < SR * 0.45; k++) {
    const n = n0 + k;
    if (n >= buf.length) break;
    const t = k / SR;
    const f = 48 + 110 * Math.exp(-t * 28);
    ph += f / SR;
    buf[n] += Math.sin(TAU * ph) * Math.exp(-t * 7) * amp;
  }
}

function noiseHit(buf, start, { amp, decay, hp = 0, lp = 0, tone = 0, toneAmp = 0, rand }) {
  const n0 = Math.round(start * SR);
  const f = svf();
  const total = Math.round(Math.min(1, 6 / decay) * SR);
  for (let k = 0; k < total; k++) {
    const n = n0 + k;
    if (n >= buf.length) break;
    const t = k / SR;
    const x = rand() * 2 - 1;
    const res = f(x, lp || hp || 4000, 0.9);
    let v = hp ? res.high : lp ? res.low : x;
    if (tone) v += Math.sin(TAU * tone * t) * toneAmp;
    buf[n] += v * Math.exp(-t * decay) * amp;
  }
}

// ───────────────────────── las pistas ─────────────────────────

/** 1 · Ambient: acordes de pad con filtro que respira y destellos agudos. */
function bruma() {
  const len = 96;
  const buf = buffer(len);
  const r = rng(11);
  const chords = [
    [48, 55, 59, 64, 67],
    [45, 52, 57, 60, 64, 71],
    [41, 48, 53, 57, 64],
    [43, 50, 55, 59, 64],
  ];
  const step = 12;
  for (let c = 0; c * step < len; c++) {
    for (const m of chords[c % chords.length]) {
      note(buf, { start: c * step, dur: step + 1, freq: mtof(m), amp: 0.09, osc: 'saw', detune: 9, a: 4, d: 1, s: 1, r: 4, cutoff: 650 + r() * 400, q: 0.9 });
    }
  }
  for (let t = 3; t < len - 6; t += 2.5 + r() * 3) {
    const m = [76, 79, 81, 83, 84, 86, 88][Math.floor(r() * 7)];
    note(buf, { start: t, dur: 0.2, freq: mtof(m), amp: 0.05, osc: 'sine', a: 0.005, d: 0.4, s: 0.2, r: 1.8 });
  }
  // Filtro general que respira con un LFO lento.
  const f = svf();
  for (let n = 0; n < buf.length; n++) {
    const lfo = 0.5 + 0.5 * Math.sin((TAU * n) / SR / 16);
    buf[n] = f(buf[n], 900 + lfo * 2200, 0.8).low;
  }
  return fade(reverb(buf, { mix: 0.45, room: 0.88 }), 6, 8);
}

/** 2 · Lo-fi a 80 BPM con dos mezclas: la segunda lleva más bajo, teclas más oscuras y melodía. */
function calleSombra(mix) {
  const bpm = 80;
  const beat = 60 / bpm;
  const bars = 24;
  const len = bars * 4 * beat;
  const buf = buffer(len);
  const keys = buffer(len);
  const r = rng(22);
  const swing = beat * 0.08;
  const prog = [
    [50, 53, 57, 60, 64],
    [43, 53, 55, 59, 62],
    [48, 52, 55, 59, 62],
    [45, 52, 55, 60, 64],
  ];
  for (let bar = 0; bar < bars; bar++) {
    const t0 = bar * 4 * beat;
    const chord = prog[bar % 4];
    // Teclas eléctricas: acorde en el 1 y anticipación en el "y" del 3.
    for (const [off, d] of [[0, 2.2], [2.5, 1.2]]) {
      for (const m of chord.slice(1)) {
        note(keys, { start: t0 + off * beat + r() * 0.015, dur: d * beat, freq: mtof(m), amp: 0.07, osc: 'epiano', a: 0.005, d: 0.6, s: 0.45, r: 0.4 });
      }
    }
    // Bajo.
    const root = chord[0] - 12;
    note(buf, { start: t0, dur: 1.6 * beat, freq: mtof(root), amp: mix === 2 ? 0.42 : 0.3, osc: 'sine', a: 0.01, d: 0.3, s: 0.8, r: 0.1 });
    note(buf, { start: t0 + 2.5 * beat, dur: 1.2 * beat, freq: mtof(root + (bar % 2 ? 7 : 12)), amp: mix === 2 ? 0.36 : 0.26, osc: 'sine', a: 0.01, d: 0.3, s: 0.8, r: 0.1 });
    if (bar < 2) continue; // intro solo con teclas y bajo
    // Batería.
    kick(buf, t0, 0.8);
    kick(buf, t0 + 2.5 * beat + swing, 0.6);
    if (mix === 2 && bar % 2) kick(buf, t0 + 3.5 * beat + swing, 0.45);
    for (const b of [1, 3]) noiseHit(buf, t0 + b * beat, { amp: 0.3, decay: 16, lp: 3200, tone: 185, toneAmp: 0.5, rand: r });
    const hats = mix === 2 ? 16 : 8;
    for (let h = 0; h < hats; h++) {
      const sub = (4 * beat) / hats;
      const sw = h % 2 ? swing : 0;
      noiseHit(buf, t0 + h * sub + sw, { amp: (h % 2 ? 0.05 : 0.09) * (mix === 2 ? 0.8 : 1), decay: 55, hp: 7000, rand: r });
    }
    // Melodía solo en la mezcla 2, en la segunda mitad.
    if (mix === 2 && bar >= 12) {
      const scale = [62, 65, 67, 69, 72, 74];
      for (let s = 0; s < 4; s++) {
        if (r() < 0.35) continue;
        note(buf, { start: t0 + s * beat + (r() < 0.5 ? 0.5 * beat : 0), dur: 0.45 * beat, freq: mtof(scale[Math.floor(r() * scale.length)] + 12), amp: 0.06, osc: 'tri', a: 0.01, d: 0.2, s: 0.5, r: 0.3 });
      }
    }
  }
  // Teclas más oscuras en la mezcla 2.
  const lp = onePoleLP(mix === 2 ? 0.12 : 0.3);
  for (let n = 0; n < buf.length; n++) buf[n] += lp(keys[n]);
  // Crujido de vinilo.
  for (let n = 0; n < buf.length; n++) {
    if (r() < 0.0004) buf[n] += (r() - 0.5) * 0.25;
    buf[n] += (r() - 0.5) * 0.006;
  }
  return fade(reverb(buf, { mix: mix === 2 ? 0.3 : 0.18, room: 0.8 }), 0.5, 4);
}

/** 3 · Arpegio de semicorcheas con eco y subgrave. */
function escalera() {
  const bpm = 112;
  const s16 = 60 / bpm / 4;
  const bars = 32;
  const len = bars * 16 * s16 + 3;
  const buf = buffer(len);
  const chords = [
    [57, 60, 64, 69],
    [53, 57, 60, 65],
    [48, 52, 55, 60],
    [55, 59, 62, 67],
  ];
  const pattern = [0, 1, 2, 3, 4, 3, 2, 1, 0, 2, 4, 6, 5, 3, 2, 1];
  for (let bar = 0; bar < bars; bar++) {
    const chord = chords[Math.floor(bar / 2) % 4];
    const t0 = bar * 16 * s16;
    const open = 600 + 2600 * (0.5 - 0.5 * Math.cos((TAU * bar) / 16));
    for (let i = 0; i < 16; i++) {
      const idx = pattern[i];
      const m = chord[idx % 4] + 12 * Math.floor(idx / 4);
      note(buf, { start: t0 + i * s16, dur: s16 * 0.6, freq: mtof(m), amp: 0.16, osc: 'square', a: 0.002, d: 0.12, s: 0.25, r: 0.08, cutoff: open, q: 1.6, env2: 1.2 });
    }
    if (bar >= 4) note(buf, { start: t0, dur: 16 * s16 * 0.95, freq: mtof(chord[0] - 24), amp: 0.3, osc: 'sine', a: 0.05, d: 0.2, s: 0.9, r: 0.3 });
  }
  return fade(reverb(delay(buf, s16 * 3, 0.45, 0.5), { mix: 0.2 }), 1, 4);
}

/** 4 · Drone grave con batidos, viento filtrado y campanas inarmónicas. */
function zumbido() {
  const len = 104;
  const buf = buffer(len);
  const r = rng(44);
  const f = svf();
  const base = [33, 40, 45];
  const phases = base.map(() => [0, 0]);
  for (let n = 0; n < buf.length; n++) {
    const t = n / SR;
    let v = 0;
    base.forEach((m, i) => {
      const fr = mtof(m);
      phases[i][0] = (phases[i][0] + fr / SR) % 1;
      phases[i][1] = (phases[i][1] + (fr + 0.35 + i * 0.2) / SR) % 1;
      const swell = 0.6 + 0.4 * Math.sin(TAU * t * (0.03 + i * 0.011) + i);
      v += (Math.sin(TAU * phases[i][0]) + Math.sin(TAU * phases[i][1])) * 0.16 * swell;
    });
    const wind = f(r() * 2 - 1, 300 + 900 * (0.5 + 0.5 * Math.sin(TAU * t * 0.045)), 2.5).band;
    buf[n] = v + wind * 0.05;
  }
  for (let t = 6; t < len - 8; t += 7 + r() * 5) {
    const fr = mtof(69 + Math.floor(r() * 12));
    for (const [ratio, g] of [[1, 1], [2.76, 0.5], [5.4, 0.25], [8.93, 0.12]]) {
      note(buf, { start: t, dur: 0.05, freq: fr * ratio, amp: 0.05 * g, osc: 'sine', a: 0.003, d: 0.05, s: 1, r: 4 });
    }
  }
  return fade(reverb(buf, { mix: 0.4, room: 0.9 }), 8, 10);
}

/** 5 · Vals lento de piano aditivo. */
function domingo() {
  const bpm = 72;
  const beat = 60 / bpm;
  const bars = 25;
  const len = bars * 3 * beat + 3;
  const buf = buffer(len);
  const r = rng(55);
  const prog = [
    [43, 59, 62, 67],
    [40, 55, 59, 64],
    [36, 55, 60, 64],
    [38, 54, 57, 62],
  ];
  const melody = [74, 76, 79, 76, 74, 71, 72, 74, 67, 69, 71, 72];
  let mi = 0;
  for (let bar = 0; bar < bars; bar++) {
    const t0 = bar * 3 * beat;
    const chord = prog[bar % 4];
    piano(buf, t0, mtof(chord[0]), 0.28, 3);
    for (const b of [1, 2]) for (const m of chord.slice(1)) piano(buf, t0 + b * beat + r() * 0.01, mtof(m), 0.07, 1.6);
    if (bar >= 2 && bar < bars - 1) {
      piano(buf, t0 + r() * 0.02, mtof(melody[mi++ % melody.length]), 0.2, 2.6);
      if (r() < 0.6) piano(buf, t0 + 2 * beat, mtof(melody[mi++ % melody.length]), 0.14, 1.8);
    }
  }
  return fade(reverb(buf, { mix: 0.32, room: 0.86, damp: 0.4 }), 0.2, 5);
}

/** 6 · Techno mínimo a 124 BPM con bajo ácido y barrido de filtro. */
function pulso() {
  const bpm = 124;
  const beat = 60 / bpm;
  const bars = 32;
  const len = bars * 4 * beat;
  const buf = buffer(len);
  const bass = buffer(len);
  const r = rng(66);
  const seq = [36, 36, 48, 36, 39, 36, 46, 36, 36, 43, 36, 48, 36, 41, 36, 46];
  for (let bar = 0; bar < bars; bar++) {
    const t0 = bar * 4 * beat;
    for (let b = 0; b < 4; b++) {
      if (bar < 30) kick(buf, t0 + b * beat, 0.85);
      if (bar >= 4) noiseHit(buf, t0 + (b + 0.5) * beat, { amp: 0.11, decay: 40, hp: 8000, rand: r });
      if (bar >= 8 && (b === 1 || b === 3)) {
        for (const o of [0, 0.011, 0.023]) noiseHit(buf, t0 + b * beat + o, { amp: 0.13, decay: 30, lp: 1600, rand: r });
      }
    }
    if (bar >= 2) {
      for (let i = 0; i < 16; i++) {
        if (i % 4 === 0 && r() < 0.3) continue;
        note(bass, { start: t0 + (i * beat) / 4, dur: beat / 4.5, freq: mtof(seq[i]), amp: 0.22, osc: 'saw', a: 0.002, d: 0.08, s: 0.5, r: 0.03 });
      }
    }
  }
  const f = svf();
  for (let n = 0; n < buf.length; n++) {
    const t = n / SR;
    const sweep = 250 + 1800 * (0.5 - 0.5 * Math.cos((TAU * t) / 30));
    buf[n] += Math.tanh(f(bass[n], sweep, 4).low * 2.2) * 0.32;
  }
  return fade(buf, 0.02, 3);
}

// ───────────────────────── WAV, MP3 y picos ─────────────────────────

function writeWav(path, samples) {
  const data = Buffer.alloc(samples.length * 2);
  for (let i = 0; i < samples.length; i++) {
    data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), i * 2);
  }
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(SR, 24);
  h.writeUInt32LE(SR * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(data.length, 40);
  writeFileSync(path, Buffer.concat([h, data]));
}

function encodeMp3(wav, mp3, title, artist) {
  const res = spawnSync(
    'ffmpeg',
    ['-y', '-loglevel', 'error', '-i', wav, '-c:a', 'libmp3lame', '-b:a', '160k', '-ar', String(SR),
      '-metadata', `title=${title}`, '-metadata', `artist=${artist}`, '-metadata', 'album=RIPCLOUD · demo',
      '-metadata', `comment=${COMMENT}`, mp3],
    { stdio: 'inherit' },
  );
  if (res.status !== 0) throw new Error(`ffmpeg no pudo codificar ${wav}. ¿Está ffmpeg en el PATH?`);
}

/** Mismo cálculo que el cliente: máximo absoluto por tramo, normalizado al máximo global. */
function peaksOf(samples) {
  const out = [];
  const size = samples.length / PEAKS;
  let global = 0;
  for (let i = 0; i < PEAKS; i++) {
    let max = 0;
    const end = Math.min(samples.length, Math.floor((i + 1) * size));
    for (let n = Math.floor(i * size); n < end; n++) max = Math.max(max, Math.abs(samples[n]));
    out.push(max);
    global = Math.max(global, max);
  }
  return out.map((p) => Math.round((global ? p / global : 0) * 1000) / 1000);
}

// ───────────────────────── portadas ─────────────────────────
// Composiciones abstractas propias (formas y una línea de texto), rasterizadas con sharp a WebP.

const FONT = `font-family="Segoe UI, Helvetica, Arial, sans-serif"`;
const COVERS = {
  // Álbum: líneas de marea apiladas bajo un sol bajo.
  'mareas-bajas': () => {
    const lines = Array.from({ length: 11 }, (_, i) => {
      const y = 640 + i * 42;
      const w = 1040 - Math.abs(Math.sin(i * 1.7)) * 520;
      return `<rect x="${(1200 - w) / 2}" y="${y}" width="${w}" height="10" rx="5" fill="#E9E4D8" opacity="${(0.95 - i * 0.07).toFixed(2)}"/>`;
    }).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200">
      <rect width="1200" height="1200" fill="#1F3A57"/>
      <circle cx="600" cy="600" r="230" fill="#E8833A"/>
      <rect y="600" width="1200" height="600" fill="#1F3A57"/>
      ${lines}
      <text x="96" y="150" ${FONT} font-size="64" font-weight="700" letter-spacing="-1" fill="#E9E4D8">mareas bajas</text>
      <text x="96" y="214" ${FONT} font-size="34" fill="#E9E4D8" opacity="0.7">Ana Corral y amigos</text>
    </svg>`;
  },
  // Single 1: bloques de sombra de una calle a mediodía.
  'calle-sombra': () => `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200">
      <rect width="1200" height="1200" fill="#D9A43A"/>
      <rect x="0" y="0" width="420" height="1200" fill="#181512"/>
      <rect x="420" y="0" width="300" height="760" fill="#181512"/>
      <rect x="720" y="0" width="140" height="420" fill="#181512"/>
      <polygon points="420,760 720,760 1200,1200 420,1200" fill="#B5832A"/>
      <text x="80" y="1090" ${FONT} font-size="76" font-weight="800" letter-spacing="-2" fill="#D9A43A">calle</text>
      <text x="80" y="1160" ${FONT} font-size="76" font-weight="800" letter-spacing="-2" fill="#D9A43A">sombra</text>
    </svg>`,
  // Single 2: anillos concéntricos como un pulso.
  'pulso-404': () => {
    const rings = Array.from({ length: 9 }, (_, i) =>
      `<circle cx="760" cy="520" r="${60 + i * 70}" fill="none" stroke="#F2E6E1" stroke-width="${i % 3 === 0 ? 14 : 4}" opacity="${(1 - i * 0.09).toFixed(2)}"/>`,
    ).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200">
      <rect width="1200" height="1200" fill="#B8322C"/>
      ${rings}
      <circle cx="760" cy="520" r="34" fill="#F2E6E1"/>
      <text x="80" y="1110" ${FONT} font-size="150" font-weight="800" letter-spacing="-5" fill="#F2E6E1">404</text>
    </svg>`;
  },
};

async function makeCover(name) {
  const file = join(OUT, `cover-${name}.webp`);
  await sharp(Buffer.from(COVERS[name]())).webp({ quality: 84 }).toFile(file);
  return file;
}

// ───────────────────────── catálogo de la demo ─────────────────────────

const SONGS = [
  { slug: 'pulso-404', title: 'Pulso 404', artist: 'Los Tejados', versions: [{ label: 'Original', make: pulso }] },
  { slug: 'domingo-lento', title: 'Domingo lento', artist: 'Ana Corral', versions: [{ label: 'Original', make: domingo }] },
  { slug: 'zumbido-de-nevera', title: 'Zumbido de nevera', artist: 'Colectivo Frío', versions: [{ label: 'Original', make: zumbido }] },
  { slug: 'escalera-de-cristal', title: 'Escalera de cristal', artist: 'Marta Ibarra', versions: [{ label: 'Original', make: escalera }] },
  {
    slug: 'calle-sombra',
    title: 'Calle Sombra',
    artist: 'Los Tejados',
    versions: [
      { label: 'Mezcla 1', make: () => calleSombra(1) },
      { label: 'Mezcla 2', make: () => calleSombra(2) },
    ],
  },
  { slug: 'bruma-sobre-el-puerto', title: 'Bruma sobre el puerto', artist: 'Ana Corral', versions: [{ label: 'Original', make: bruma }] },
];

const PLAYLIST = { name: 'Para empezar', songs: ['calle-sombra', 'escalera-de-cristal', 'bruma-sobre-el-puerto', 'domingo-lento'] };
const RELEASES = [
  { title: 'Mareas bajas', kind: 'album', date: '2026-10-17', cover: 'mareas-bajas', songs: ['bruma-sobre-el-puerto', 'domingo-lento', 'zumbido-de-nevera'] },
  { title: 'Singles de invierno', kind: 'singles', date: '2027-01-15', cover: null, songs: ['calle-sombra', 'pulso-404'] },
];
const SONG_COVERS = { 'calle-sombra': 'calle-sombra', 'pulso-404': 'pulso-404' };

const id = () => randomUUID().replace(/-/g, '');

console.log(`Sembrando la cuenta demo (${REMOTE ? 'remoto' : 'local'})…`);
wrangler(['d1', 'migrations', 'apply', 'ripcloud-db', WHERE]);

const t0 = Date.now() - 3600_000;
const sql = [];
const demoId = id();
const salt = randomBytes(16);
const hash = pbkdf2Sync('demo', salt, 100_000, 32, 'sha256').toString('hex');
let used = 0;

// Limpia cualquier siembra anterior.
const demoSub = `(SELECT id FROM users WHERE username = 'demo')`;
sql.push(
  `DELETE FROM playlist_items WHERE playlist_id IN (SELECT id FROM playlists WHERE user_id IN ${demoSub});`,
  `DELETE FROM playlists WHERE user_id IN ${demoSub};`,
  `DELETE FROM release_items WHERE release_id IN (SELECT id FROM releases WHERE user_id IN ${demoSub});`,
  `DELETE FROM releases WHERE user_id IN ${demoSub};`,
  `DELETE FROM shares WHERE user_id IN ${demoSub};`,
  `DELETE FROM versions WHERE user_id IN ${demoSub};`,
  `DELETE FROM songs WHERE user_id IN ${demoSub};`,
  `DELETE FROM uploads WHERE user_id IN ${demoSub};`,
  `DELETE FROM sessions WHERE user_id IN ${demoSub};`,
  `DELETE FROM users WHERE username = 'demo';`,
);

/** Sube una portada a R2 y devuelve su clave y tamaño. */
async function uploadCover(name) {
  const file = await makeCover(name);
  const key = `covers/${demoId}/${id()}`;
  wrangler(['r2', 'object', 'put', `ripcloud-audio/${key}`, '--file', file, '--content-type', 'image/webp', WHERE], { capture: true });
  const size = statSync(file).size;
  used += size;
  console.log(`  ✓ portada «${name}» — ${(size / 1024).toFixed(0)} KB`);
  return { key, size };
}

const songIds = new Map();
const songCovers = new Map();
for (const [slug, name] of Object.entries(SONG_COVERS)) songCovers.set(slug, await uploadCover(name));
const songSql = [];
SONGS.forEach((song, si) => {
  const songId = id();
  songIds.set(song.slug, songId);
  let activeId = null;
  song.versions.forEach((v, vi) => {
    const started = Date.now();
    const samples = normalize(v.make());
    const base = `${song.slug}${song.versions.length > 1 ? `-${vi + 1}` : ''}`;
    const wav = join(OUT, `${base}.wav`);
    const mp3 = join(OUT, `${base}.mp3`);
    writeWav(wav, samples);
    encodeMp3(wav, mp3, song.title, song.artist);
    unlinkSync(wav);
    const size = statSync(mp3).size;
    used += size;
    const key = `demo/${base}.mp3`;
    wrangler(['r2', 'object', 'put', `ripcloud-audio/${key}`, '--file', mp3, '--content-type', 'audio/mpeg', WHERE], { capture: true });
    const versionId = id();
    activeId = versionId; // la última versión queda activa
    const duration = Math.round((samples.length / SR) * 100) / 100;
    songSql.push(
      `INSERT INTO versions (id, song_id, user_id, label, r2_key, size_bytes, mime, duration_s, peaks, created_at) VALUES (${[
        versionId, songId, demoId, v.label, key, size, 'audio/mpeg', duration, JSON.stringify(peaksOf(samples)), t0 + si * 60_000 + vi * 1000,
      ].map(sqlString).join(', ')});`,
    );
    console.log(`  ✓ ${song.title} · ${v.label} — ${duration.toFixed(0)} s, ${(size / 1024 / 1024).toFixed(1)} MB (${Date.now() - started} ms)`);
  });
  sql.push(
    `INSERT INTO songs (id, user_id, title, artist, active_version_id, cover_key, cover_bytes, created_at) VALUES (${[
      songId, demoId, song.title, song.artist, activeId, songCovers.get(song.slug)?.key ?? null, songCovers.get(song.slug)?.size ?? 0, t0 + si * 60_000,
    ].map(sqlString).join(', ')});`,
  );
});

sql.push(...songSql);

const playlistId = id();
sql.push(`INSERT INTO playlists (id, user_id, name, created_at) VALUES (${[playlistId, demoId, PLAYLIST.name, t0].map(sqlString).join(', ')});`);
PLAYLIST.songs.forEach((slug, i) => {
  sql.push(`INSERT INTO playlist_items (playlist_id, song_id, position) VALUES (${[playlistId, songIds.get(slug), i].map(sqlString).join(', ')});`);
});
for (const [ri, rel] of RELEASES.entries()) {
  const relId = id();
  const cover = rel.cover ? await uploadCover(rel.cover) : null;
  sql.push(
    `INSERT INTO releases (id, user_id, title, kind, cover_key, cover_bytes, release_date, created_at) VALUES (${[
      relId, demoId, rel.title, rel.kind, cover?.key ?? null, cover?.size ?? 0, rel.date, t0 + ri * 1000,
    ].map(sqlString).join(', ')});`,
  );
  rel.songs.forEach((slug, i) => {
    sql.push(`INSERT INTO release_items (release_id, song_id, position) VALUES (${[relId, songIds.get(slug), i].map(sqlString).join(', ')});`);
  });
}

// Un enlace público de la playlist, para enseñar cómo suena sin cuenta.
const shareToken = randomBytes(12).toString('base64url');
sql.push(`INSERT INTO shares (token, user_id, kind, target_id, created_at) VALUES (${[shareToken, demoId, 'playlist', playlistId, t0].map(sqlString).join(', ')});`);

sql.splice(
  10,
  0,
  `INSERT INTO users (id, username, pass_hash, pass_salt, role, quota_bytes, used_bytes, created_at) VALUES (${[
    demoId, 'demo', hash, salt.toString('hex'), 'demo', 104857600, used, t0,
  ].map(sqlString).join(', ')});`,
);
const sqlFile = join(OUT, 'seed.sql');
writeFileSync(sqlFile, sql.join('\n') + '\n');
wrangler(['d1', 'execute', 'ripcloud-db', WHERE, '--file', sqlFile, '--yes'], { capture: true });

console.log(`\nListo: usuario «demo» (contraseña «demo»), ${SONGS.length} canciones, ${(used / 1024 / 1024).toFixed(1)} MB.`);
console.log(`Enlace público de la playlist: #/s/${shareToken}`);
