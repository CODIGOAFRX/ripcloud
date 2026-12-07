import { api, coverUrl, errorMessage, putCover, type Member, type Release, type ReleaseKind, type Song } from '../api';
import { act, publicLinkItems, songMenu } from '../actions';
import { bigCover, coverSlot, pickImage, prepareCover } from '../art';
import { h, icon, iconButton } from '../dom';
import { artistLine, KIND_LABEL, longDate, plural, time } from '../format';
import { go } from '../nav';
import { playList } from '../player';
import { songList } from '../songlist';
import { canEdit, onLibrary, ownSongs, releaseById, songDuration, songsOf, store } from '../store';
import { closeDialog, confirmDialog, customDialog, promptDialog, toast, type MenuItem } from '../ui';
import { ACCEPT, enqueue } from '../uploader';
import { backLink, busy, topbar, viewHead, type Dispose } from './common';

/**
 * Portada de la tarjeta: la del lanzamiento. Sin ella, un mosaico con las portadas de los
 * primeros singles: 1 → a tamaño completo; 2–4 → rejilla 2×2 de cuadrados enteros (sin recortes),
 * repitiendo en diagonal las que falten (2: A B / B A; 3: A B / C A).
 */
function releaseCover(r: Release, alt = ''): HTMLElement {
  if (r.cover) return bigCover(r.cover, undefined, alt);
  const covers = songsOf(r)
    .map((s) => s.cover)
    .filter((c): c is string => !!c)
    .slice(0, 4);
  if (covers.length === 0) return h('div', { class: 'cover cover--empty', 'aria-hidden': 'true' }, icon('library'));
  const tiles = covers.length === 2 ? [covers[0], covers[1], covers[1], covers[0]] : covers.length === 3 ? [...covers, covers[0]] : covers;
  return h(
    'div',
    { class: `cover-mosaic${covers.length === 1 ? ' cover-mosaic--1' : ''}`, 'aria-hidden': 'true' },
    ...tiles.map((c) => h('img', { src: coverUrl(c), alt: '', loading: 'lazy', width: 600, height: 600 })),
  );
}

async function chooseCover(path: string): Promise<void> {
  const file = await pickImage();
  if (!file) return;
  await act(async () => putCover(path, await prepareCover(file)), 'Portada guardada.');
}

/** Elegir canciones de la biblioteca (las ya elegidas mantienen su orden; las nuevas van al final). */
function pickSongs(title: string, selected: string[], onSave: (ids: string[]) => Promise<unknown>): void {
  const songs = ownSongs();
  const chosen = new Set(selected);
  if (songs.length === 0) {
    customDialog(title, h('p', { class: 'dlg-text' }, 'Tu biblioteca está vacía: sube canciones primero.'));
    return;
  }
  const saveBtn = h('button', { type: 'button', class: 'btn btn--primary' }, 'Guardar');
  saveBtn.onclick = () =>
    busy(saveBtn, async () => {
      const ordered = [...selected.filter((id) => chosen.has(id)), ...songs.map((s) => s.id).filter((id) => chosen.has(id) && !selected.includes(id))];
      await onSave(ordered);
      closeDialog();
    });
  customDialog(
    title,
    h(
      'div',
      { class: 'field' },
      h(
        'ul',
        { class: 'pick-list', role: 'list' },
        ...songs.map((s) =>
          h(
            'li',
            {},
            h(
              'label',
              { class: 'pick-item check' },
              h('input', {
                type: 'checkbox',
                checked: chosen.has(s.id),
                onchange: (e: Event) => ((e.target as HTMLInputElement).checked ? chosen.add(s.id) : chosen.delete(s.id)),
              }),
              h('span', { class: 'pick-text' }, h('span', { class: 'row-title' }, s.title), h('span', { class: 'row-artist' }, artistLine(s))),
            ),
          ),
        ),
      ),
      h('div', { class: 'dlg-actions' }, saveBtn),
    ),
  );
}

