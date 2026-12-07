import { errorMessage } from '../api';
import { h, icon } from '../dom';
import { back } from '../nav';
import { menuButton, type MenuItem } from '../ui';

export type Dispose = () => void;

export function viewHead(title: string, sub?: string | Node | null, actions: Node[] = []): HTMLElement {
  return h(
    'header',
    { class: 'view-head' },
    h('div', {}, h('h1', { class: 'view-title', id: 'view-title' }, title), sub ? h('p', { class: 'view-sub' }, sub) : null),
    actions.length ? h('div', { class: 'view-actions' }, ...actions) : null,
  );
}

/** Volver: a la lista de la que vienes (con su scroll) o, si se entró directo, a `href`. */
export function backLink(href: string, label: string): HTMLElement {
  return h(
    'a',
    {
      class: 'back',
      href,
      onclick: (e: Event) => {
        const m = e as MouseEvent;
        if (m.button !== 0 || m.metaKey || m.ctrlKey || m.shiftKey || m.altKey) return;
        e.preventDefault();
        back(href);
      },
    },
    icon('chevronLeft'),
    label,
  );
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

export function topbar(href: string, label: string, items: (() => MenuItem[]) | null, menuLabel: string): HTMLElement {
  return h('div', { class: 'view-topbar' }, backLink(href, label), items ? menuButton('Más opciones', menuLabel, items, 'icon-btn more-btn') : null);
}
