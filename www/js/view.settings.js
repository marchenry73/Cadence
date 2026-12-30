// Settings — appearance, calendar behaviour, categories, workspace, support,
// data + the real self-service account deletion.
import { S, savePrefs, categories, save, remove } from './state.js';
import { t, EN, LANGS, setLang, dayNames } from './i18n.js';
import { esc } from './util.js';
import { ACCENTS } from './config.js';
import { signOut, deleteAccount, saveProfile, requestGoogleCalendarAccess } from './auth.js';
import { openCategorySheet } from './sheets.js';
import { submitTicket, myTickets, isAdmin, allTickets, setTicketStatus, ticketThread, replyToTicket } from './support.js';
import { storageUsed } from './images.js';
import { openIdealSheet, idealIsSet, ideal } from './ideal.js';
import { googleConnected, syncGoogleCalendar, googleSyncBlockedReason, resetGoogleSyncBlock, googleAllDaySkipped } from './google.js';
import { downloadICS, pickICSFile, parseICS, importICSEvents } from './ics.js';
import { TONES, toneLabel, playTone, requestNotifications, notificationsAllowed, canNotify, shadeEnabled, shadeSupported, setShade } from './notify.js';
import { CONFIG } from './config.js';
import { openSheet, closeSheet, confirmSheet, toast, haptic, registerActions, readForm, field, guestBlocked, switchRow, pickOne, colorName } from './ui.js';
import { updater } from './update.js';
import { droppedWrites, ackDropped, outboxCount, problemKey } from './net.js';

const toggleRow = (label, name, on) =>
  switchRow(esc(label), on, `data-act="prefToggle" data-name="${name}"`);

// Starter categories most people end up creating anyway — one tap each
// beats typing them, and consistent names make the week view readable.
// Names come from i18n (`cat.*`) and are saved in the language active at the
// time, so a suggestion is hidden if a category already has its name in that
// language or in English (the starter set an older build created).
const SUGGESTED_CATS = [
  { key: 'cat.deepWork', color: '#E8604A' },
  { key: 'cat.meetings', color: '#4F86C6' },
  { key: 'cat.admin', color: '#8A7E70' },
  { key: 'cat.health', color: '#3E8E7E' },
  { key: 'cat.family', color: '#C15B7C' },
  { key: 'cat.learning', color: '#8670B3' },
  { key: 'cat.errands', color: '#C97A3A' },
  { key: 'cat.rest', color: '#8FA84E' }
];

function suggestedCats(existing) {
  const have = new Set(existing.map(c => (c.name || '').trim().toLowerCase()));
  return SUGGESTED_CATS
    .filter(s => !have.has(t(s.key).toLowerCase()) && !have.has(EN[s.key].toLowerCase()))
    .map(s => ({ name: t(s.key), color: s.color }));
}

