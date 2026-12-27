// Lo que las recetas de transitions.dev necesitan de JavaScript. Las duraciones salen de transiciones.css.
const ms = (nombre: string, si = 0): number => { const v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue(nombre)); return Number.isFinite(v) ? v : si; };
// Safari en iPhone sólo aplica :active si hay alguien escuchando el toque.
document.addEventListener('touchstart', () => {}, { passive: true });

// Tabs sliding (16). Cada [data-barra] lleva una pastilla que viaja a la opción activa, también si la pantalla se ha repintado entera.
type Barra = HTMLElement & { ancho?: number };
const ACTIVA = '[aria-selected="true"], [aria-pressed="true"], [aria-current]:not([aria-current="false"]), :checked';
const sitios = new Map<string, number[]>();
const medidor = new ResizeObserver((entradas) => {
  for (const entrada of entradas) {
    const barra = entrada.target as Barra;
    if (!barra.isConnected) { medidor.unobserve(barra); continue; }
    // El primer aviso llega sólo por empezar a mirar: no hay que cortar el viaje.
    if (barra.ancho !== undefined && barra.ancho !== barra.offsetWidth) colocar(barra, false);
    barra.ancho = barra.offsetWidth;
  }
});
function colocar(barra: Barra, animar = true): void {
  let activa = barra.querySelector<HTMLElement>(ACTIVA), pastilla = barra.querySelector<HTMLElement>(':scope > .t-tabs-pill');
  const nueva = !pastilla, clave = barra.dataset.barra ?? '';
  if (!pastilla) {
    if (!activa) return; // aún no hay opciones
    pastilla = Object.assign(document.createElement('span'), { className: 't-tabs-pill' });
    pastilla.setAttribute('aria-hidden', 'true');
    barra.prepend(pastilla);
    medidor.observe(barra);
  }
  const oculta = !activa || !activa.offsetWidth;
  if (pastilla.hidden !== oculta) pastilla.hidden = oculta; // escribirlo siempre despertaría al observador
  if (!activa || oculta) return;
  if (activa.matches('input')) activa = activa.closest('label') ?? activa;
  const a = activa.getBoundingClientRect(), b = barra.getBoundingClientRect(), p = pastilla;
  const sitio = [a.left - b.left - barra.clientLeft + barra.scrollLeft, a.top - b.top - barra.clientTop + barra.scrollTop, a.width, a.height].map((n) => Math.round(n * 100) / 100);
  const poner = ([x, y, ancho, alto]: number[]): void => { p.style.transform = `translate(${x}px, ${y}px)`; p.style.width = `${ancho}px`; p.style.height = `${alto}px`; };
  const antes = sitios.get(clave);
  if (!nueva && animar && String(antes) === String(sitio)) return;
  if (nueva || !animar) {
    p.style.transition = 'none';
    poner(nueva && animar && antes ? antes : sitio);
    void p.offsetWidth;
    p.style.transition = '';
  }
  poner(sitio);
  sitios.set(clave, sitio);
}

// Error state shake (12). El borde y el mensaje son del formulario; aquí sólo se sacude el campo.
export function agitar(el: HTMLElement | null | undefined): void {
  if (!el) return;
  el.classList.remove('is-shaking');
  void el.offsetWidth;
  el.classList.add('is-shaking');
  setTimeout(() => el.classList.remove('is-shaking'), ms('--shake-dur-a', 80) * 2 + ms('--shake-dur-b', 60) * 2 + 20);
}

// Las pantallas se repintan enteras: esto vuelve a enganchar lo que aparece y anima lo que cambia.
export function mirar(raiz: HTMLElement = document.body): void {
  const repasar = (): void => {
    if (raiz.matches('[data-barra]')) colocar(raiz);
    for (const barra of raiz.querySelectorAll<HTMLElement>('[data-barra]')) colocar(barra);
  };
  let pedido = false;
  const pedir = (): void => { if (!pedido) { pedido = true; queueMicrotask(() => { pedido = false; repasar(); }); } };
  new MutationObserver(pedir).observe(raiz, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['aria-selected', 'aria-pressed', 'aria-current', 'hidden'] });
  raiz.addEventListener('change', pedir);
  repasar();
}
