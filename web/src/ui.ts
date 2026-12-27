// Piezas de interfaz compartidas: avisos, diálogos, menú contextual y medidor de cuota.
import { $, h, icon, iconButton } from './dom';
import { bytes } from './format';
import type { IconName } from './icons';
import type { User } from './api';

// ───────── avisos ─────────

export function toast(message: string, kind: 'info' | 'error' = 'info', ms = 4200): void {
  const box = $('[data-toasts]');
  const el = h('div', { class: `toast toast--${kind}`, role: kind === 'error' ? 'alert' : 'status' }, message);
  box.append(el);
  setTimeout(() => {
    el.classList.add('is-leaving');
    setTimeout(() => el.remove(), 250);
  }, kind === 'error' ? ms + 2500 : ms);
}

// ───────── diálogos ─────────

const dialog = () => document.getElementById('dialog') as HTMLDialogElement;

function openDialog(content: HTMLElement): HTMLDialogElement {
  const d = dialog();
  d.replaceChildren(content);
  d.setAttribute('aria-labelledby', 'dlg-title');
  d.returnValue = '';
  d.showModal();
  return d;
}

/** Confirmación con la acción segura enfocada. Devuelve true si se confirma. */
export function confirmDialog(opts: { title: string; body: string; confirm: string; danger?: boolean }): Promise<boolean> {
  return new Promise((resolve) => {
    const form = h(
      'form',
      { method: 'dialog', class: 'dlg-body' },
      h('h2', { id: 'dlg-title', class: 'dlg-title' }, opts.title),
      h('p', { class: 'dlg-text' }, opts.body),
      h(
        'div',
        { class: 'dlg-actions' },
        h('button', { class: 'btn btn--ghost', value: 'cancel', autofocus: true }, 'Cancelar'),
        h('button', { class: opts.danger ? 'btn btn--danger' : 'btn btn--primary', value: 'ok' }, opts.confirm),
      ),
    );
    const d = openDialog(form);
    d.addEventListener(
      'close',
      () => {
        resolve(d.returnValue === 'ok');
        d.returnValue = '';
      },
      { once: true },
    );
  });
}

export function promptDialog(opts: { title: string; label: string; value?: string; confirm: string; maxLength?: number }): Promise<string | null> {
  return new Promise((resolve) => {
    const input = h('input', {
      class: 'field-input',
      id: 'dlg-input',
      name: 'value',
      value: opts.value ?? '',
      maxlength: opts.maxLength ?? 100,
      required: true,
      autocomplete: 'off',
      autofocus: true,
    });
    const form = h(
      'form',
      { method: 'dialog', class: 'dlg-body' },
      h('h2', { id: 'dlg-title', class: 'dlg-title' }, opts.title),
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, opts.label), input),
      h(
        'div',
        { class: 'dlg-actions' },
        h('button', { class: 'btn btn--ghost', value: 'cancel', formnovalidate: true }, 'Cancelar'),
        h('button', { class: 'btn btn--primary', value: 'ok' }, opts.confirm),
      ),
    );
    const d = openDialog(form);
    input.select();
    d.addEventListener(
      'close',
      () => {
        const ok = d.returnValue === 'ok' && input.value.trim() !== '';
        resolve(ok ? input.value.trim() : null);
        d.returnValue = '';
      },
      { once: true },
    );
  });
}

export function customDialog(title: string, body: HTMLElement): HTMLDialogElement {
  const wrap = h(
    'div',
    { class: 'dlg-body' },
    h(
      'div',
      { class: 'dlg-head' },
      h('h2', { id: 'dlg-title', class: 'dlg-title' }, title),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Cerrar', onclick: () => dialog().close() }, icon('close')),
    ),
    body,
  );
  return openDialog(wrap);
}

export function closeDialog(): void {
  dialog().close();
}

// ───────── menú contextual (popover) ─────────

export interface MenuItem {
  label: string;
  icon: IconName;
  action: () => void;
  danger?: boolean;
}

let closeMenuListener: (() => void) | null = null;