export default {
  id: 'settings',
  render() {
    return `<div class="pad settings">
      <div class="section-head"><span class="eyebrow">${esc(t('set.appearance'))}</span></div>
      <div class="card">
        <div class="row-label">${esc(t('set.theme'))}</div>
        <div class="segmented">
          ${['system', 'light', 'dark'].map(th => `<button class="seg-item${S.prefs.theme === th ? ' on' : ''}" aria-pressed="${S.prefs.theme === th}" data-act="prefSeg" data-name="theme" data-value="${th}">${esc(t('set.' + th))}</button>`).join('')}
        </div>
        <div class="row-label">${esc(t('set.accent'))}</div>
        <div class="swatches" role="radiogroup" aria-label="${esc(t('set.accent'))}">${ACCENTS.map(c => `<button class="swatch${S.prefs.accent === c ? ' on' : ''}" style="background:${c}" data-act="prefColor" data-value="${c}" role="radio" aria-checked="${S.prefs.accent === c}" aria-label="${esc(colorName(c))}"></button>`).join('')}</div>
        <div class="row-label">${esc(t('set.density'))}</div>
        <div class="segmented">
          ${['comfortable', 'compact'].map(d => `<button class="seg-item${S.prefs.density === d ? ' on' : ''}" aria-pressed="${S.prefs.density === d}" data-act="prefSeg" data-name="density" data-value="${d}">${esc(t('set.' + d))}</button>`).join('')}
        </div>
        <div class="row-label">${esc(t('set.language'))}</div>
        <select class="input" onchange="window.cadenceSetLang(this.value)">
          ${LANGS.map(l => `<option value="${l.code}"${S.prefs.lang === l.code ? ' selected' : ''}>${esc(l.native)}</option>`).join('')}
        </select>
      </div>

      <div class="section-head"><span class="eyebrow">${esc(t('nav.calendar'))}</span></div>
      <div class="card">
        ${toggleRow(t('set.clock24'), 'clock24', S.prefs.clock24)}
        <div class="row-label">${esc(t('set.focusWindow'))}</div>
        <p class="dim small">${esc(t('set.focusHint'))}</p>
        <div class="field-row">
          <input class="input" type="time" aria-label="${esc(t('set.focusStart'))}" value="${String(Math.floor(S.prefs.focus_start / 60)).padStart(2, '0')}:${String(S.prefs.focus_start % 60).padStart(2, '0')}" onchange="window.cadenceFocusChange('start', this.value)">
          <input class="input" type="time" aria-label="${esc(t('set.focusEnd'))}" value="${String(Math.floor(S.prefs.focus_end / 60)).padStart(2, '0')}:${String(S.prefs.focus_end % 60).padStart(2, '0')}" onchange="window.cadenceFocusChange('end', this.value)">
        </div>
        <div class="row-label">${esc(t('set.weekStart'))}</div>
        <div class="segmented">
          ${[0, 1].map(v => `<button class="seg-item${S.prefs.week_starts === v ? ' on' : ''}" aria-pressed="${S.prefs.week_starts === v}" data-act="prefSeg" data-name="week_starts" data-value="${v}">${esc(dayNames(false)[v])}</button>`).join('')}
        </div>
      </div>

      <div class="section-head"><span class="eyebrow">${esc(t('set.categories'))}</span></div>
      <div class="card">
        <div class="list">${categories().map(c => `
          <button class="cat-row tap" data-act="editCat" data-id="${c.id}">
            <i class="dot" style="background:${c.color}"></i>${esc(c.name)}
          </button>`).join('')}</div>
        <div class="row-label">${esc(t('set.suggestions'))}</div>
        <div class="chip-row">
          ${suggestedCats(categories()).map(s => `<button class="chip tap" data-act="addSuggestedCat" data-name="${esc(s.name)}" data-color="${s.color}">
              <i class="dot" style="background:${s.color}"></i>${esc(s.name)}</button>`).join('')}
        </div>
        <button class="btn ghost sm" data-act="addCat">${esc(t('set.addCategory'))}</button>
      </div>

      <div class="section-head"><span class="eyebrow">${esc(t('set.alertsHead'))}</span></div>
      <div class="card">
        ${toggleRow(t('set.reminders'), 'reminders', S.prefs.reminders)}
        ${toggleRow(t('set.haptics'), 'haptics', S.prefs.haptics)}
        <div class="row-label">${esc(t('set.leadTime'))}</div>
        <div class="segmented">
          ${[0, 5, 10, 15, 30].map(m => `<button class="seg-item${Number(S.prefs.remind_lead) === m ? ' on' : ''}" aria-pressed="${Number(S.prefs.remind_lead) === m}" data-act="prefSeg" data-name="remind_lead" data-value="${m}">${esc(m ? t('set.leadMin', { n: m }) : t('set.onTime'))}</button>`).join('')}
        </div>
        <div class="row-label">${esc(t('set.tone'))} <span class="dim">${esc(t('set.tonePreview'))}</span></div>
        <div class="chip-row">
          ${Object.keys(TONES).map(k => `<button class="chip tap${S.prefs.tone === k ? ' on' : ''}" aria-pressed="${S.prefs.tone === k}" data-act="pickTone" data-k="${k}">${esc(toneLabel(k))}</button>`).join('')}
        </div>
        ${notificationsAllowed() || !canNotify() ? '' : `<button class="btn ghost sm" data-act="enableNotifs">${esc(t('set.enableNotifs'))}</button>`}
        ${shadeSupported() ? switchRow(esc(t('set.shade')), shadeEnabled(), 'data-act="toggleShade"') : ''}
      </div>

      <div class="section-head"><span class="eyebrow">${esc(t('set.calShare'))}</span></div>
      <div class="card">
        <p class="dim small">${esc(t('set.calHint'))}</p>
        <div class="btn-stack">
          <button class="btn ghost" id="gcalBtn" style="display:none" data-act="importGoogleCal">${esc(t('set.gcalSync'))}</button>
          <button class="btn ghost" data-act="importCalendar">${esc(t('set.icsImport'))}</button>
          <button class="btn ghost" data-act="exportCalendar">${esc(t('set.icsExport'))}</button>
        </div>
        ${googleAllDaySkipped() ? `<p class="dim small" id="gcalAllDay" style="margin-top:10px">${esc(t('gsync.allDaySkipped', { n: googleAllDaySkipped() }))}</p>` : ''}
      </div>

      <div class="section-head"><span class="eyebrow">${esc(t('set.progressHead'))}</span></div>
      <div class="card">
        <button class="btn ghost" data-act="editIdeal">${esc(t(idealIsSet() ? 'rev.reviseIdeal' : 'rev.defineIdeal'))}</button>
        ${idealIsSet() ? `<p class="dim small">${esc(ideal().statement || t('set.noStatement'))}</p>` : ''}
        ${S.guest ? `<p class="dim small" style="margin-top:10px">${esc(t('set.boardGuest'))}</p>` : `
        ${field(t('set.nickname'), `<input class="input" name="nickname" value="${esc(S.prefs.nickname || '')}"
          placeholder="e.g. sam_r" autocomplete="off" autocapitalize="none">`,
          t('set.nicknameHint'))}
        ${toggleRow(t('set.showOnBoard'), 'leaderboard_opt_in', S.prefs.leaderboard_opt_in !== false)}`}
      </div>

      <div class="section-head"><span class="eyebrow">${esc(t('nav.team'))}</span></div>
      <div class="card">
        <p class="dim small">${esc(S.org ? S.org.name : t('team.none'))}</p>
        <button class="btn ghost" data-act="goTab" data-route="team">${esc(t('nav.team'))}</button>
      </div>

      <div class="section-head"><span class="eyebrow">${esc(t('set.support'))}</span></div>
      <div class="card">
        <button class="btn ghost" data-act="openSupport">${esc(t('sup.support'))}</button>
        ${S.guest ? '' : `<button class="btn ghost" data-act="openMyTickets">${esc(t('sup.history'))}</button>
        <button class="btn ghost" id="adminInbox" style="display:none" data-act="openInbox">Support inbox — all users</button>`}
      </div>

      <div class="section-head"><span class="eyebrow">${esc(t('set.account'))}</span></div>
      <div class="card">
        ${S.guest ? `
          <p class="dim small">${esc(t('guest.bannerBody'))}</p>
          <button class="btn primary" data-act="exitGuest">${esc(t('guest.exit'))}</button>
        ` : `
          <div class="dim small mono">${esc(S.user?.email || '')}</div>
          <button class="btn ghost" data-act="changePassword">${esc(t('auth.setPassword'))}</button>
          <button class="btn ghost" data-act="doSignOut">${esc(t('set.signOut'))}</button>
          <button class="btn ghost danger-text" data-act="openDelete">${esc(t('set.deleteAccount'))}</button>
        `}
      </div>

      <div id="droppedRow"></div>
      <div id="updateRow"></div>
      <div class="version-row dim small">Cadence v${esc(CONFIG.version)} · ${esc(CONFIG.build)}</div>
    </div>`;
  },
  async onMount(root) {
    const nick = root.querySelector('input[name=nickname]');
    if (nick) nick.addEventListener('change', () => {
      const v = String(nick.value || '').trim().replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 20);
      nick.value = v;
      savePrefs({ nickname: v || null });
      toast(t(v ? 'set.nickSaved' : 'set.offBoard'), 'good');
    });
    // Only rendered when there is something to report, so this is never an
    // empty panel. Before this, a refused write went into IndexedDB and
    // nothing in the app ever read it back out.
    droppedWrites().then(list => {
      const row = root.querySelector('#droppedRow');
      if (!row || !list.length) return;
      row.innerHTML = `<div class="section-head"><span class="eyebrow">${esc(t('app.droppedTitle'))}</span></div>
        <div class="card" style="border-color:var(--danger)">
          <p class="dim small">${esc(t('app.droppedBody'))}</p>
          ${list.map(r => `<div class="small"><strong>${esc(r.table || '?')}</strong>
            <span class="dim"> · ${esc(new Date(r.at).toLocaleString())}</span>
            <div class="dim small">${esc(r.message || '')}</div></div>`).join('')}
          <button class="btn ghost sm" data-act="ackDropped">${esc(t('app.droppedAck'))}</button>
        </div>`;
    });
    updater.check();   // #updateRow is drawn by updatecard.js
    if (S.guest) return;
    if (await googleConnected()) { const g = root.querySelector('#gcalBtn'); if (g) g.style.display = ''; }
    if (await isAdmin()) { const b = root.querySelector('#adminInbox'); if (b) b.style.display = ''; }
  }
};

