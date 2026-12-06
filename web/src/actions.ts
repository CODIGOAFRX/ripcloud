// Acciones sobre canciones compartidas por varias vistas.
import { api, errorMessage, shareUrl, type Playlist, type Song } from './api';
import { h, icon } from './dom';
import { go } from './nav';
import { refreshSong, removeSong, stop } from './player';
import { emit, isDemo, loadPlaylists, loadReleases, loadShares, refreshUser, resetStore, store } from './store';
import { closeDialog, confirmDialog, copyText, customDialog, promptDialog, toast, type MenuItem } from './ui';

/** Aviso para la cuenta demo cuando intenta subir: invita a crear una cuenta propia. */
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
              try {
                await api('POST', '/auth/logout');
              } catch {
                /* aunque falle, se sale en local */
              }
              stop();
              resetStore();
              go('#/registro');
            },
          },
          'Crear cuenta',
        ),
      ),
    ),
  );
}

export async function shareThing(kind: 'song' | 'playlist' | 'release', targetId: string): Promise<string | null> {
  try {
    const { token } = await api<{ token: string }>('POST', '/shares', { kind, targetId });
    void loadShares(true);
    const url = shareUrl(token);
    if (await copyText(url)) toast('Enlace copiado. Quien lo abra podrá escucharlo sin cuenta.');
    else toast(`Enlace creado: ${url}`);
    return token;
  } catch (err) {
    toast(errorMessage(err), 'error');
    return null;
  }
}

/**
 * Opciones de enlace público para el menú ⋯: copiar (lo crea si no existe) y, si existe, retirarlo.
 * La demo solo puede copiar un enlace que ya exista.
 */
export function publicLinkItems(kind: 'song' | 'playlist' | 'release', targetId: string): MenuItem[] {
  const existing = store.shares?.find((s) => s.kind === kind && s.targetId === targetId);
  const items: MenuItem[] = [];
  if (existing) {
    items.push({
      label: 'Copiar enlace público',
      icon: 'link',
      action: async () => {
        if (await copyText(shareUrl(existing.token))) toast('Enlace copiado. Quien lo abra podrá escucharlo sin cuenta.');
        else toast(`Enlace: ${shareUrl(existing.token)}`);
      },
    });
    if (!isDemo()) {
      items.push({
        label: 'Retirar enlace público',
        icon: 'close',
        action: async () => {
          try {
            await api('DELETE', `/shares/${existing.token}`);
            await loadShares(true);
            toast('Enlace retirado: ya no se puede abrir.');
          } catch (err) {
            toast(errorMessage(err), 'error');
          }
        },
      });
    }
  } else if (!isDemo()) {
    items.push({ label: 'Copiar enlace público', icon: 'link', action: () => void shareThing(kind, targetId) });
  }
  return items;
}

export async function deleteSongFlow(song: Song): Promise<boolean> {
  const ok = await confirmDialog({
    title: `¿Borrar «${song.title}»?`,
    body:
      song.versions.length > 1
        ? `Se borrarán sus ${song.versions.length} versiones y dejará de sonar en playlists y enlaces. No se puede deshacer.`
        : 'Se borrará el archivo y dejará de sonar en playlists y enlaces. No se puede deshacer.',
    confirm: 'Borrar canción',
    danger: true,
  });
  if (!ok) return false;
  try {
    await api('DELETE', `/songs/${song.id}`);
    removeSong(song.id);
    if (store.songs) store.songs = store.songs.filter((s) => s.id !== song.id);
    emit('songs');
    void refreshUser();
    void loadPlaylists(true);
    void loadReleases(true);
    toast(`«${song.title}» borrada.`);
    return true;
  } catch (err) {
    toast(errorMessage(err), 'error');
    return false;
  }
}

export async function addToPlaylistFlow(song: Song): Promise<void> {
  let lists: Playlist[];
  try {
    lists = await loadPlaylists();
  } catch (err) {
    toast(errorMessage(err), 'error');
    return;
  }
  const add = async (p: Playlist) => {
    closeDialog();
    if (p.songIds.includes(song.id)) {
      toast(`«${song.title}» ya estaba en «${p.name}».`);
      return;
    }
    try {
      await api('PUT', `/playlists/${p.id}/items`, { songIds: [...p.songIds, song.id] });
      await loadPlaylists(true);
      toast(`Añadida a «${p.name}».`);
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };
  const body = h(
    'div',
    { class: 'field' },
    lists.length
      ? h(
          'ul',
          { class: 'pick-list', role: 'list' },
          ...lists.map((p) =>
            h('li', {}, h('button', { type: 'button', class: 'pick-item', onclick: () => add(p) }, icon('playlist'), h('span', {}, p.name))),
          ),
        )
      : h('p', { class: 'dlg-text' }, 'Aún no tienes playlists.'),
    h(
      'button',
      {
        type: 'button',
        class: 'btn btn--ghost',
        onclick: async () => {
          closeDialog();
          const name = await promptDialog({ title: 'Nueva playlist', label: 'Nombre', confirm: 'Crear y añadir' });
          if (!name) return;
          try {
            const { playlist } = await api<{ playlist: Playlist }>('POST', '/playlists', { name });
            await add(playlist);
          } catch (err) {
            toast(errorMessage(err), 'error');
          }
        },
      },
      icon('plus'),
      'Nueva playlist',
    ),
  );
  customDialog(`Añadir «${song.title}» a…`, body);
}

export async function renameSongFlow(song: Song): Promise<void> {
  const title = await promptDialog({ title: 'Cambiar título', label: 'Título', value: song.title, confirm: 'Guardar', maxLength: 200 });
  if (!title) return;
  try {
    const { song: updated } = await api<{ song: Song }>('PATCH', `/songs/${song.id}`, { title });
    replaceSong(updated);
    toast('Título guardado.');
  } catch (err) {
    toast(errorMessage(err), 'error');
  }
}

export function replaceSong(updated: Song): void {
  if (store.songs) store.songs = store.songs.map((s) => (s.id === updated.id ? updated : s));
  refreshSong(updated);
  emit('songs');
}

export function songMenu(song: Song, extra: MenuItem[] = []): MenuItem[] {
  // La demo es de solo lectura: solo se ofrece lo que el servidor le deja hacer.
  const view: MenuItem = { label: 'Ver canción y versiones', icon: 'versions', action: () => go(`#/cancion/${song.id}`) };
  if (isDemo()) return [view, ...publicLinkItems('song', song.id)];
  // Canción de un lanzamiento compartido: se escucha y se añade a mis playlists, nada más.
  if (song.shared) return [view, { label: 'Añadir a una playlist', icon: 'playlist', action: () => void addToPlaylistFlow(song) }];
  return [
    view,
    { label: 'Añadir a una playlist', icon: 'playlist', action: () => void addToPlaylistFlow(song) },
    ...publicLinkItems('song', song.id),
    ...extra,
    { label: 'Borrar canción', icon: 'trash', danger: true, action: () => void deleteSongFlow(song) },
  ];
}