export function renderReleases(root: HTMLElement): Dispose {
  const box = h('div', {});
  const formBox = h('div', {});
  const newBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn btn--primary',
      'aria-expanded': 'false',
      onclick: () => {
        const open = formBox.childElementCount === 0;
        newBtn.setAttribute('aria-expanded', String(open));
        formBox.replaceChildren(...(open ? [createForm(() => formBox.replaceChildren())] : []));
        if (open) formBox.querySelector<HTMLInputElement>('input')?.focus();
      },
    },
    icon('plus'),
    'Nuevo lanzamiento',
  );
  const draw = () => {
    const list = store.releases;
    if (list.length === 0) {
      box.replaceChildren(
        h(
          'div',
          { class: 'empty' },
          h('h2', { class: 'empty-title' }, 'Aún no hay lanzamientos'),
          h('p', { class: 'empty-text' }, 'Agrupa canciones como álbum (una portada para todas) o como singles (cada una con la suya) y compártelas con un enlace.'),
        ),
      );
      return;
    }
    box.replaceChildren(
      h(
        'ul',
        { class: 'release-grid', role: 'list' },
        ...list.map((r) =>
          h(
            'li',
            { class: 'release-card' },
            releaseCover(r),
            h(
              'div',
              {},
              h('a', { href: `#/lanzamientos/${r.id}` }, h('span', { class: 'release-card-title' }, r.title)),
              r.shared ? h('p', { class: 'release-card-sub' }, `de ${r.owner}`) : null,
              h('p', { class: 'release-card-sub' }, `${KIND_LABEL[r.kind]} · ${plural(r.songIds.length, 'canción', 'canciones')}`),
            ),
          ),
        ),
      ),
    );
  };
  root.replaceChildren(h('div', { class: 'view' }, viewHead('Lanzamientos', null, canEdit() ? [newBtn] : []), formBox, box));
  draw();
  return onLibrary(draw);
}

function kindControl(name: string, value: ReleaseKind, onChange: (k: ReleaseKind) => void): HTMLElement {
  return h(
    'fieldset',
    { class: 'versions-seg kind-seg' },
    h('legend', { class: 'sr-only' }, 'Tipo de lanzamiento'),
    ...(['album', 'singles'] as const).map((k) =>
      h('label', { class: 'seg' }, h('input', { type: 'radio', name, value: k, checked: k === value, onchange: () => onChange(k) }), h('span', {}, KIND_LABEL[k])),
    ),
  );
}

function createForm(onClose: () => void): HTMLElement {
  let kind: ReleaseKind = 'album';
  let cover: Blob | null = null;
  const chosen = new Set<string>();
  const title = h('input', { class: 'field-input', name: 'title', required: true, maxlength: 120, placeholder: 'Por ejemplo, «Mareas bajas»' });
  const error = h('p', { class: 'form-error', role: 'alert' });
  const preview = h('div', { class: 'cover cover--empty', 'aria-hidden': 'true' }, icon('plus'));
  const kindHint = h('p', { class: 'field-hint' }, 'Una portada para todas las canciones.');
  const setCover = async (file: File) => {
    try {
      cover = await prepareCover(file);
      picker.querySelector('.cover')?.replaceWith(h('img', { class: 'cover', src: URL.createObjectURL(cover), alt: 'Vista previa de la portada' }));
    } catch (err) {
      error.textContent = errorMessage(err);
    }
  };
  const picker = h(
    'div',
    {
      class: 'cover-picker',
      ondragover: (e: Event) => {
        e.preventDefault();
        e.stopPropagation();
        picker.classList.add('is-over');
      },
      ondragleave: () => picker.classList.remove('is-over'),
      ondrop: (e: Event) => {
        e.preventDefault();
        e.stopPropagation();
        picker.classList.remove('is-over');
        const f = (e as DragEvent).dataTransfer?.files?.[0];
        if (f) void setCover(f);
      },
    },
    preview,
    h(
      'div',
      { class: 'field' },
      h('span', { class: 'field-label' }, 'Portada'),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn--ghost btn--start',
          onclick: async () => {
            const f = await pickImage();
            if (f) void setCover(f);
          },
        },
        'Elegir imagen',
      ),
      h('p', { class: 'field-hint' }, 'Arrástrala aquí o elígela. Se recorta a cuadrado y se reduce a 1200 px.'),
    ),
  );
  const songs = ownSongs();
  const submit = h('button', { class: 'btn btn--primary', type: 'submit' }, 'Crear lanzamiento');
  return h(
    'form',
    {
      class: 'create-release',
      'aria-label': 'Nuevo lanzamiento',
      novalidate: true,
      onsubmit: async (e: Event) => {
        e.preventDefault();
        error.textContent = '';
        if (!title.value.trim()) {
          error.textContent = 'Ponle un título al lanzamiento.';
          title.focus();
          return;
        }
        await busy(submit, async () => {
          let id = '';
          const ok = await act(async () => {
            ({ id } = await api<{ id: string }>('POST', '/releases', { title: title.value, kind }));
            if (cover) await putCover(`/releases/${id}/cover`, cover);
            const ids = songs.map((s) => s.id).filter((sid) => chosen.has(sid));
            if (ids.length) await api('PUT', `/releases/${id}/items`, { songIds: ids });
          });
          if (!ok) return;
          onClose();
          go(`#/lanzamientos/${id}`);
        });
      },
    },
    h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Título'), title),
    h(
      'div',
      { class: 'field' },
      h('span', { class: 'field-label' }, 'Tipo'),
      kindControl('new-kind', kind, (k) => {
        kind = k;
        kindHint.textContent = k === 'album' ? 'Una portada para todas las canciones.' : 'Cada canción lleva su propia portada; la del lanzamiento es opcional.';
      }),
      kindHint,
    ),
    picker,
    songs.length
      ? h(
          'fieldset',
          { class: 'field field--bare' },
          h('legend', { class: 'field-label' }, 'Canciones de tu biblioteca'),
          h(
            'ul',
            { class: 'pick-list pick-list--short', role: 'list' },
            ...songs.map((s) =>
              h(
                'li',
                {},
                h(
                  'label',
                  { class: 'pick-item check' },
                  h('input', { type: 'checkbox', onchange: (ev: Event) => ((ev.target as HTMLInputElement).checked ? chosen.add(s.id) : chosen.delete(s.id)) }),
                  h('span', { class: 'pick-text' }, h('span', { class: 'row-title' }, s.title), h('span', { class: 'row-artist' }, artistLine(s))),
                ),
              ),
            ),
          ),
          h('p', { class: 'field-hint' }, 'También podrás subir canciones nuevas directamente dentro del lanzamiento.'),
        )
      : null,
    error,
    h('div', { class: 'view-actions' }, submit, h('button', { type: 'button', class: 'btn btn--plain', onclick: onClose }, 'Cancelar')),
  );
}