// t() has no plurals, so each count sits after a label ("Events imported: 3")
// and reads correctly at any number, in any language.
export function icsImportMessage({ imported, already, skippedAllDay, cut, firstOnly }) {
  const parts = [];
  if (imported) parts.push(skippedAllDay
    ? t('ics.importedSkipped', { n: imported, s: skippedAllDay })
    : t('ics.imported', { n: imported }));
  else if (skippedAllDay) parts.push(t('ics.allDayOnly', { n: skippedAllDay }));
  if (already) parts.push(t('ics.already', { n: already }));
  // Nothing new came in, so how much of it was written out is old news.
  if (cut && (imported || !already)) parts.push(t('ics.repeatsCut', { n: cut }));
  if (firstOnly && (imported || !already)) parts.push(t('ics.repeatsFirst', { n: firstOnly }));
  return parts.join(' · ') || t('ics.nothing');
}

const kindLabel = k => ({ support: t('sup.kindHelp'), feedback: t('sup.kindIdea'), bug: t('sup.kindBug') })[k] || k;

// Both sides render the same thread; only the side it leans to changes.
async function loadThread(root, ticket, viewingAsAdmin) {
  const host = root.querySelector('#thread');
  if (!host || !ticket) return;
  let msgs, failed = null;
  try { msgs = await ticketThread(ticket.id); }
  catch (err) { failed = problemKey(err); }
  // The opening message is the customer's, so it leans to their side.
  const first = `<div class="msg ${viewingAsAdmin ? 'them' : 'me'}"><p>${esc(ticket.body || '')}</p>
    <span class="msg-at dim">${esc(new Date(ticket.created_at).toLocaleString())}</span></div>`;
  // Replies that failed to load are not "no replies": say so under the opener.
  if (failed) { host.innerHTML = first + `<div class="dim small" role="alert">${esc(t(failed))}</div>`; return; }
  host.innerHTML = first + (msgs.map(m => {
    const mineSide = viewingAsAdmin ? m.from_admin : !m.from_admin;
    return `<div class="msg ${mineSide ? 'me' : 'them'}">
      <p>${esc(m.body)}</p>
      <span class="msg-at dim">${m.from_admin ? t('sup.fromSupport') : t('sup.fromCustomer')} · ${esc(new Date(m.created_at).toLocaleString())}</span>
    </div>`;
  }).join('') || '');
}
let inboxRows = [];

