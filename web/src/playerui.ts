// Interfaz del reproductor: barra fija (mini en móvil) y vista "reproduciendo".
import { bigCover, songArt, type Art } from './art';
import { $, clear, h, icon, iconButton } from './dom';
import { time } from './format';
import { cycleRepeat, jumpTo, next, onPlayer, player, prev, seek, setShuffle, setVolume, switchVersion, toggleMute, togglePlay } from './player';
import { toast } from './ui';
import { WaveScrubber } from './waveform';

const bar = () => $('[data-player]');
const nowDialog = () => document.getElementById('now') as HTMLDialogElement;

let barScrub: WaveScrubber;
let nowScrub: WaveScrubber;
let scrubbingBar: number | null = null;
let barArtState: Art | null = null;
let scrubbingNow: number | null = null;

const refs = {} as {
  barArt: HTMLElement;
  nowArt: HTMLElement;
  barTitle: HTMLElement;
  barArtist: HTMLElement;
  barTrack: HTMLButtonElement;
  barCur: HTMLElement;
  barDur: HTMLElement;
  barPlay: HTMLButtonElement;
  barMobilePlay: HTMLButtonElement;
  barPrev: HTMLButtonElement;
  barNext: HTMLButtonElement;
  barShuffle: HTMLButtonElement;
  barRepeat: HTMLButtonElement;
  barVersion: HTMLSelectElement;
  barVersionWrap: HTMLElement;
  barLine: HTMLElement;
  volBtn: HTMLButtonElement;
  volRange: HTMLInputElement;
  nowTitle: HTMLElement;
  nowArtist: HTMLElement;
  nowSource: HTMLElement;
  nowVersions: HTMLElement;
  nowCur: HTMLElement;
  nowDur: HTMLElement;
  nowPlay: HTMLButtonElement;
  nowPrev: HTMLButtonElement;
  nowNext: HTMLButtonElement;
  nowShuffle: HTMLButtonElement;
  nowRepeat: HTMLButtonElement;
  nowQueue: HTMLElement;
  nowError: HTMLElement;
  nowVolBtn: HTMLButtonElement;
  nowVolRange: HTMLInputElement;
};

function transport(kind: 'bar' | 'now') {
  const shuffle = iconButton('shuffle', 'Aleatorio', { class: 'icon-btn toggle', 'aria-pressed': 'false', onclick: () => setShuffle(!player.shuffle) });
  const prevB = iconButton('prev', 'Anterior', { onclick: () => prev() });
  const play = h('button', { type: 'button', class: kind === 'now' ? 'play-btn play-btn--lg' : 'play-btn', 'aria-label': 'Reproducir', onclick: () => togglePlay() }, icon('play'));
  const nextB = iconButton('next', 'Siguiente', { onclick: () => next() });
  const repeat = iconButton('repeat', 'Repetir: no', { class: 'icon-btn toggle', 'aria-pressed': 'false', onclick: () => cycleRepeat() });
  return { shuffle, prev: prevB, play, next: nextB, repeat, el: h('div', { class: `transport transport--${kind}` }, shuffle, prevB, play, nextB, repeat) };
}

function volume() {
  const btn = iconButton('volume', 'Silenciar', { onclick: () => toggleMute() });
  const range = h('input', {
    type: 'range',
    class: 'range',
    min: 0,
    max: 100,
    step: 1,
    value: Math.round(player.volume * 100),
    'aria-label': 'Volumen',
    oninput: (e: Event) => setVolume(Number((e.target as HTMLInputElement).value) / 100),
  });
  return { btn, range, el: h('div', { class: 'volume' }, btn, range) };
}