export function renderRelease(root: HTMLElement, id: string): Dispose {
  let disposeList: Dispose = () => {};
  const draw = () => {
    disposeList();
    const r = releaseById(id);
    if (!r) {
      root.replaceChildren(
        h(
          'div',
          { class: 'view' },
          backLink('#/lanzamientos', 'Lanzamientos'),
          h('div', { class: 'empty' }, h('h1', { class: 'empty-title' }, 'Este lanzamiento ya no existe'), h('p', { class: 'empty-text' }, 'Puede que se haya borrado o que ya no lo compartan contigo.')),
        ),
      );
      return;
    }
    const songs = songsOf(r);
    const editable = canEdit(r);
    const total = songs.reduce((n, s) => n + (songDuration(s) ?? 0), 0);
    const source = `${KIND_LABEL[r.kind]} · ${r.title}`;
    const saveOrder = (ids: string[]) => act(() => api('PUT', `/releases/${r.id}/items`, { songIds: ids }));
    const move = (i: number, d: number) => {
      const ids = [...r.songIds];
      const j = i + d;
      if (j < 0 || j >= ids.length) return;
      [ids[i], ids[j]] = [ids[j], ids[i]];
      void saveOrder(ids);
    };
    const fileInput = h('input', {
      type: 'file',
      multiple: true,
      accept: ACCEPT,
      hidden: true,
      onchange: () => {
        if (!fileInput.files?.length) return;
        enqueue([...fileInput.files], { releaseId: r.id });
        toast('Subiendo. Las canciones aparecerán aquí al terminar; el progreso está en Subir.');
      },
    });

    const songCover = (s: Song): HTMLElement =>
      r.kind === 'album'
        ? h('span', {})
        : !editable
          ? coverSlot(s).el
          : h(
              'button',
              {
                type: 'button',
                class: 'single-cover',
                'aria-label': s.cover ? `Cambiar la portada de ${s.title}` : `Poner portada a ${s.title}`,
                title: s.cover ? 'Cambiar portada' : 'Poner portada',
                onclick: () => void chooseCover(`/songs/${s.id}/cover`),
              },
              s.cover ? h('img', { src: coverUrl(s.cover), alt: '', width: 40, height: 40, loading: 'lazy' }) : icon('plus'),
            );
    const songItems = (s: Song, i: number): MenuItem[] =>
      editable
        ? songMenu(s, [
            ...(i > 0 ? [{ label: 'Subir en la lista', icon: 'arrowUp' as const, action: () => move(i, -1) }] : []),
            ...(i < songs.length - 1 ? [{ label: 'Bajar en la lista', icon: 'arrowDown' as const, action: () => move(i, 1) }] : []),
            ...(r.kind === 'singles' && s.cover
              ? [{ label: 'Quitar portada', icon: 'close' as const, action: () => void act(() => api('DELETE', `/songs/${s.id}/cover`)) }]
              : []),
            { label: 'Quitar del lanzamiento', icon: 'close', action: () => void saveOrder(r.songIds.filter((x) => x !== s.id)) },
          ])
        : songMenu(s);

    const list = songList(songs, {
      source,
      header: false,
      className: `songs--release${r.kind === 'album' ? ' songs--album' : ''}`,
      onReorder: editable ? (ids) => void saveOrder(ids) : undefined,
      art: songCover,
      menu: songItems,
    });
    disposeList = list.dispose;

    const menuItems = (): MenuItem[] => {
      if (r.shared) {
        return [
          {
            label: 'Quitar de mis lanzamientos',
            icon: 'close',
            action: async () => {
              const ok = await confirmDialog({
                title: `¿Quitar «${r.title}» de tus lanzamientos?`,
                body: `Dejarás de verlo y de poder escucharlo. ${r.owner} puede volver a compartirlo contigo.`,
                confirm: 'Quitar',
                danger: true,
              });
              if (ok && (await act(() => api('DELETE', `/releases/${r.id}/members/${store.user!.id}`), `«${r.title}» ya no está en tus lanzamientos.`))) {
                go('#/lanzamientos');
              }
            },
          },
        ];
      }
      if (!editable) return publicLinkItems('release', r.id);
      return [
        { label: 'Compartir con un usuario…', icon: 'share', action: () => shareWithUser(r) },
        ...publicLinkItems('release', r.id),
        {
          label: 'Renombrar',
          icon: 'edit',
          action: async () => {
            const t = await promptDialog({ title: 'Renombrar lanzamiento', label: 'Título', value: r.title, confirm: 'Guardar', maxLength: 120 });
            if (t) await act(() => api('PATCH', `/releases/${r.id}`, { title: t }));
          },
        },
        {
          label: r.kind === 'album' ? 'Convertir en singles' : 'Convertir en álbum',
          icon: 'versions',
          action: () => void act(() => api('PATCH', `/releases/${r.id}`, { kind: r.kind === 'album' ? 'singles' : 'album' })),
        },
        { label: r.cover ? 'Cambiar portada' : 'Poner portada', icon: 'image', action: () => void chooseCover(`/releases/${r.id}/cover`) },
        {
          label: 'Borrar lanzamiento',
          icon: 'trash',
          danger: true,
          action: async () => {
            const ok = await confirmDialog({
              title: `¿Borrar «${r.title}»?`,
              body: 'Se borra el lanzamiento y su portada, y deja de estar compartido. Las canciones siguen en tu biblioteca. No se puede deshacer.',
              confirm: 'Borrar lanzamiento',
              danger: true,
            });
            if (ok && (await act(() => api('DELETE', `/releases/${r.id}`)))) go('#/lanzamientos');
          },
        },
      ];
    };
    const missingCovers = editable && r.kind === 'singles' && songs.some((s) => !s.cover);

    root.replaceChildren(
      h(
        'div',
        { class: 'view' },
        topbar('#/lanzamientos', 'Lanzamientos', menuItems().length ? menuItems : null, `Opciones de ${r.title}`),
        h(
          'header',
          { class: 'release-hero' },
          releaseCover(r, `Portada de ${r.title}`),
          h(
            'div',
            {},
            h('p', { class: 'release-kind' }, KIND_LABEL[r.kind]),
            h('h1', { class: 'view-title', id: 'view-title' }, r.title),
            r.shared ? h('p', { class: 'release-owner' }, `Compartido por ${r.owner}`) : null,
            h('p', { class: 'release-meta' }, [plural(songs.length, 'canción', 'canciones'), total ? time(total) : null, r.releaseDate ? longDate(r.releaseDate) : null].filter(Boolean).join(' · ')),
            h(
              'div',
              { class: 'action-row' },
              songs.length ? h('button', { type: 'button', class: 'play-btn play-btn--accent', 'aria-label': `Reproducir ${r.title}`, onclick: () => playList(songs, 0, { source }) }, icon('play')) : null,
              editable ? iconButton('plus', 'Añadir canciones', { class: 'icon-btn icon-btn--soft', onclick: () => pickSongs(`Canciones de «${r.title}»`, r.songIds, saveOrder) }) : null,
              editable ? h('button', { type: 'button', class: 'btn btn--ghost btn--compact', onclick: () => fileInput.click() }, icon('upload'), 'Subir') : null,
              fileInput,
            ),
          ),
        ),
        missingCovers ? h('p', { class: 'hint' }, 'Toca la miniatura de cada single para elegir su portada.') : null,
        songs.length
          ? list.el
          : h(
              'div',
              { class: 'empty' },
              h('h2', { class: 'empty-title' }, 'Sin canciones todavía'),
              editable ? h('p', { class: 'empty-text' }, 'Añade canciones de tu biblioteca con + o sube nuevas directamente aquí.') : null,
            ),
      ),
    );
  };
  draw();
  const off = onLibrary(draw);
  return () => {
    off();
    disposeList();
  };
}

