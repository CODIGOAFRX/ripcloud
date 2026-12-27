import '@fontsource-variable/hanken-grotesk';
import './styles.css';
import './transiciones.css';

import { BASE, parseSharePath, setUnauthorizedHandler } from './api';
import { demoUploadNotice } from './actions';
import { $, append, clear, h, icon } from './dom';
import type { IconName } from './icons';
import { attachSwipeBack, go, navigate } from './nav';
import { next, player, prev, seek, stop, syncQueue, togglePlay } from './player';
import { mountPlayer } from './playerui';
import { clearSession, hydrate, isDemo, onLibrary, store, syncLibrary } from './store';
import { quotaMeter, toast } from './ui';
import { mirar } from './transiciones';
import { enqueue } from './uploader';
import { renderAdmin } from './views/admin';
import { renderAuth } from './views/auth';
import { errorState, type Dispose } from './views/common';
import { renderLibrary } from './views/library';
import { renderPublic } from './views/public';
import { renderRelease, renderReleases } from './views/releases';
import { renderSettings } from './views/settings';
import { renderSong } from './views/song';
import { renderUpload } from './views/upload';

const app = $('#app');
const main = $('#main');
let dispose: Dispose = () => {};
let firstRoute = true;
let lastPath = location.pathname;

interface NavItem {
  href: string;
  label: string;
  icon: IconName;
  match: RegExp;
}

