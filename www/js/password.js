// Set a new password: opened by a "Forgot password" link and from Settings.
import { S } from './state.js';
import { t } from './i18n.js';
import { esc } from './util.js';
import { openSheet, closeSheet, field, readForm, registerActions, toast, $ } from './ui.js';
import { setPassword, passwordProblem } from './auth.js';
import { problemKey } from './net.js';

const input = name =>
  `<input class="input" type="password" name="${name}" autocomplete="new-password" required>`;

export function openPasswordSheet() {
  openSheet({
    title: t('auth.setPassword'),
    // The hidden username tells a password manager which login to update.
    body: `<form id="pwForm" novalidate>
        <input type="text" name="username" autocomplete="username" value="${esc(S.user?.email || '')}" hidden>
        ${field(t('auth.newPassword'), input('password'), t('auth.passwordShort'))}
        ${field(t('auth.repeatPassword'), input('repeat'))}
        <div id="pwError" role="alert"></div>
      </form>`,
    footer: `<button class="btn primary" type="submit" form="pwForm">${esc(t('common.save'))}</button>`,
    onMount(sheet) {
      const form = $('#pwForm', sheet), save = $('.sheet-foot .btn', sheet);
      const say = msg => { $('#pwError', form).innerHTML = msg ? `<div class="auth-error">${esc(msg)}</div>` : ''; };
      form.addEventListener('submit', async e => {
        e.preventDefault();
        if (save.disabled) return;
        const f = readForm(form);
        const wrong = passwordProblem(f.password, f.repeat);
        if (wrong) { say(t(wrong)); return; }
        if (!navigator.onLine) { say(t('app.offline')); return; }
        say(''); save.disabled = true;
        try {
          await setPassword(f.password);
          // The sheet may have been closed, or another opened, meanwhile.
          if (form.isConnected) closeSheet();
          toast(t('auth.passwordSaved'), 'good');
        } catch (err) {
          const why = t(problemKey(err));
          if (form.isConnected) say(why); else toast(why, 'warn');
        } finally { save.disabled = false; }
      });
    }
  });
}

registerActions({ changePassword: openPasswordSheet });
