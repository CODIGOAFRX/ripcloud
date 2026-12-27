import { api, errorMessage } from '../api';
import { agitar } from '../transiciones';
import { h } from '../dom';
import { syncLibrary } from '../store';
import { WaveScrubber } from '../waveform';
import { busy } from './common';

/** Acceso y registro. `onDone` se llama con la biblioteca de la sesión ya cargada. */
export function renderAuth(root: HTMLElement, onDone: () => void, initial: 'login' | 'register' = 'login'): void {
  let mode: 'login' | 'register' = 'login';
  const error = h('p', { class: 'form-error', role: 'alert', id: 'auth-error' });
  const user = h('input', {
    class: 'field-input',
    id: 'auth-user',
    name: 'username',
    autocomplete: 'username',
    autocapitalize: 'none',
    spellcheck: 'false',
    required: true,
    minlength: 3,
    maxlength: 32,
    'aria-describedby': 'auth-error',
  });
  const pass = h('input', {
    class: 'field-input',
    id: 'auth-pass',
    name: 'password',
    type: 'password',
    autocomplete: 'current-password',
    required: true,
    'aria-describedby': 'auth-error',
  });
  const hint = h('p', { class: 'field-hint', id: 'auth-hint', hidden: true }, '3–32 caracteres: minúsculas, números, punto o guion. Contraseña de 8 o más.');
  const submit = h('button', { class: 'btn btn--primary', type: 'submit' }, 'Entrar');
  const tabLogin = h('button', { type: 'button', class: 'auth-tab', role: 'tab', 'aria-selected': 'true', id: 'tab-login' }, 'Entrar');
  const tabReg = h('button', { type: 'button', class: 'auth-tab', role: 'tab', 'aria-selected': 'false', id: 'tab-reg' }, 'Crear cuenta');

  const setMode = (m: typeof mode) => {
    mode = m;
    tabLogin.setAttribute('aria-selected', String(m === 'login'));
    tabReg.setAttribute('aria-selected', String(m === 'register'));
    submit.textContent = m === 'login' ? 'Entrar' : 'Crear cuenta';
    pass.autocomplete = m === 'login' ? 'current-password' : 'new-password';
    pass.minLength = m === 'login' ? 0 : 8;
    hint.hidden = m === 'login';
    error.textContent = '';
  };
  tabLogin.onclick = () => setMode('login');
  tabReg.onclick = () => setMode('register');

  const finish = async (path: string, body: unknown) => {
    await api('POST', path, body);
    await syncLibrary();
    onDone();
  };

  const form = h(
    'form',
    {
      class: 'auth-card',
      'aria-labelledby': 'auth-title',
      novalidate: true,
      onsubmit: async (e: Event) => {
        e.preventDefault();
        error.textContent = '';
        const username = user.value.trim();
        if (!username || !pass.value) {
          error.textContent = 'Escribe tu usuario y tu contraseña.';
          agitar(submit.form?.querySelector<HTMLElement>('input'));
          (username ? pass : user).focus();
          return;
        }
        await busy(submit, async () => {
          try {
            await finish(mode === 'login' ? '/auth/login' : '/auth/register', { username, password: pass.value });
          } catch (err) {
            error.textContent = errorMessage(err);
          }
        });
      },
    },
    h('h2', { class: 'sr-only', id: 'auth-title' }, 'Acceso'),
    h('div', { class: 'auth-tabs', 'data-barra': 'acceso', role: 'tablist', 'aria-label': 'Modo' }, tabLogin, tabReg),
    h('label', { class: 'field', for: 'auth-user' }, h('span', { class: 'field-label' }, 'Usuario'), user),
    h('label', { class: 'field', for: 'auth-pass' }, h('span', { class: 'field-label' }, 'Contraseña'), pass),
    hint,
    error,
    submit,
    h('p', { class: 'auth-or' }, 'o'),
    h(
      'button',
      {
        type: 'button',
        class: 'btn btn--ghost',
        onclick: async (e: Event) => {
          error.textContent = '';
          await busy(e.currentTarget as HTMLButtonElement, async () => {
            try {
              await finish('/auth/login', { username: 'demo', password: 'demo' });
            } catch (err) {
              error.textContent = errorMessage(err);
            }
          });
        },
      },
      'Entrar como demo',
    ),
    h('p', { class: 'auth-note' }, 'La demo es de solo lectura: escucha, cambia de versión y curiosea. Las cuentas nuevas tienen 100 MB.'),
  );

  const wave = new WaveScrubber({ label: '', onSeek: () => {} });
  wave.el.removeAttribute('role');
  wave.el.removeAttribute('tabindex');
  wave.el.setAttribute('aria-hidden', 'true');
  wave.el.style.height = '72px';
  wave.el.style.cursor = 'default';
  wave.el.style.pointerEvents = 'none';
  const demoPeaks = Array.from({ length: 120 }, (_, i) => 0.25 + 0.6 * Math.abs(Math.sin(i * 0.21) * Math.cos(i * 0.057)) + (i % 7 === 0 ? 0.15 : 0));
  wave.setPeaks(demoPeaks);
  wave.setDuration(100);
  wave.setTime(38);

  root.replaceChildren(
    h(
      'div',
      { class: 'auth' },
      h(
        'section',
        { class: 'auth-brand' },
        h('h1', { class: 'wordmark', translate: 'no' }, 'RIPCLOUD'),
        h('p', { class: 'auth-lede' }, 'Tu música en tu nube. Súbela una vez y escúchala en streaming desde el móvil o el ordenador, sin ocupar espacio.'),
        h('div', { class: 'auth-wave' }, wave.el),
      ),
      form,
    ),
  );
  setMode(initial);
  user.focus();
}