export function mountPlayer(): void {
  const t = transport('bar');
  const vol = volume();
  barScrub = new WaveScrubber({
    label: 'Posición en la canción',
    onSeek: (s) => seek(s),
    onScrub: (s) => {
      scrubbingBar = s;
      renderTime();
    },
  });
  refs.barTitle = h('span', { class: 'pb-title' });
  refs.barArtist = h('span', { class: 'pb-artist' });
  refs.barArt = h('span', { class: 'pb-art', 'aria-hidden': 'true' });
  refs.barTrack = h(
    'button',
    { type: 'button', class: 'pb-track', onclick: openNow },
    refs.barArt,
    h('span', { class: 'pb-text' }, refs.barTitle, refs.barArtist),
  );
  refs.barCur = h('span', { class: 'pb-time' }, '0:00');
  refs.barDur = h('span', { class: 'pb-time pb-time--end' }, '0:00');
  refs.barVersion = h('select', {
    class: 'select',
    'aria-label': 'Versión',
    onchange: (e: Event) => switchVersion((e.target as HTMLSelectElement).value),
  });
  refs.barVersionWrap = h('label', { class: 'pb-version' }, h('span', { class: 'sr-only' }, 'Versión'), refs.barVersion);
  refs.barMobilePlay = h('button', { type: 'button', class: 'pb-mobile-play', 'aria-label': 'Reproducir', onclick: () => togglePlay() }, icon('play'));
  refs.barLine = h('div', { class: 'pb-line', 'aria-hidden': 'true' });
  Object.assign(refs, {
    barPlay: t.play,
    barPrev: t.prev,
    barNext: t.next,
    barShuffle: t.shuffle,
    barRepeat: t.repeat,
    volBtn: vol.btn,
    volRange: vol.range,
  });

  clear(
    bar(),
    refs.barLine,
    refs.barTrack,
    h('div', { class: 'pb-center' }, t.el, h('div', { class: 'pb-wave' }, refs.barCur, barScrub.el, refs.barDur)),
    h(
      'div',
      { class: 'pb-right' },
      refs.barVersionWrap,
      vol.el,
      iconButton('queue', 'Abrir reproducción y cola', { onclick: openNow }),
    ),
    refs.barMobilePlay,
  );

  mountNow();

  onPlayer('track', renderTrack);
  onPlayer('state', renderState);
  onPlayer('time', renderTime);
  onPlayer('queue', renderQueue);
  onPlayer('error', () => {
    if (player.error) toast(player.error, 'error');
    renderState();
  });
  renderTrack();
  renderState();
}

function mountNow(): void {
  const d = nowDialog();
  const t = transport('now');
  const vol = volume();
  nowScrub = new WaveScrubber({
    label: 'Posición en la canción',
    bar: 3,
    gap: 2,
    onSeek: (s) => seek(s),
    onScrub: (s) => {
      scrubbingNow = s;
      renderTime();
    },
  });
  refs.nowArt = h('div', { class: 'now-art' });
  // El foco inicial va al título (sin anillo): el lector anuncia qué suena.
  refs.nowTitle = h('h2', { class: 'now-title', id: 'now-title', tabindex: -1, autofocus: true });
  refs.nowArtist = h('p', { class: 'now-artist' });
  refs.nowSource = h('span', { class: 'now-source' });
  refs.nowVersions = h('fieldset', { class: 'versions-seg' });
  refs.nowCur = h('span', { class: 'pb-time' }, '0:00');
  refs.nowDur = h('span', { class: 'pb-time pb-time--end' }, '0:00');
  refs.nowQueue = h('ol', { class: 'queue', role: 'list' });
  refs.nowError = h('p', { class: 'now-error', role: 'alert' });
  Object.assign(refs, {
    nowPlay: t.play,
    nowPrev: t.prev,
    nowNext: t.next,
    nowShuffle: t.shuffle,
    nowRepeat: t.repeat,
    nowVolBtn: vol.btn,
    nowVolRange: vol.range,
  });
  d.setAttribute('aria-labelledby', 'now-title');
  d.setAttribute('closedby', 'any');
  clear(
    d,
    h(
      'div',
      { class: 'now-inner' },
      h(
        'header',
        { class: 'now-head' },
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Cerrar reproducción', onclick: () => d.close() }, icon('chevronDown')),
        h('div', { class: 'now-head-text' }, h('span', { class: 'now-kicker' }, 'Reproduciendo'), refs.nowSource),
      ),
      h(
        'div',
        { class: 'now-main' },
        h('div', { class: 'now-top' }, refs.nowArt, h('div', { class: 'now-top-text' }, h('div', { class: 'now-meta' }, refs.nowTitle, refs.nowArtist), refs.nowVersions)),
        h('div', { class: 'now-wave' }, nowScrub.el),
        h('div', { class: 'now-times' }, refs.nowCur, refs.nowDur),
        t.el,
        h('div', { class: 'now-volume' }, vol.el),
        refs.nowError,
      ),
      h('section', { class: 'now-queue', 'aria-labelledby': 'queue-title' }, h('h3', { class: 'section-title', id: 'queue-title' }, 'A continuación'), refs.nowQueue),
    ),
  );
  attachNowSwipeDismiss(d);
}