export function openMenu(anchor: HTMLElement, items: MenuItem[], label: string): void {
  closeMenuListener?.();
  const menu = document.getElementById('menu') as HTMLElement;
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', label);
  menu.replaceChildren(
    ...items.map((it) =>
      h(
        'button',
        {
          type: 'button',
          role: 'menuitem',
          class: it.danger ? 'menu-item menu-item--danger' : 'menu-item',
          onclick: () => {
            menu.hidePopover();
            // El evento toggle llega tarde si la acción abre un diálogo: el botón deja de marcarse ya
            anchor.setAttribute('aria-expanded', 'false');
            it.action();
          },
        },
        icon(it.icon),
        it.label,
      ),
    ),
  );
  // En móvil es una hoja inferior (CSS) con el nombre del menú arriba; en escritorio, junto al botón.
  const sheet = window.matchMedia('(max-width: 899px)').matches;
  menu.classList.toggle('menu--sheet', sheet);
  if (sheet) menu.prepend(h('p', { class: 'menu-title', 'aria-hidden': 'true' }, label));
  menu.style.left = '';
  menu.style.top = '';
  menu.showPopover();
  if (!sheet) {
    const r = anchor.getBoundingClientRect();
    const mw = menu.offsetWidth;
    const mh = menu.offsetHeight;
    const left = Math.max(8, Math.min(r.right - mw, window.innerWidth - mw - 8));
    const below = r.bottom + 4 + mh < window.innerHeight - 8;
    menu.style.left = `${left}px`;
    menu.style.top = `${below ? r.bottom + 4 : Math.max(8, r.top - mh - 4)}px`;
    // Crece desde el botón que lo abre, también si sale hacia arriba.
    menu.style.setProperty('--origen', `${Math.round(r.left + r.width / 2 - left)}px ${below ? '0' : '100%'}`);
  }
  anchor.setAttribute('aria-expanded', 'true');
  const buttons = [...menu.querySelectorAll<HTMLButtonElement>('button')];
  buttons[0]?.focus();
  menu.onkeydown = (e) => {
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown') buttons[(i + 1) % buttons.length].focus();
    else if (e.key === 'ArrowUp') buttons[(i - 1 + buttons.length) % buttons.length].focus();
    else if (e.key === 'Home') buttons[0].focus();
    else if (e.key === 'End') buttons[buttons.length - 1].focus();
    else if (e.key === 'Tab') menu.hidePopover();
    else return;
    e.preventDefault();
  };
  const onToggle = (e: Event) => {
    if ((e as ToggleEvent).newState === 'closed') {
      menu.removeEventListener('toggle', onToggle);
      closeMenuListener = null;
      anchor.setAttribute('aria-expanded', 'false');
      if (menu.contains(document.activeElement) || document.activeElement === document.body) anchor.focus();
    }
  };
  closeMenuListener = () => {
    menu.removeEventListener('toggle', onToggle);
    anchor.setAttribute('aria-expanded', 'false');
    closeMenuListener = null;
  };
  menu.addEventListener('toggle', onToggle);
}

/** Botón ⋯: las opciones se calculan al abrir, con el estado de ese momento. */
export function menuButton(label: string, menuLabel: string, items: () => MenuItem[], cls = 'icon-btn'): HTMLButtonElement {
  return iconButton('more', label, {
    class: cls,
    'aria-haspopup': 'menu',
    'aria-expanded': 'false',
    onclick: (e: Event) => openMenu(e.currentTarget as HTMLElement, items(), menuLabel),
  });
}

// ───────── cuota ─────────

export function quotaMeter(user: User, compact = false): HTMLElement {
  const unlimited = user.quotaBytes === null;
  const max = user.quotaBytes ?? 0;
  const pct = unlimited || max === 0 ? 0 : Math.min(100, (user.usedBytes / max) * 100);
  const text = unlimited ? `${bytes(user.usedBytes)} usados · sin límite` : `${bytes(user.usedBytes)} de ${bytes(max)}`;
  const bar = h('div', {
    class: `meter${pct >= 90 ? ' meter--full' : ''}`,
    role: 'meter',
    'aria-label': 'Espacio usado',
    'aria-valuemin': 0,
    'aria-valuemax': 100,
    'aria-valuenow': Math.round(pct),
    'aria-valuetext': text,
  });
  bar.style.setProperty('--fill', `${pct}%`);
  return h(
    'div',
    { class: compact ? 'quota quota--compact' : 'quota' },
    h('div', { class: 'quota-row' }, h('span', { class: 'quota-label' }, 'Espacio'), h('span', { class: 'quota-text' }, text)),
    unlimited ? null : bar,
  );
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function shareBox(url: string, onRevoke?: () => void): HTMLElement {
  const input = h('input', { class: 'field-input share-input', value: url, readonly: true, 'aria-label': 'Enlace público', onfocus: (e: Event) => (e.target as HTMLInputElement).select() });
  return h(
    'div',
    { class: 'share-box' },
    input,
    h(
      'button',
      {
        type: 'button',
        class: 'btn btn--ghost',
        onclick: async () => {
          if (await copyText(url)) toast('Enlace copiado. Quien lo abra podrá escucharlo sin cuenta.');
          else {
            input.select();
            toast('No pude copiarlo automáticamente: el enlace está seleccionado, cópialo a mano.', 'error');
          }
        },
      },
      icon('copy'),
      'Copiar',
    ),
    onRevoke ? h('button', { type: 'button', class: 'btn btn--ghost', onclick: onRevoke }, 'Retirar enlace') : null,
  );
}
