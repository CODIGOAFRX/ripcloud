// Navegación entre vistas. Las listas (biblioteca, lanzamientos…) están a profundidad 0 y los
// detalles (un lanzamiento, una canción) a profundidad 1: entrar desliza el detalle desde la
// derecha y volver lo saca por la derecha, con la lista donde la dejaste.
import { reducedMotion } from './dom';

type Direction = 'forward' | 'backward';

const depthOf = (hash: string) => (/^#\/(cancion|lanzamientos)\/[^/]+/.test(hash) ? 1 : 0);
const scrollByHash = new Map<string, number>();
let current = '';
/** Lista desde la que se entró al detalle actual: volver es `history.back()`. */
let parent: string | null = null;
/** Salida ya animada por el gesto de volver: se suelta al pintar la vista nueva, que entra sin otra transición. */
let swipedOut: Animation | null = null;

/** Lo que se hace con el teclado se repite mucho: navega sin animación. */
let viaKeyboard = false;
window.addEventListener('keydown', () => (viaKeyboard = true), true);
window.addEventListener('pointerdown', () => (viaKeyboard = false), true);

export function go(hash: string): void {
  if (location.hash === hash) window.dispatchEvent(new HashChangeEvent('hashchange'));
  else location.hash = hash;
}

/** Vuelve a la lista de la que vienes; si se entró directo al detalle (enlace, recarga), va a `fallback`. */
export function back(fallback: string): void {
  if (parent !== null) history.back();
  else go(fallback);
}

export function navigate(hash: string, render: () => void): void {
  const from = current;
  current = hash;
  if (from) scrollByHash.set(from, window.scrollY);
  const dir: Direction | null = !from ? null : depthOf(hash) > depthOf(from) ? 'forward' : depthOf(hash) < depthOf(from) ? 'backward' : null;
  if (dir === 'forward') parent = from;
  else if (depthOf(hash) === 0) parent = null;
  const update = () => {
    render();
    window.scrollTo(0, dir === 'backward' ? (scrollByHash.get(hash) ?? 0) : 0);
    swipedOut?.cancel();
  };
  const animate = dir && !swipedOut && !viaKeyboard && !reducedMotion() && 'startViewTransition' in document;
  if (!animate) {
    update();
    return;
  }
  try {
    document.startViewTransition({ update, types: [dir] });
  } catch {
    // Safari 18.0–18.1 solo admite la forma con función (sin tipos): entra con un fundido.
    document.startViewTransition(update);
  }
}

/**
 * Volver arrastrando desde el borde izquierdo, como en las apps de iOS. Solo en la app de la
 * pantalla de inicio: en una pestaña del navegador ese gesto ya es del propio navegador.
 */
export function attachSwipeBack(el: HTMLElement, fallbackFor: (hash: string) => string): void {
  const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
  if (!standalone) return;
  const EDGE = 24;
  el.addEventListener('pointerdown', (down) => {
    if (down.pointerType !== 'touch' || down.clientX > EDGE || depthOf(current) === 0) return;
    const id = down.pointerId;
    const width = el.clientWidth;
    const start = performance.now();
    let dx = 0;
    let horizontal: boolean | null = null;
    const move = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      const x = e.clientX - down.clientX;
      if (horizontal === null && Math.hypot(x, e.clientY - down.clientY) > 8) horizontal = Math.abs(x) > Math.abs(e.clientY - down.clientY);
      if (!horizontal) return;
      dx = Math.max(0, x);
      el.style.transform = `translateX(${dx}px)`;
    };
    const end = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      if (!horizontal) return;
      const commit = e.type === 'pointerup' && (dx > width * 0.35 || dx / (performance.now() - start) > 0.11);
      const anim = el.animate([{ transform: `translateX(${dx}px)` }, { transform: `translateX(${commit ? width : 0}px)` }], {
        duration: commit ? 180 : 200,
        easing: 'cubic-bezier(0.23, 1, 0.32, 1)',
        fill: commit ? 'forwards' : 'none',
      });
      el.style.transform = '';
      if (!commit) return;
      anim.onfinish = () => {
        swipedOut = anim;
        anim.oncancel = () => (swipedOut = null);
        back(fallbackFor(current));
      };
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  });
}