const NAV: NavItem[] = [
  { href: '#/biblioteca', label: 'Biblioteca', icon: 'library', match: /^#\/(biblioteca|cancion)/ },
  { href: '#/lanzamientos', label: 'Lanzamientos', icon: 'versions', match: /^#\/lanzamientos/ },
  { href: '#/ajustes', label: 'Ajustes', icon: 'settings', match: /^#\/(ajustes|admin)/ },
];
const UPLOAD: NavItem = { href: '#/subir', label: 'Subir', icon: 'upload', match: /^#\/subir/ };

function renderShell(): void {
  const nav = $('[data-nav]');
  nav.replaceChildren();
  append(nav, [
    ...NAV.map((n) => h('li', {}, h('a', { class: 'nav-link', href: n.href, 'data-match': n.match.source }, icon(n.icon), n.label))),
    store.user?.role === 'admin'
      ? h('li', {}, h('a', { class: 'nav-link', href: '#/admin', 'data-match': '^#\\/admin' }, icon('admin'), 'Administración'))
      : null,
    h('li', {}, h('a', { class: 'btn btn--primary nav-upload', href: UPLOAD.href, 'data-match': UPLOAD.match.source }, icon('upload'), 'Subir')),
  ]);
  const tabs = $('[data-tabs]');
  const tabItems = [NAV[0], NAV[1], UPLOAD, NAV[2]];
  tabs.style.setProperty('--tab-count', String(tabItems.length));
  tabs.replaceChildren(
    ...tabItems.map((n) =>
      h(
        'a',
        { class: n === UPLOAD ? 'tab tab--upload' : 'tab', href: n.href, 'data-match': n.match.source },
        n === UPLOAD ? h('span', { class: 'tab-pill' }, icon(n.icon)) : icon(n.icon),
        n.label,
      ),
    ),
  );
  renderSideFoot();
  // En la demo, "Subir" se queda visible pero abre un aviso en vez de la vista.
  document.querySelectorAll<HTMLAnchorElement>('a[href="#/subir"]').forEach((a) =>
    a.addEventListener('click', (e) => {
      if (!isDemo()) return;
      e.preventDefault();
      demoUploadNotice();
    }),
  );
}

function renderSideFoot(): void {
  const user = store.user;
  const foot = $('[data-side-foot]');
  if (!user) {
    foot.replaceChildren();
    return;
  }
  clear(
    foot,
    isDemo() ? h('p', { class: 'demo-note' }, h('span', { class: 'badge' }, 'Demo'), ' Solo lectura. Pistas sintetizadas para la demo, sin derechos de terceros.') : null,
    quotaMeter(user, true),
    h('div', { class: 'side-user' }, h('span', {}, user.username), user.role === 'admin' ? h('span', { class: 'badge' }, 'admin') : null),
  );
}

function markNav(hash: string): void {
  document.querySelectorAll<HTMLAnchorElement>('[data-match]').forEach((a) => {
    if (new RegExp(a.dataset.match!).test(hash)) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
}

function route(): void {
  const key = !location.hash && parseSharePath(location.pathname) ? location.pathname : location.hash || '#/biblioteca';
  navigate(key, renderRoute);
}

function renderRoute(): void {
  dispose();
  dispose = () => {};
  lastPath = location.pathname;
  const pathToken = !location.hash ? parseSharePath(location.pathname) : null;
  document.getElementById('menu')?.hidePopover?.();

  if (pathToken) {
    app.dataset.state = 'public';
    dispose = renderPublic(main, pathToken);
    afterRoute('Enlace compartido');
    return;
  }
  if (location.pathname !== `${BASE}/` && location.pathname !== BASE) {
    history.replaceState(null, '', `${BASE}/${location.hash || '#/biblioteca'}`);
    lastPath = location.pathname;
  }
  const hash = location.hash || '#/biblioteca';
  const [, section = '', id = ''] = hash.split('/');

  if (section === 's' && id) {
    app.dataset.state = 'public';
    dispose = renderPublic(main, decodeURIComponent(id));
    afterRoute('Enlace compartido');
    return;
  }
  if (!store.user) {
    app.dataset.state = 'auth';
    renderAuth(
      main,
      () => {
        renderShell();
        go(section && section !== 'acceso' && section !== 'registro' ? hash : '#/biblioteca');
      },
      section === 'registro' ? 'register' : 'login',
    );
    afterRoute('Entrar');
    return;
  }
  app.dataset.state = 'app';
  const views: Record<string, [string, () => Dispose]> = {
    biblioteca: ['Biblioteca', () => renderLibrary(main)],
    cancion: ['Canción', () => renderSong(main, id)],
    lanzamientos: ['Lanzamientos', () => (id ? renderRelease(main, id) : renderReleases(main))],
    subir: ['Subir', () => renderUpload(main)],
    ajustes: ['Ajustes', () => renderSettings(main)],
    admin: ['Administración', () => renderAdmin(main)],
  };
  if (section === 'registro') {
    history.replaceState(null, '', '#/biblioteca');
    route();
    return;
  }
  if (section === 'subir' && isDemo()) {
    history.replaceState(null, '', '#/biblioteca');
    route();
    demoUploadNotice();
    return;
  }
  const view = views[section];
  if (!view) {
    history.replaceState(null, '', '#/biblioteca');
    route();
    return;
  }
  dispose = view[1]();
  markNav(hash);
  afterRoute(view[0]);
}

function afterRoute(title: string): void {
  if (app.dataset.state !== 'public') document.title = `${title} · RIPCLOUD`;
  // Al navegar, el foco va al contenido para que el lector de pantalla anuncie la vista.
  if (!firstRoute) main.focus({ preventScroll: true });
  firstRoute = false;
}

// ───────── atajos de teclado ─────────

document.addEventListener('keydown', (e) => {
  if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
  const t = e.target as HTMLElement;
  if (t.closest('input, textarea, select, [contenteditable], dialog.dlg, [role="slider"], [role="menu"]')) return;
  if (!player.current) return;
  if (e.key === ' ' && !t.closest('button, a')) {
    e.preventDefault();
    togglePlay();
  } else if (e.key === 'ArrowRight' && !t.closest('[role="tablist"]')) {
    e.preventDefault();
    if (e.shiftKey) next();
    else seek(player.time + 5);
  } else if (e.key === 'ArrowLeft' && !t.closest('[role="tablist"]')) {
    e.preventDefault();
    if (e.shiftKey) prev();
    else seek(player.time - 5);
  }
});

// ───────── soltar archivos en cualquier parte (escritorio) ─────────

let overlay: HTMLElement | null = null;
let dragDepth = 0;
const hasFiles = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files');
window.addEventListener('dragenter', (e) => {
  if (!hasFiles(e) || !store.user || app.dataset.state !== 'app') return;
  dragDepth++;
  if (!overlay) {
    overlay = h('div', { class: 'drop-overlay', 'aria-hidden': 'true' }, isDemo() ? 'La cuenta demo no puede subir archivos' : 'Suelta para subir a tu biblioteca');
    document.body.append(overlay);
  }
});
window.addEventListener('dragleave', () => {
  if (--dragDepth <= 0) {
    dragDepth = 0;
    overlay?.remove();
    overlay = null;
  }
});
window.addEventListener('dragover', (e) => {
  if (hasFiles(e)) e.preventDefault();
});
window.addEventListener('drop', (e) => {
  dragDepth = 0;
  overlay?.remove();
  overlay = null;
  if (!hasFiles(e)) return;
  e.preventDefault();
  if (!store.user || app.dataset.state !== 'app') return;
  if (isDemo()) {
    toast('La cuenta demo es de solo lectura: crea tu propia cuenta para subir canciones.', 'error');
    return;
  }
  const files = [...(e.dataTransfer?.files ?? [])];
  if (files.length) {
    enqueue(files);
    if (!location.hash.startsWith('#/subir')) go('#/subir');
  }
});

// ───────── arranque ─────────

setUnauthorizedHandler(() => {
  if (!store.user) return;
  stop();
  clearSession();
  toast('Tu sesión ha caducado. Vuelve a entrar.', 'error');
  go('#/acceso');
});

mirar();

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  void navigator.serviceWorker.register(`${BASE}/sw.js`, { scope: `${BASE}/` }).catch(() => undefined);
}

onLibrary(() => {
  syncQueue(store.songs);
  if (store.user) renderSideFoot();
});
mountPlayer();
window.addEventListener('hashchange', route);
window.addEventListener('popstate', () => {
  if (location.pathname !== lastPath) route();
});
attachSwipeBack(main, (hash) => (hash.startsWith('#/cancion') ? '#/biblioteca' : '#/lanzamientos'));

/**
 * Arranque: con una sesión guardada en este dispositivo se pinta ya y se revalida detrás;
 * sin ella se espera a la primera lectura.
 */
void (async () => {
  const cached = hydrate();
  if (cached) {
    renderShell();
    route();
  }
  try {
    const hadUser = !!store.user;
    await syncLibrary();
    if (!cached || hadUser !== !!store.user) {
      if (store.user) renderShell();
      route();
    }
  } catch (err) {
    if (cached) return;
    app.dataset.state = 'auth';
    main.replaceChildren(errorState(err, () => location.reload()));
  }
})();