let nowAnim: Animation | null = null;

function cancelNowAnim(d: HTMLDialogElement): void {
  if (nowAnim) {
    nowAnim.cancel();
    nowAnim = null;
  }
  d.classList.remove('is-swiping', 'is-closing');
  d.style.transform = '';
  d.style.removeProperty('--swipe-backdrop');
}

/**
 * En vista móvil (<= 899 px) o táctil, arrastrar hacia abajo desde la portada o cabecera
 * desplaza la hoja y la cierra con una salida fluida desde la posición donde sueltas.
 */
function attachNowSwipeDismiss(d: HTMLDialogElement): void {
  const isMobileLayout = () => window.matchMedia('(max-width: 899px)').matches;
  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const canStartFrom = (target: EventTarget | null) => {
    if (!(target instanceof Element)) return false;
    if (d.scrollTop > 0) return false;
    if (target.closest('button, input, label, a, .scrubber')) return false;
    return Boolean(target.closest('.now-art, .now-head, .now-top'));
  };

  d.addEventListener('close', () => {
    if (!d.classList.contains('is-closing')) cancelNowAnim(d);
  });

  const startGesture = (startX: number, startY: number) => {
    let state: 'pending' | 'dragging' | 'aborted' = 'pending';
    let lastY = startY;
    let lastT = performance.now();
    let velocity = 0;
    let offset = 0;

    const move = (x: number, y: number, prevent: () => void) => {
      if (state === 'aborted') return;
      const dx = x - startX;
      const dy = y - startY;
      if (state === 'pending') {
        if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
        if (dy > 6 && dy > Math.abs(dx) * 1.2 && d.scrollTop <= 0) {
          cancelNowAnim(d);
          state = 'dragging';
          d.classList.add('is-swiping');
        } else {
          state = 'aborted';
          return;
        }
      }
      prevent();
      const now = performance.now();
      const dt = now - lastT;
      if (dt > 0) velocity = velocity * 0.35 + ((y - lastY) / dt) * 0.65;
      lastY = y;
      lastT = now;
      offset = Math.max(0, dy);
      const progress = Math.min(1, offset / Math.max(1, window.innerHeight));
      d.style.transform = `translateY(${offset}px)`;
      d.style.setProperty('--swipe-backdrop', String(Math.max(0, 1 - progress * 1.15)));
    };

    const end = (cancelled: boolean) => {
      if (state !== 'dragging') return;
      const vh = Math.max(1, window.innerHeight);
      const threshold = Math.min(140, vh * 0.22);
      const shouldClose = !cancelled && (offset >= threshold || (velocity > 0.45 && offset >= 32));
      const reduce = reducedMotion();

      if (shouldClose) {
        if (reduce) {
          cancelNowAnim(d);
          d.close();
          return;
        }
        const ratio = Math.max(0, vh - offset) / vh;
        const base = 240 + ratio * 120;
        const duration = Math.round(Math.max(190, Math.min(340, velocity > 0.8 ? base * 0.72 : base)));
        d.classList.add('is-closing');
        d.style.setProperty('--close-dur', `${duration}ms`);
        d.style.setProperty('--swipe-backdrop', '0');
        d.style.transform = 'translateY(100%)';
        const anim = d.animate(
          [{ transform: `translateY(${offset}px)` }, { transform: 'translateY(100%)' }],
          { duration, easing: 'cubic-bezier(0.32, 0.72, 0, 1)', fill: 'forwards' },
        );
        nowAnim = anim;
        anim.finished
          .then(() => {
            if (nowAnim !== anim) return;
            d.close();
            anim.cancel();
            nowAnim = null;
            d.style.transform = '';
            d.style.removeProperty('--swipe-backdrop');
            d.style.removeProperty('--close-dur');
            requestAnimationFrame(() => d.classList.remove('is-swiping', 'is-closing'));
          })
          .catch(() => {});
        return;
      }

      // Vuelve suavemente a su sitio si no llegó al umbral.
      d.style.transform = '';
      d.style.removeProperty('--swipe-backdrop');
      if (reduce || offset < 1) {
        d.classList.remove('is-swiping');
        return;
      }
      const anim = d.animate(
        [{ transform: `translateY(${offset}px)` }, { transform: 'translateY(0px)' }],
        { duration: 280, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
      );
      nowAnim = anim;
      anim.finished
        .then(() => {
          if (nowAnim !== anim) return;
          nowAnim = null;
          d.classList.remove('is-swiping');
        })
        .catch(() => {});
    };

    return { move, end };
  };

  // Táctil (iPhone / Android): touchmove no pasivo para impedir pull-to-refresh al bajar.
  let touchGesture: ReturnType<typeof startGesture> | null = null;
  d.addEventListener(
    'touchstart',
    (e: TouchEvent) => {
      if (e.touches.length !== 1 || !canStartFrom(e.target)) return;
      const t = e.touches[0];
      touchGesture = startGesture(t.clientX, t.clientY);
    },
    { passive: true },
  );
  d.addEventListener(
    'touchmove',
    (e: TouchEvent) => {
      if (!touchGesture || e.touches.length !== 1) return;
      const t = e.touches[0];
      touchGesture.move(t.clientX, t.clientY, () => e.preventDefault());
    },
    { passive: false },
  );
  const endTouch = (cancelled: boolean) => {
    if (!touchGesture) return;
    const g = touchGesture;
    touchGesture = null;
    g.end(cancelled);
  };
  d.addEventListener('touchend', () => endTouch(false), { passive: true });
  d.addEventListener('touchcancel', () => endTouch(true), { passive: true });

  // Ratón en ventana estrecha (mismo diseño móvil): permite arrastrar desde la portada hacia abajo.
  d.addEventListener('pointerdown', (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' || e.button !== 0 || !isMobileLayout()) return;
    if (!canStartFrom(e.target)) return;
    e.preventDefault();
    const g = startGesture(e.clientX, e.clientY);
    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId === e.pointerId) g.move(ev.clientX, ev.clientY, () => ev.preventDefault());
    };
    const cleanup = (cancelled: boolean) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      g.end(cancelled);
    };
    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId === e.pointerId) cleanup(false);
    };
    const onCancel = (ev: PointerEvent) => {
      if (ev.pointerId === e.pointerId) cleanup(true);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  });
}