function inboxList(rows) {
  if (!rows.length) return `<div class="empty-state">No messages yet.</div>`;
  return `<div class="list">${rows.map((r, i) => `
    <button class="rail-goal tap" style="width:100%;text-align:left;background:var(--surface-2);border-radius:10px;padding:10px;display:flex;gap:10px;align-items:flex-start"
      data-act="openTicket" data-i="${i}">
      <span style="flex:1">
        <span style="display:block;font-weight:700">#${r.ticket_no || '–'} · ${esc(r.subject || t('sup.noSubject'))}</span>
        <span class="dim small">${esc(r.full_name || r.username || 'unknown')}
          ${r.customer_no ? '· C' + r.customer_no : ''} · ${esc(kindLabel(r.kind))}
          · ${esc(r.platform || 'web')} · ${esc(new Date(r.created_at).toLocaleDateString())}</span>
      </span>
      ${r.status && r.status !== 'open' ? '<span class="dim small">✓</span>' : '<span class="live">new</span>'}
    </button>`).join('')}</div>`;
}

registerActions({
  prefSeg: d => { savePrefs({ [d.name]: /^\d+$/.test(d.value) ? Number(d.value) : d.value }); haptic('light'); window.cadenceRerender(); },
  prefColor: d => { savePrefs({ accent: d.value }); window.cadenceApplyAccent(d.value); window.cadenceRerender(); },
  // Flips what the switch SHOWS, not the stored value. The leaderboard switch
  // is opt-out: it shows on for anything but false, so a null from a stored
  // prefs row would have saved !null === true and the first tap did nothing.
  prefToggle: (d, node) => {
    savePrefs({ [d.name]: node.getAttribute('aria-checked') !== 'true' });
    haptic('light');
    window.cadenceRerender();
  },

  // Clears the warning, not the loss: the rows are gone and only the user can
  // retype them. Saying so is the point of the card.
  ackDropped: () => { ackDropped().then(() => window.cadenceRerender()); },

  addCat: () => openCategorySheet(),
  editCat: d => openCategorySheet(d.id),

  addSuggestedCat: d => {
    save('categories', { name: d.name, color: d.color, sort: categories().length });
    haptic('success');
    window.cadenceRerender();
  },
  pickTone: d => { savePrefs({ tone: d.k }); playTone(d.k); window.cadenceRerender(); },
  enableNotifs: async () => {
    const ok = await requestNotifications();
    toast(t(ok ? 'set.notifsOn' : 'set.permDenied'), ok ? 'good' : 'warn');
    window.cadenceRerender();
  },
  toggleShade: async () => {
    const on = !shadeEnabled();
    if (on && !(await requestNotifications())) { toast(t('set.permDenied'), 'warn'); return; }
    setShade(on);   // posts today's list itself; startTaskShade() keeps it current
    haptic('light');
    window.cadenceRerender();
  },

  exportCalendar: () => { downloadICS(); haptic('success'); toast(t('set.icsDownloaded'), 'good'); },
  importCalendar: async () => {
    const file = await pickICSFile();
    if (!file) return;
    try {
      const result = importICSEvents(parseICS(await file.text()));
      haptic('success');
      // All-day events used to vanish while the toast still said success.
      const said = icsImportMessage(result);
      toast(said, result.imported ? 'good' : 'warn', { ms: Math.max(2600,said.length * 60) });
      window.cadenceRerender();
    } catch { toast(t('msg.somethingWrong'), 'warn'); }
  },

  openSupport: () => {
    let kind = 'support';
    openSheet({
      title: t('sup.title'),
      body: `
        <div class="segmented" id="supKind">
          ${['support', 'feedback', 'bug'].map(k => `<button type="button" class="seg-item${k === 'support' ? ' on' : ''}" aria-pressed="${k === 'support'}" data-act="supKindPick" data-value="${k}">${esc(t('sup.' + k))}</button>`).join('')}
        </div>
        ${field(t('sup.subject'), `<input class="input" name="subject" autocomplete="off">`)}
        ${field(t('sup.body'), `<textarea class="input" name="body" rows="4"></textarea>`)}
        <p class="dim small" id="supDiagHint" style="display:none">${esc(t('sup.diag'))}</p>`,
      footer: `<button class="btn primary" data-act="supSend">${esc(t('sup.send'))}</button>`,
      onMount: root => { root.dataset.kind = 'support'; }
    });
  },
  editIdeal: () => openIdealSheet(),

  importGoogleCal: async (d, node) => {
    node.setAttribute('disabled', 'true');
    try {
      // force: bypasses both the 10-minute throttle and any latched failure,
      // since pressing the button is an explicit "try again right now".
      const n = await syncGoogleCalendar({ force: true });
      const why = googleSyncBlockedReason();
      if (why === 'needs-calendar-consent') {
        toast(t('gsync.grant'), 'warn');
        try {
          await requestGoogleCalendarAccess();
          resetGoogleSyncBlock();
        } catch { toast(t('msg.somethingWrong'), 'warn'); }
      } else if (why === 'calendar-api-disabled') {
        toast(t('gsync.apiDisabled'), 'warn');
      } else if (why === 'expired') {
        toast(t('gsync.expired'), 'warn');
      } else {
        haptic('success');
        // "Up to date" alone reads as "everything is here" when the
        // holidays are not; the same line then stays in this card.
        const allDay = googleAllDaySkipped();
        toast((n ? t('gsync.synced', { n }) : t('gsync.upToDate'))
          + (allDay ? ' · ' + t('gsync.allDaySkipped', { n: allDay }) : ''), 'good');
        window.cadenceRerender();
      }
    } catch (err) {
      toast(t(problemKey(err)), 'warn');
    }
    finally { node.removeAttribute('disabled'); }
  },
  editNickname: () => { window.cadenceGoRoute('settings'); setTimeout(() => document.querySelector('input[name=nickname]')?.focus(), 400); },

  openMyTickets: async () => {
    openSheet({ title: t('sup.history'), full: true, body: `<div class="dim">${esc(t('app.loading'))}…</div>` });
    let failed = null;
    try { inboxRows = await myTickets(); }
    catch (err) { inboxRows = []; failed = problemKey(err); }
    const body = document.querySelector('#sheet .sheet-body');
    if (!body) return;
    // A failed load is not "nothing yet": that reads as "never answered".
    body.innerHTML = failed
      ? `<div class="empty-state" role="alert">${esc(t(failed))}</div>`
      : inboxRows.length
      ? `<div class="list">${inboxRows.map((r, i) => `
          <button class="rail-goal tap" style="width:100%;text-align:left;background:var(--surface-2);border-radius:10px;padding:10px"
            data-act="openTicket" data-i="${i}" data-mine="1">
            <span style="flex:1">
              <span style="display:block;font-weight:700">#${r.ticket_no || '–'} · ${esc(r.subject || t('sup.noSubject'))}</span>
              <span class="dim small">${esc(kindLabel(r.kind))} · ${esc(new Date(r.created_at).toLocaleDateString())}</span>
            </span>
            ${r.status === 'answered' ? `<span class="live">${esc(t('sup.answered'))}</span>` : ''}
          </button>`).join('')}</div>`
      : `<div class="empty-state">${esc(t('sup.noneYet'))}</div>`;
  },

  openInbox: async () => {
    openSheet({ title: 'Support inbox', full: true, body: '<div class="dim">Loading…</div>' });
    let failed = null;
    try { inboxRows = await allTickets(); }
    catch (err) { inboxRows = []; failed = problemKey(err); }
    const body = document.querySelector('#sheet .sheet-body');
    if (body) body.innerHTML = failed
      ? `<div class="empty-state" role="alert">${esc(t(failed))}</div>`
      : inboxList(inboxRows);
  },

  openTicket: d => {
    const r = inboxRows[Number(d.i)];
    if (!r) return;
    // The customer opens this same sheet from "Your messages". The who-grid,
    // raw user id, device dump, mail forward and "Mark handled" are the
    // operator's tools: a customer saw their own internals and could close
    // their own ticket. They stay English; only the operator ever sees them.
    const admin = !d.mine;
    const diag = admin && r.diagnostics ? JSON.stringify(r.diagnostics, null, 1) : '';
    const mail = `mailto:?subject=${encodeURIComponent('Re: ' + (r.subject || 'Cadence'))}&body=${encodeURIComponent((r.body || '') + '\n\n— from ' + (r.email || 'unknown') + '\nTicket ' + r.id)}`;
    openSheet({
      title: `#${r.ticket_no || '–'} ${r.subject || t('sup.noSubject')}`,
      body: `${admin ? `<div class="ticket-who">
          <div><span class="dim small">Name</span><span>${esc(r.full_name || '(not given)')}</span></div>
          <div><span class="dim small">Username</span><span>@${esc(r.username || '?')}</span></div>
          <div><span class="dim small">Customer</span><span class="mono">C${r.customer_no || '?'}</span></div>
          <div><span class="dim small">Email</span><span>${esc(r.email || '(none)')}</span></div>
          <div><span class="dim small">On</span><span>${esc(r.platform || 'web')} · v${esc(r.app_version || '?')}</span></div>
          <div><span class="dim small">Sent</span><span>${esc(new Date(r.created_at).toLocaleString())}</span></div>
        </div>
        <p class="dim small mono">user id ${esc(r.user_id || '')}</p>
        <p class="sheet-msg" style="white-space:pre-wrap">${esc(r.body || '')}</p>` : ''}
        ${diag ? `<details><summary class="dim small">Device details</summary><pre class="dim small mono" style="white-space:pre-wrap">${esc(diag)}</pre></details>` : ''}
        <div class="section-head"><span class="eyebrow">${esc(t('sup.conversation'))}</span></div>
        <div id="thread" class="thread"><div class="dim small">${esc(t('app.loading'))}…</div></div>
        <div class="reply-row">
          <textarea class="input" id="replyBox" rows="2" aria-label="${esc(t('sup.reply'))}" placeholder="${esc(t('sup.reply'))}…"></textarea>
          <button class="btn primary sm" data-act="sendReply" data-id="${r.id}" data-admin="${admin ? '1' : '0'}">${esc(t('sup.send'))}</button>
        </div>`,
      footer: admin ? `<a class="btn ghost" href="${mail}">Forward to my email</a>
               <button class="btn primary" data-act="ticketDone" data-id="${r.id}">Mark handled</button>` : '',
      onMount: root => loadThread(root, r, admin)
    });
  },

  sendReply: async (d, node) => {
    const sheet = node.closest('.sheet');
    const box = sheet.querySelector('#replyBox');
    const body = (box?.value || '').trim();
    if (!body) return;
    node.setAttribute('disabled', 'true');
    try {
      await replyToTicket(d.id, body, d.admin === '1');
      box.value = '';
      haptic('success');
      const r = inboxRows.find(x => x.id === d.id);
      await loadThread(sheet, r, d.admin === '1');
      toast(t('sup.sent'), 'good');
    } catch { toast(t('msg.somethingWrong'), 'warn'); }
    finally { node.removeAttribute('disabled'); }
  },

  ticketDone: async d => {
    try { await setTicketStatus(d.id, 'closed'); haptic('success'); closeSheet(); toast('Marked handled', 'good'); }
    catch { toast(t('msg.somethingWrong'), 'warn'); }
  },

  supKindPick: (d, node) => {
    const sheet = node.closest('.sheet');
    sheet.dataset.kind = d.value;
    pickOne(node, '.seg-item');
    sheet.querySelector('#supDiagHint').style.display = d.value === 'bug' ? '' : 'none';
  },
  supSend: async (d, node) => {
    if (guestBlocked()) return;
    const sheet = node.closest('.sheet');
    const kind = sheet.dataset.kind || 'support';
    const f = readForm(sheet);
    if (!f.subject?.trim() || !f.body?.trim()) { toast(t('sup.subject'), 'warn'); return; }
    try { await submitTicket({ kind, subject: f.subject, body: f.body }); haptic('success'); closeSheet(); toast(t('sup.sent'), 'good'); }
    catch { toast(t('msg.somethingWrong'), 'warn'); }
  },

  doSignOut: async () => {
    const n = await outboxCount();
    const ok = await confirmSheet({ title: t('set.signOut'), message: n ? t('set.signOutPending', { n }) : '', confirm: t('set.signOut'), danger: false });
    if (ok) signOut();
  },
  exitGuest: () => location.reload(),

  openDelete: () => {
    openSheet({
      title: t('set.deleteAccount'),
      body: `<p class="sheet-msg danger-text">${esc(t('set.deleteWarn'))}</p>
        ${field(t('set.deleteConfirm'), `<input class="input" name="confirm" autocomplete="off" autocapitalize="characters">`)}`,
      footer: `<button class="btn danger" data-act="confirmDelete">${esc(t('set.deleteAccount'))}</button>`
    });
  },
  confirmDelete: async () => {
    if ((readForm().confirm || '').trim().toUpperCase() !== 'DELETE') { toast(t('set.deleteConfirm'), 'warn'); return; }
    haptic('warn');
    try { await deleteAccount(); } catch { toast(t('msg.somethingWrong'), 'warn'); }
  }
});

window.cadenceSetLang = async code => { await setLang(code); savePrefs({ lang: code }); (window.cadenceRelocalise || window.cadenceRerender)(); };
window.cadenceFocusChange = (which, val) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(val);
  if (!m) return;
  savePrefs({ [which === 'start' ? 'focus_start' : 'focus_end']: Number(m[1]) * 60 + Number(m[2]) });
  window.cadenceRerender();
};
