import { errorMessage } from '../api';
import { h, icon, iconButton } from '../dom';
import { openMenu, type MenuItem } from '../ui';

export type Dispose = () => void;

export function viewHead(title: string, sub?: string | Node | null, actions: Node[] = []): HTMLElement {
  return h(
    'header',
    { class: 'view-head' },
    h('div', {}, h('h1', { class: 'view-title', id: 'view-title' }, title), sub ? h('p', { class: 'view-sub' }, sub) : null),
    actions.length ? h('div', { class: 'view-actions' }, ...actions) : null,
  );
}

export function backLink(href: string, label: string): HTMLElement {
  return h('a', { class: 'back', href }, icon('chevronLeft'), label);
}

export function errorState(err: unknown, retry: () => void): HTMLElement {
  return h(
    'div',
    { class: 'empty', role: 'alert' },
    h('h2', { class: 'empty-title' }, 'No se pudo cargar'),
    h('p', { class: 'empty-text' }, errorMessage(err)),
    h('button', { type: 'button', class: 'btn btn--ghost', onclick: retry }, 'Reintentar'),
  );
}

/** Activa un botón de envío con estado de carga. */
export async function busy<T>(btn: HTMLButtonElement, fn: () => Promise<T>): Promise<T> {
  btn.disabled = true;
  btn.setAttribute('aria-busy', 'true');
  try {
    return await fn();
  } finally {
    btn.disabled = false;
    btn.removeAttribute('aria-busy');
  }
}

/** Barra superior de las vistas de detalle: volver a la izquierda, menú ⋯ a la derecha. */
export function topbar(href: string, label: string, items: (() => MenuItem[]) | null, menuLabel: string): HTMLElement {
  return h(
    'div',
    { class: 'view-topbar' },
    backLink(href, label),
    items
      ? iconButton('more', 'Más opciones', {
          class: 'icon-btn more-btn',
          'aria-haspopup': 'menu',
          'aria-expanded': 'false',
          onclick: (e: Event) => openMenu(e.currentTarget as HTMLElement, items(), menuLabel),
        })
      : null,
  );
}