export function openNow(): void {
  const d = nowDialog();
  if (!player.current || d.open) return;
  cancelNowAnim(d);
  d.showModal();
  d.scrollTop = 0;
  // El scrubber recalcula su tamaño al hacerse visible.
  renderTrack();
  renderTime();
  renderQueue();
}

function renderTrack(): void {
  const item = player.current;
  bar().hidden = !item;
  document.body.classList.toggle('has-player', !!item);
  if (!item) {
    if (nowDialog().open) nowDialog().close();
    return;
  }
  const { song } = item;
  const v = player.version;
  refs.barTitle.textContent = song.title;
  refs.barArtist.textContent = song.artist || 'Artista desconocido';
  refs.barTrack.setAttribute('aria-label', `Abrir reproducción: ${song.title}${song.artist ? `, de ${song.artist}` : ''}`);
  refs.nowTitle.textContent = song.title;
  refs.nowArtist.textContent = song.artist || 'Artista desconocido';
  refs.nowSource.textContent = player.source;
  barArtState = songArt(song, item.token, 'bar');
  clear(refs.barArt, barArtState.el);
  refs.nowArt.hidden = !song.cover;
  clear(refs.nowArt, song.cover ? bigCover(song.cover, item.token) : null);

  const prevPeaks = (renderTrack as { lastSong?: string }).lastSong === song.id;
  barScrub.setPeaks(v?.peaks ?? null, prevPeaks);
  nowScrub.setPeaks(v?.peaks ?? null, prevPeaks);
  (renderTrack as { lastSong?: string }).lastSong = song.id;

  // Versiones: select en la barra, botones segmentados en la vista grande.
  const many = song.versions.length > 1;
  refs.barVersionWrap.hidden = !many;
  clear(refs.barVersion, ...song.versions.map((ver) => h('option', { value: ver.id, selected: ver.id === item.versionId }, ver.label)));
  refs.nowVersions.hidden = !many;
  clear(
    refs.nowVersions,
    h('legend', { class: 'sr-only' }, 'Versión'),
    ...song.versions.map((ver) =>
      h(
        'label',
        { class: 'seg' },
        h('input', {
          type: 'radio',
          name: 'now-version',
          value: ver.id,
          checked: ver.id === item.versionId,
          onchange: () => switchVersion(ver.id),
        }),
        h('span', {}, ver.label),
      ),
    ),
  );
  refs.nowError.textContent = '';
  renderTime();
}

