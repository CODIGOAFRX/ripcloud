// Acciones que cambian algo en el servidor y que comparten varias vistas.
import { api, errorMessage, shareUrl, type ShareKind, type Song } from './api';
import { h } from './dom';
import { go } from './nav';
import { stop } from './player';
import { canEdit, clearSession, store, syncLibrary } from './store';
import { closeDialog, confirmDialog, copyText, customDialog, toast, type MenuItem } from './ui';

/**
 * Hace un cambio en el servidor y vuelve a leer la biblioteca, así todas las vistas y la
 * cola del reproductor quedan al día. Si falla, avisa y devuelve false.
 */
export async function act(change: () => Promise<unknown>, done?: string): Promise<boolean> {
  try {
    await change();
    await syncLibrary();
    if (done) toast(done);
    return true;
  } catch (err) {
    toast(errorMessage(err), 'error');
    return false;
  }
}

export async function logout(): Promise<void> {
  try {
    await api('POST', '/auth/logout');
  } catch {
    /* aunque falle, se cierra en este dispositivo */
  }
  stop();
  clearSession();
}

export function demoUploadNotice(): void {
  customDialog(
    'Solo lectura',
    h(
      'div',
      { class: 'field' },
      h('p', { class: 'dlg-text' }, 'La demo es de solo lectura. Crea una cuenta gratis (100 MB) para subir tu música.'),
      h(
        'div',
        { class: 'dlg-actions' },
        h('button', { type: 'button', class: 'btn btn--ghost', onclick: () => closeDialog() }, 'Ahora no'),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn--primary',
            autofocus: true,
            onclick: async () => {
              closeDialog();
              await logout();
              go('#/registro');
            },
          },
          'Crear cuenta',
        ),
      ),
    ),
  );
}

function shareTargetName(kind: ShareKind, targetId: string, fallback = ''): string {
  if (kind === 'song') return store.songs.find((s) => s.id === targetId)?.title ?? fallback;
  return store.releases.find((r) => r.id === targetId)?.title ?? fallback;
}

async function copyLink(token: string, name?: string): Promise<void> {
  const url = shareUrl(token, name);
  if (await copyText(url)) toast('Enlace copiado. Quien lo abra podrá escucharlo sin cuenta.');
  else toast(`Enlace: ${url}`);
}

/**
 * Opciones de enlace público para el menú ⋯: copiar (lo crea si no existe) y, si existe, retirarlo.
 * La demo solo puede copiar un enlace que ya exista.
 */
export function publicLinkItems(kind: ShareKind, targetId: string): MenuItem[] {
  const existing = store.shares.find((s) => s.kind === kind && s.targetId === targetId);
  if (existing) {
    const name = shareTargetName(kind, targetId, existing.name);
    const copy: MenuItem = { label: 'Copiar enlace público', icon: 'link', action: () => void copyLink(existing.token, name) };
    if (!canEdit()) return [copy];
    return [
      copy,
      { label: 'Retirar enlace público', icon: 'close', action: () => void act(() => api('DELETE', `/shares/${existing.token}`), 'Enlace retirado: ya no se puede abrir.') },
    ];
  }
  if (!canEdit()) return [];
  return [
    {
      label: 'Copiar enlace público',
      icon: 'link',
      action: () =>
        void act(async () => {
          const { token } = await api<{ token: string }>('POST', '/shares', { kind, targetId });
          await copyLink(token, shareTargetName(kind, targetId));
        }),
    },
  ];
}

async function deleteSongFlow(song: Song): Promise<boolean> {
  const ok = await confirmDialog({
    title: `¿Borrar «${song.title}»?`,
    body:
      song.versions.length > 1
        ? `Se borrarán sus ${song.versions.length} versiones y dejará de sonar en lanzamientos y enlaces. No se puede deshacer.`
        : 'Se borrará el archivo y dejará de sonar en lanzamientos y enlaces. No se puede deshacer.',
    confirm: 'Borrar canción',
    danger: true,
  });
  return ok && act(() => api('DELETE', `/songs/${song.id}`), `«${song.title}» borrada.`);
}

/** Lo que se puede hacer con una canción. `extra` son las opciones de la vista (p. ej. mover dentro del lanzamiento). */
export function songActions(song: Song, extra: MenuItem[] = []): MenuItem[] {
  if (song.shared) return [];
  if (!canEdit(song)) return publicLinkItems('song', song.id);
  return [...publicLinkItems('song', song.id), ...extra, { label: 'Borrar canción', icon: 'trash', danger: true, action: () => void deleteSongFlow(song) }];
}

export function songMenu(song: Song, extra: MenuItem[] = []): MenuItem[] {
  return [{ label: 'Ver canción y versiones', icon: 'versions', action: () => go(`#/cancion/${song.id}`) }, ...songActions(song, extra)];
}
