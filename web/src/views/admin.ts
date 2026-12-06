import { api, errorMessage, type AdminUser } from '../api';
import { h, icon, iconButton } from '../dom';
import { bytes, date } from '../format';
import { store } from '../store';
import { confirmDialog, toast } from '../ui';
import { busy, errorState, viewHead, type Dispose } from './common';

const MB = 1024 * 1024;
const QUOTAS: [string, number | null][] = [
  ['100 MB', 100 * MB],
  ['500 MB', 500 * MB],
  ['1 GB', 1024 * MB],
  ['5 GB', 5 * 1024 * MB],
  ['Sin límite', null],
];

export function renderAdmin(root: HTMLElement): Dispose {
  if (store.user?.role !== 'admin') {
    root.replaceChildren(h('div', { class: 'view' }, h('div', { class: 'empty' }, h('h1', { class: 'empty-title' }, 'Solo para administradores'), h('p', { class: 'empty-text' }, 'Tu cuenta no puede gestionar otras cuentas.'))));
    return () => {};
  }
  const tableBox = h('div', { class: 'table-wrap' });
  const load = async () => {
    try {
      const { users } = await api<{ users: AdminUser[] }>('GET', '/admin/users');
      tableBox.replaceChildren(table(users));
    } catch (err) {
      tableBox.replaceChildren(errorState(err, load));
    }
  };

  const table = (users: AdminUser[]) =>
    h(
      'table',
      { class: 'table' },
      h('caption', { class: 'sr-only' }, 'Cuentas'),
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Usuario'), h('th', { scope: 'col', class: 'hide-sm' }, 'Canciones'), h('th', { scope: 'col' }, 'Usado'), h('th', { scope: 'col' }, 'Cuota'), h('th', { scope: 'col' }, h('span', { class: 'sr-only' }, 'Acciones')))),
      h(
        'tbody',
        {},
        ...users.map((u) => {
          const select = h(
            'select',
            { class: 'select', 'aria-label': `Cuota de ${u.username}`, disabled: u.role === 'demo' },
            ...QUOTAS.map(([label, v]) => h('option', { value: v === null ? 'null' : String(v), selected: u.quotaBytes === v }, label)),
            QUOTAS.some(([, v]) => v === u.quotaBytes) ? null : h('option', { value: String(u.quotaBytes), selected: true }, bytes(u.quotaBytes ?? 0)),
          );
          const apply = h('button', { type: 'button', class: 'btn btn--plain', disabled: u.role === 'demo' }, 'Aplicar');
          apply.onclick = () =>
            busy(apply, async () => {
              try {
                await api('PATCH', `/admin/users/${u.id}`, { quotaBytes: select.value === 'null' ? null : Number(select.value) });
                toast(`Cuota de ${u.username} actualizada.`);
                await load();
              } catch (err) {
                toast(errorMessage(err), 'error');
              }
            });
          return h(
            'tr',
            {},
            h('td', {}, h('span', { style: 'font-weight:600' }, u.username), ' ', u.role !== 'user' ? h('span', { class: 'badge' }, u.role === 'admin' ? 'admin' : 'demo') : null, h('div', { class: 'card-sub' }, `desde el ${date(u.createdAt)}`)),
            h('td', { class: 'hide-sm' }, u.songs),
            h('td', {}, bytes(u.usedBytes)),
            h('td', {}, h('div', { class: 'quota-edit' }, select, apply)),
            h(
              'td',
              {},
              u.id === store.user?.id || u.role === 'demo'
                ? null
                : iconButton('trash', `Borrar la cuenta ${u.username}`, {
                    onclick: async () => {
                      const ok = await confirmDialog({ title: `¿Borrar la cuenta «${u.username}»?`, body: `Se borrarán sus ${u.songs} canciones, playlists, lanzamientos y enlaces. No se puede deshacer.`, confirm: 'Borrar cuenta', danger: true });
                      if (!ok) return;
                      try {
                        await api('DELETE', `/admin/users/${u.id}`);
                        toast(`Cuenta ${u.username} borrada.`);
                        await load();
                      } catch (err) {
                        toast(errorMessage(err), 'error');
                      }
                    },
                  }),
            ),
          );
        }),
      ),
    );

  const username = h('input', { class: 'field-input', name: 'username', autocomplete: 'off', autocapitalize: 'none', required: true });
  const password = h('input', { class: 'field-input', name: 'password', type: 'password', autocomplete: 'new-password', required: true, minlength: 8 });
  const unlimited = h('input', { type: 'checkbox', name: 'unlimited' });
  const create = h('button', { class: 'btn btn--primary', type: 'submit' }, icon('plus'), 'Crear cuenta');
  const error = h('p', { class: 'form-error', role: 'alert' });
  const form = h(
    'form',
    {
      class: 'admin-form',
      onsubmit: async (e: Event) => {
        e.preventDefault();
        error.textContent = '';
        await busy(create, async () => {
          try {
            await api('POST', '/admin/users', { username: username.value.trim().toLowerCase(), password: password.value, unlimited: unlimited.checked });
            toast(`Cuenta ${username.value} creada.`);
            form.reset();
            await load();
          } catch (err) {
            error.textContent = errorMessage(err);
          }
        });
      },
    },
    h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Usuario'), username),
    h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Contraseña inicial'), password),
    h('label', { class: 'check' }, unlimited, 'Sin límite'),
    create,
  );

  root.replaceChildren(
    h(
      'div',
      { class: 'view' },
      viewHead('Administración', 'Crea cuentas para tus amigos y ajusta su espacio.'),
      h('section', { class: 'section', style: 'margin-top:0' }, h('h2', { class: 'section-title' }, 'Nueva cuenta'), form, error),
      h('section', { class: 'section' }, h('h2', { class: 'section-title' }, 'Cuentas'), tableBox),
    ),
  );
  tableBox.replaceChildren(h('p', { class: 'view-sub' }, 'Cargando cuentas…'));
  void load();
  return () => {};
}