function setPlayButton(btn: HTMLButtonElement, playing: boolean, loading: boolean) {
  const label = playing ? 'Pausar' : 'Reproducir';
  if (btn.getAttribute('aria-label') !== label) {
    btn.setAttribute('aria-label', label);
    btn.replaceChildren(icon(playing ? 'pause' : 'play'));
  }
  btn.classList.toggle('is-loading', loading && playing);
}

function setToggle(btn: HTMLButtonElement, on: boolean) {
  btn.setAttribute('aria-pressed', String(on));
}

function renderState(): void {
  const playing = player.playing;
  for (const b of [refs.barPlay, refs.nowPlay, refs.barMobilePlay]) setPlayButton(b, playing, player.loading);
  for (const b of [refs.barShuffle, refs.nowShuffle]) setToggle(b, player.shuffle);
  const r = player.repeat;
  const label = r === 'off' ? 'Repetir: no' : r === 'all' ? 'Repetir: toda la cola' : 'Repetir: esta canción';
  for (const b of [refs.barRepeat, refs.nowRepeat]) {
    setToggle(b, r !== 'off');
    b.setAttribute('aria-label', label);
    b.title = label;
    b.replaceChildren(icon(r === 'one' ? 'repeatOne' : 'repeat'));
  }
  for (const b of [refs.barNext, refs.nowNext]) b.disabled = !player.hasNext();
  const vol = Math.round((player.muted ? 0 : player.volume) * 100);
  for (const [btn, range] of [
    [refs.volBtn, refs.volRange],
    [refs.nowVolBtn, refs.nowVolRange],
  ] as const) {
    if (document.activeElement !== range) range.value = String(vol);
    range.style.setProperty('--fill', `${vol}%`);
    const muted = vol === 0;
    btn.setAttribute('aria-label', muted ? 'Activar sonido' : 'Silenciar');
    btn.title = muted ? 'Activar sonido' : 'Silenciar';
    btn.replaceChildren(icon(muted ? 'mute' : 'volume'));
  }
  refs.nowError.textContent = player.error;
  bar().classList.toggle('is-playing', playing);
}

function renderTime(): void {
  if (!player.current) return;
  const d = player.duration;
  const t = player.time;
  barScrub.setDuration(d);
  nowScrub.setDuration(d);
  barScrub.setTime(t);
  nowScrub.setTime(t);
  refs.barCur.textContent = time(scrubbingBar ?? t);
  refs.barDur.textContent = time(d);
  refs.nowCur.textContent = time(scrubbingNow ?? t);
  refs.nowDur.textContent = time(d);
  refs.barLine.style.setProperty('--progress', d ? String(t / d) : '0');
  barArtState?.waves.forEach((w) => w.setProgress(d ? t / d : 0));
}

function renderQueue(): void {
  const list = player.upcoming();
  if (list.length === 0) {
    clear(refs.nowQueue, h('li', { class: 'queue-empty' }, 'No hay nada más en la cola. Cuando termine, se para.'));
    return;
  }
  clear(
    refs.nowQueue,
    ...list.slice(0, 50).map((item, i) =>
      h(
        'li',
        {},
        h(
          'button',
          { type: 'button', class: 'queue-item', onclick: () => jumpTo(i) },
          h('span', { class: 'queue-title' }, item.song.title),
          h('span', { class: 'queue-artist' }, item.song.artist || 'Artista desconocido'),
        ),
      ),
    ),
  );
}
