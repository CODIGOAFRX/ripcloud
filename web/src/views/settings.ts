import { api, shareUrl, type ShareKind } from '../api';
import { act, logout } from '../actions';
import { h, icon } from '../dom';
import { date } from '../format';
import { go } from '../nav';
import { canEdit, onLibrary, store } from '../store';
import { quotaMeter, shareBox } from '../ui';
import { busy, viewHead, type Dispose } from './common';

const KIND: Record<ShareKind, string> = { song: 'Canción', release: 'Lanzamiento' };

export function renderSettings(root: HTMLElement): Dispose {
  const user = store.user!;
  const sharesBox = h('div', {});
  const quotaBox = h('div', { class: 'quota--wide' });
  const drawQuota = () => quotaBox.replaceChildren(store.user ? quotaMeter(store.user) : '');
  const drawShares = () => {
    const list = store.shares;
    if (!list.length) {
      sharesBox.replaceChildren(h('p', { class: 'view-sub' }, 'No has compartido nada todavía. Usa «Copiar enlace público» en el menú ⋯ de una canción o un lanzamiento.'));
      return;
    }
    sharesBox.replaceChildren(
      h(
        'ul',
        { class: 'cards', role: 'list' },
        ...list.map((s) =>
          h(
            'li',
            { class: 'card-row card-row--stack' },
            h('div', { class: 'card-text' }, h('span', { class: 'card-title' }, s.name || 'Sin nombre'), h('span', { class: 'card-sub' }, `${KIND[s.kind]} · desde el ${date(s.createdAt)}`)),
            shareBox(shareUrl(s.token, s.name), canEdit() ? () => void act(() => api('DELETE', `/shares/${s.token}`), 'Enlace retirado: ya no se puede abrir.') : undefined),
          ),
        ),
      ),
    );
  };
  const out = h('button', { type: 'button', class: 'btn btn--ghost' }, icon('logout'), 'Cerrar sesión');
  out.onclick = () =>
    busy(out, async () => {
      await logout();
      go('#/acceso');
    });
  const roleText = user.role === 'admin' ? 'Administrador' : user.role === 'demo' ? 'Demo (solo lectura)' : 'Usuario';

  root.replaceChildren(
    h(
      'div',
      { class: 'view' },
      viewHead('Ajustes', `${user.username} · ${roleText}`, [out]),
      h('section', { class: 'section section--first' }, h('h2', { class: 'section-title' }, 'Espacio'), quotaBox),
      user.role === 'admin' ? h('section', { class: 'section' }, h('h2', { class: 'section-title' }, 'Administración'), h('a', { class: 'btn btn--ghost', href: '#/admin' }, icon('admin'), 'Gestionar cuentas')) : null,
      h('section', { class: 'section' }, h('h2', { class: 'section-title' }, 'Enlaces compartidos'), sharesBox),
      h(
        'section',
        { class: 'section' },
        h('h2', { class: 'section-title' }, 'Instalar en el iPhone'),
        h(
          'div',
          { class: 'prose' },
          h('ol', {}, h('li', {}, 'Abre esta página en Safari.'), h('li', {}, 'Toca Compartir y elige «Añadir a pantalla de inicio».'), h('li', {}, 'Ábrela desde el icono: se ve como una app y los controles aparecen en la pantalla de bloqueo.')),
          h('p', {}, 'Nada se descarga: cada canción suena en streaming desde tu nube.'),
        ),
      ),
      h(
        'section',
        { class: 'section' },
        h('h2', { class: 'section-title' }, 'Atajos de teclado'),
        h(
          'dl',
          { class: 'keys' },
          h('dt', {}, h('kbd', {}, 'Espacio')),
          h('dd', {}, 'Reproducir o pausar'),
          h('dt', {}, h('kbd', {}, '←'), ' ', h('kbd', {}, '→')),
          h('dd', {}, 'Retroceder o avanzar 5 segundos'),
          h('dt', {}, h('kbd', {}, 'Mayús'), ' + ', h('kbd', {}, '←'), ' ', h('kbd', {}, '→')),
          h('dd', {}, 'Canción anterior o siguiente'),
        ),
      ),
    ),
  );
  const draw = () => {
    drawQuota();
    drawShares();
  };
  draw();
  return onLibrary(draw);
}