/** Diálogo del dueño: compartir con un usuario registrado y ver o quitar con quién está compartido. */
function shareWithUser(r: Release): void {
  const input = h('input', {
    class: 'field-input',
    id: 'member-name',
    name: 'username',
    autocomplete: 'off',
    autocapitalize: 'none',
    spellcheck: 'false',
    placeholder: 'Nombre de usuario…',
    'aria-describedby': 'member-error',
    autofocus: true,
  });
  const error = h('p', { class: 'form-error', role: 'alert', id: 'member-error' });
  const submit = h('button', { class: 'btn btn--primary', type: 'submit' }, 'Compartir');
  const listBox = h('div', { class: 'members', 'aria-live': 'polite' }, h('p', { class: 'dlg-text' }, 'Cargando…'));

  const drawMembers = async () => {
    try {
      const { members } = await api<{ members: Member[] }>('GET', `/releases/${r.id}/members`);
      if (!members.length) {
        listBox.replaceChildren(h('p', { class: 'dlg-text' }, 'Todavía no lo has compartido con nadie.'));
        return;
      }
      listBox.replaceChildren(
        h('p', { class: 'field-label' }, 'Compartido con'),
        h(
          'ul',
          { class: 'pick-list', role: 'list' },
          ...members.map((m) =>
            h(
              'li',
              { class: 'member-row' },
              h('span', { class: 'member-name' }, m.username),
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn--plain',
                  'aria-label': `Dejar de compartir con ${m.username}`,
                  onclick: async () => {
                    try {
                      await api('DELETE', `/releases/${r.id}/members/${m.userId}`);
                      toast(`${m.username} ya no ve «${r.title}».`);
                      await drawMembers();
                    } catch (err) {
                      error.textContent = errorMessage(err);
                    }
                  },
                },
                'Quitar',
              ),
            ),
          ),
        ),
      );
    } catch (err) {
      listBox.replaceChildren(h('p', { class: 'form-error' }, errorMessage(err)));
    }
  };

  const form = h(
    'form',
    {
      class: 'member-form',
      novalidate: true,
      onsubmit: async (e: Event) => {
        e.preventDefault();
        error.textContent = '';
        const name = input.value.trim();
        if (!name) {
          error.textContent = 'Escribe el nombre de usuario con quien quieres compartirlo.';
          input.focus();
          return;
        }
        await busy(submit, async () => {
          try {
            const { member } = await api<{ member: Member }>('POST', `/releases/${r.id}/members`, { username: name });
            toast(`Compartido con ${member.username}: ya le aparece en sus lanzamientos.`);
            input.value = '';
            await drawMembers();
          } catch (err) {
            error.textContent = errorMessage(err);
            input.focus();
          }
        });
      },
    },
    h('label', { class: 'sr-only', for: 'member-name' }, 'Usuario'),
    input,
    submit,
  );

  customDialog(
    'Compartir con un usuario',
    h(
      'div',
      { class: 'field field--roomy' },
      h('p', { class: 'dlg-text' }, `Le aparecerá «${r.title}» en sus lanzamientos. Podrá escucharlo, pero no cambiarlo. No ocupa su espacio.`),
      form,
      error,
      listBox,
    ),
  );
  void drawMembers();
}
