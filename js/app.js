import * as store from './store.js';
import { data } from './store.js';
import { parseRecap, peopleFrom, listItems, lines, normal } from './parse.js';
import { makeBackup, readBackup } from './backup.js';

/* ---------- small helpers ---------- */
const $ = s => document.querySelector(s);
const main = $('#main'), nav = $('#nav'), sheet = $('#sheet'), confirmBox = $('#confirm'), addBox = $('#add'), topBar = $('#top'), fab = $('#fab');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ls = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } },
  del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } }
};
const all = c => [...data[c].values()];
const live = c => all(c).filter(x => !x.archived);
const isoToday = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const day = (iso, opts = { weekday: 'long', day: 'numeric', month: 'long' }) => iso ? new Date(iso + 'T12:00').toLocaleDateString('en-GB', opts) : '';
const when = ms => ms ? new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const clock = t => { if (!t) return ''; const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; };
const bullets = s => `<ul class="bul">${lines(s).map(l => `<li>${esc(l.replace(/\*\*|__/g, ''))}</li>`).join('')}</ul>`;
const DM = 'dm';
const ICON = {
  home: '<path d="M5 20V11l7-7 7 7v9z"/>', recaps: '<path d="M6 4h12v16H6zM9.5 9h5M9.5 12.5h5"/>', leads: '<circle cx="12" cy="12" r="8"/><path d="m15 9-2 4-4 2 2-4z"/>',
  people: '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/>', me: '<path d="M19 5C12 5 8 10 7 17l-2 3M7 17c6 1 10-3 12-12"/>',
  theory: '<path d="M9 17a6 6 0 1 1 6 0v2H9zM10.5 21.500h3"/>', star: '<path d="M12 4c.8 5 3 7.200 8 8-5 .8-7.200 3-8 8-.8-5-3-7.200-8-8 5-.8 7.200-3 8-8z"/>',
  next: '<path d="m9 6 6 6-6 6"/>', tick: '<path d="m5 12 5 5 9-10"/>'
};
const FANG = '<path d="M2 14.5C8 9 15 8.500 20 11.200 25 8.500 32 9 38 14.500M8.800 10.800C8.600 17.500 9.800 23.500 13 28.500 15.400 23 16 16.500 15.400 9.900M31.200 10.800C31.400 17.500 30.200 23.500 27 28.500 24.600 23 24 16.500 24.600 9.900"/><path d="M13 31.500c1.500 2 2 2.900 2 3.700a2 2 0 0 1-4 0c0-.8.5-1.700 2-3.700z" fill="#d23c47" stroke="none"/>';
const icon = n => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;

/* ---------- who is using this phone ---------- */
let code = null, meId = ls.get('cos.me');
const me = () => meId === DM ? { id: DM, name: 'Dungeon Master', status: 'active' } : data.characters.get(meId);
const myName = () => me()?.name || 'Someone';
const meta = id => data.meta.get(id) || {};
const session = () => ({ number: 1, ...meta('session') });
const plan = () => ({ total: 28, buffer: 6, ...meta('settings') });

/* ---------- messages ---------- */
let toastTimer;
function toast(text, ms = 3500) {
  const t = $('#toast'); t.textContent = text; t.classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), ms);
}
let answerConfirm = null;
function ask(title, text, yes = 'Yes', no = 'Cancel') {
  confirmBox.innerHTML = `<h2 id="confirm-title">${esc(title)}</h2><p>${esc(text)}</p>
    <div class="two"><button type="button" data-no>${esc(no)}</button><button type="button" class="primary" data-yes>${esc(yes)}</button></div>`;
  confirmBox.showModal();
  return new Promise(done => {
    answerConfirm = v => { answerConfirm = null; confirmBox.close(); done(v); };
    confirmBox.querySelector('[data-no]').onclick = () => answerConfirm?.(false);
    confirmBox.querySelector('[data-yes]').onclick = () => answerConfirm?.(true);
  });
}
confirmBox.addEventListener('cancel', e => { e.preventDefault(); answerConfirm?.(false); });

/* ---------- saving ---------- */
// Adds who/when, sends it, and reports honestly whether it reached the database yet.
function save(col, id, fields, { quiet = false, onFail, done = 'Saved.' } = {}) {
  const isNew = !id || !data[col].has(id);
  id ||= store.newId();
  const now = Date.now(), by = me() ? myName() : fields.name || 'Someone';   // someone adding their first character has no name yet
  const record = { ...fields, updatedAt: now, updatedBy: by, ...(isNew ? { createdAt: now, createdBy: by, createdById: meId || '' } : {}) };
  let settled = false;
  store.put(col, id, record).then(() => { settled = true; if (!quiet) toast(done); }, err => {
    settled = true; console.error(err); onFail?.();
    toast(`That could not be saved.${onFail ? ' What you typed is kept in the form on this phone.' : ' Please try again.'}`, 9000);
  });
  if (!quiet) setTimeout(() => { if (!settled) toast('Saved on this phone. It will be sent when you are back online.', 5000); }, 2500);
  return id;
}

/* ---------- forms: full-screen, with drafts kept on the phone ---------- */
let form = null;
const draftKey = k => `cos.draft.${k}`;
const fieldValue = f => f.type === 'choice'
  ? sheet.querySelector(`[data-choice="${f.name}"] [aria-pressed=true]`)?.value ?? ''
  : sheet.querySelector(`[name="${f.name}"]`).value;
const readForm = () => Object.fromEntries(form.fields.map(f => [f.name, fieldValue(f)]));
function setField(name, value) {
  const f = form.fields.find(x => x.name === name);
  if (f.type === 'choice') sheet.querySelectorAll(`[data-choice="${name}"] button`).forEach(b => b.setAttribute('aria-pressed', b.value === value));
  else sheet.querySelector(`[name="${name}"]`).value = value ?? '';
}
function fieldHtml(f, v) {
  const hint = f.hint ? `<p class="hint" id="h-${f.name}">${esc(f.hint)}</p>` : '', desc = f.hint ? `aria-describedby="h-${f.name}"` : '';
  if (f.type === 'choice') return `<div class="field"><div class="label" id="l-${f.name}">${esc(f.label)}</div><div class="seg" role="group" aria-labelledby="l-${f.name}" data-choice="${f.name}">
    ${f.options.map(o => `<button type="button" value="${esc(o)}" aria-pressed="${o === v}">${esc(o)}</button>`).join('')}</div>${hint}</div>`;
  const base = `id="f-${f.name}" name="${f.name}" ${desc} autocomplete="off"`;
  const input = f.type === 'textarea' ? `<textarea ${base} rows="${f.rows || 4}" placeholder="${esc(f.placeholder)}">\n${esc(v)}</textarea>`
    : `<input ${base} type="${f.type || 'text'}" ${f.type === 'number' ? 'inputmode="numeric" min="0" max="999"' : ''} ${f.type === 'url' ? 'inputmode="url"' : ''} placeholder="${esc(f.placeholder)}" value="${esc(v)}">`;
  return `<div class="field"><label for="f-${f.name}">${esc(f.label)}</label>${input}${hint}${f.after || ''}</div>`;
}
function openForm(cfg) {
  const start = Object.fromEntries(cfg.fields.map(f => [f.name, String(cfg.values?.[f.name] ?? f.value ?? '')]));
  let draft = null;
  try { draft = JSON.parse(ls.get(draftKey(cfg.key))); } catch { /* damaged draft: ignore */ }
  form = { ...cfg, start, opened: cfg.record?.updatedAt };
  const v = { ...start, ...draft };
  sheet.innerHTML = `<form novalidate><div class="top"><h2 id="sheet-title">${esc(cfg.title)}</h2><button type="button" class="plain" data-close>Close</button></div>
    <div class="fields">${draft ? '<div class="note" data-draft>We kept what you were typing last time. <button type="button" class="plain" data-discard>Start fresh instead</button></div>' : ''}
    ${cfg.intro ? `<p class="muted mb">${esc(cfg.intro)}</p>` : ''}${cfg.fields.map(f => fieldHtml(f, v[f.name])).join('')}</div>
    <div class="bottom"><p class="error" role="alert" hidden></p><button class="primary wide">${esc(cfg.button || 'Save')}</button></div></form>`;
  sheet.showModal();
  history.pushState({ view, sheet: true }, '');
  cfg.setup?.();
}
let closing = null;
const closeForm = () => new Promise(r => { closing = r; history.back(); });   // resolves once the phone has stepped back
function keepDraft() {
  if (!form) return false;
  const v = readForm();
  const isChanged = form.fields.some(f => v[f.name] !== form.start[f.name]);
  if (!isChanged) ls.del(draftKey(form.key));
  else if (!ls.set(draftKey(form.key), JSON.stringify(v))) formError("This phone's storage is full, so an unfinished draft cannot be kept. Please save before closing.");
  return isChanged;
}
function formError(text) { const e = sheet.querySelector('.error'); e.textContent = text; e.hidden = !text; }
sheet.addEventListener('input', keepDraft);
sheet.addEventListener('cancel', e => { e.preventDefault(); closeForm(); });
sheet.addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  const group = b.closest('[data-choice]');
  if (group) { group.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)); keepDraft(); }
  else if ('close' in b.dataset) closeForm();
  else if ('discard' in b.dataset) {
    if (!await ask('Are you sure?', 'Throw away the unfinished draft?', 'Throw away')) return;
    form.fields.forEach(f => setField(f.name, form.start[f.name])); ls.del(draftKey(form.key)); sheet.querySelector('[data-draft]').remove();
  } else if (b.dataset.run) form.run[b.dataset.run]();
});
sheet.addEventListener('submit', async e => {
  e.preventDefault();
  if (!form || form.busy) return;
  const f = form;
  f.busy = true;
  try {
    formError('');
    const v = readForm();
    for (const x of f.fields) if (x.type !== 'textarea') v[x.name] = v[x.name].trim();
    const missing = f.fields.find(x => x.required && !v[x.name].trim());
    if (missing) { formError(`Please fill in "${missing.label}".`); sheet.querySelector(`[name="${missing.name}"]`)?.focus(); return; }
    if (f.fields.some(x => x.type === 'url' && v[x.name] && !/^https:\/\/\S+\.\S+$/i.test(v[x.name]))) { formError('Picture links need to start with https://'); return; }
    if (new Blob([JSON.stringify(v)]).size > 900000) { formError('That is too long for one entry (about 900,000 letters). Please split it in two.'); return; }
    const trouble = f.check?.(v);
    if (trouble) { formError(trouble); return; }
    if (f.record) {
      const now = data[f.col].get(f.record.id);
      const clash = now && now.updatedAt !== f.opened && now.updatedBy !== myName();
      if (!await ask('Are you sure?', clash ? `${now.updatedBy} changed this while you were typing. Saving keeps your version of the parts you changed.` : 'Save these changes?', 'Save')) return;
      if (form !== f) return;
    }
    // For edits, send only what changed, so two people can edit different parts safely.
    const changes = Object.fromEntries(Object.entries(v).filter(([k]) => !f.record || v[k] !== f.start[k]));
    const typed = JSON.stringify(readForm());
    ls.del(draftKey(f.key));
    form = null;
    await closeForm();
    await f.submit(changes, v, { onFail: () => ls.set(draftKey(f.key), typed) });
  } finally { f.busy = false; }
});
// Keep the Save button above the on-screen keyboard.
const vv = window.visualViewport;
if (vv) {
  const fit = () => { const r = document.documentElement.style; r.setProperty('--vvh', vv.height + 'px'); r.setProperty('--vvt', vv.offsetTop + 'px'); };
  vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); fit();
}

// Standard add/edit form for one record in one collection.
function recordForm(col, id, title, fields, { extra = {}, check, after } = {}) {
  const record = id ? data[col].get(id) : null;
  openForm({ key: `${code}.${meId}.${col}.${id || 'new'}`, col, record, title, fields, values: record, check,
    submit: (changes, v, o) => { const saved = save(col, id, { ...(record ? {} : extra), ...changes }, o); after?.(saved); } });
}

/* ---------- moving around ---------- */
let view = { tab: 'home' };
const ui = { leadFilter: 'All', search: '', archived: {}, meTab: 'journal', unfolded: new Set(), open: new Set() };
function go(v) { view = v; history.pushState({ view }, ''); render(true); scrollTo(0, 0); main.focus({ preventScroll: true }); }
addEventListener('popstate', e => {
  answerConfirm?.(false);
  if (addBox.open) { addBox.close(); closing?.(); closing = null; return; }
  if (sheet.open) {
    if (keepDraft()) toast('Not saved yet. Your draft is kept on this phone.');
    form = null; sheet.close(); sheet.innerHTML = '';
    render(); closing?.(); closing = null; return;
  }
  if (e.state?.sheet) { history.back(); return; }   // "forward" into a form that is gone
  view = e.state?.view || { tab: 'home' }; render(true); scrollTo(0, 0);
});

/* ---------- pieces shared by pages ---------- */
const to = v => `data-go="${esc(JSON.stringify(v))}"`;
const head = (title, btn = '') => `<header class="page"><h1>${esc(title)}</h1>${btn}</header>`;
const back = (label, v) => `<button class="plain" ${to(v)}>Back to ${esc(label)}</button>`;
const link = (title, text, v) => `<button class="linkrow" ${to(v)}><span><strong>${esc(title)}</strong><span class="muted small">${esc(text)}</span></span>${icon('next')}</button>`;
const act = (label, name, id = '', cls = '') => `<button class="${cls}" data-act="${name}" data-id="${esc(id)}">${esc(label)}</button>`;
const edited = x => x.updatedBy ? `<p class="meta">Last edited by ${esc(x.updatedBy)}, ${when(x.updatedAt)}</p>` : '';
const credit = (x, verb = 'Added') => `<p class="meta">${verb} by ${esc(x.createdBy)}, ${when(x.createdAt)}${x.updatedAt > x.createdAt ? `<br>Last edited by ${esc(x.updatedBy)}, ${when(x.updatedAt)}` : ''}</p>`;
const empty = t => `<p class="empty">${esc(t)}</p>`;
const portrait = x => /^https:\/\//i.test(x.image || '')
  ? `<img class="portrait" src="${esc(x.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-letter="${esc(x.name[0])}">`
  : `<div class="portrait" aria-hidden="true">${esc((x.name || '?')[0])}</div>`;
main.addEventListener('error', e => {        // broken picture link: show the initial instead
  if (!e.target.matches?.('img.portrait')) return;
  const d = document.createElement('div'); d.className = 'portrait'; d.textContent = e.target.dataset.letter; e.target.replaceWith(d);
}, true);
function listWithArchive(col, items, draw, emptyText) {
  const old = items.filter(x => x.archived), current = items.filter(x => !x.archived), open = ui.archived[col];
  return (current.length ? current.map(draw).join('') : empty(emptyText)) +
    (old.length ? `<p class="mt">${act(open ? 'Hide archived' : `Show archived (${old.length})`, 'toggleArchived', col, 'plain')}</p>${open ? old.map(draw).join('') : ''}` : '');
}
const tools = (col, x, editAct) => `<div class="actions">${x.archived ? act('Bring back', 'restore', `${col}/${x.id}`) : act('Edit', editAct, x.id) + act('Archive', 'archive', `${col}/${x.id}`, 'plain')}</div>`;
// Long entries show their start, with a button for the rest.
function foldable(x) {
  const long = x.text.length > 700 || x.text.split('\n').length > 12, open = ui.unfolded.has(x.id);
  return `<p class="pre mt ${long && !open ? 'fold' : ''}">${esc(long && !open ? x.text.slice(0, 1500) : x.text)}</p>${long ? act(open ? 'Show less' : 'Read all', 'fold', x.id, 'plain') : ''}`;
}
// A short row; tapping it opens the rest underneath.
function item(x, { lead = '', title, line, more, cls = '' }) {
  const open = ui.open.has(x.id);
  return `<article class="item ${cls} ${x.archived ? 'archived' : ''}"><button data-act="open" data-id="${x.id}" aria-expanded="${open}">${lead}<span class="grow"><b>${esc(title)}</b><span class="small muted">${line}</span></span></button>${open ? `<div class="more">${more()}</div>` : ''}</article>`;
}
const card = (x, html, cls = '') => `<article class="card ${cls} ${x.archived ? 'archived' : ''}">${html}</article>`;

/* ---------- pages ---------- */
const party = () => live('characters').filter(c => c.status === 'active').sort((a, b) => a.createdAt - b.createdAt);
const attendanceId = who => { const s = session(); return `${s.number}_${s.date || 'tbd'}_${who}`; };
const recapOrder = (a, b) => b.number - a.number || b.createdAt - a.createdAt;
const newestFirst = (a, b) => b.createdAt - a.createdAt;
const ANSWERS = { Coming: 'yes', 'Not sure': 'maybe', "Can't make it": 'no' };

const pages = {
  home() {
    const s = session(), { total, buffer } = plan(), mine = me(), done = Math.min(100, s.number / total * 100).toFixed(1);
    const teaser = live('recaps').sort(recapOrder).find(r => r.cliffhanger);
    const answer = who => data.attendance.get(attendanceId(who))?.answer;
    const times = [s.time && clock(s.time), s.backup && `backup ${s.backup}`].filter(Boolean).join(', ');
    return `<div class="sky" aria-hidden="true"><svg class="eclipse" viewBox="0 0 400 400" aria-hidden="true"><defs><radialGradient id="halo"><stop offset=".62" stop-color="#a32530" stop-opacity="0"/><stop offset=".665" stop-color="#a32530" stop-opacity=".42"/><stop offset=".8" stop-color="#6b1a23" stop-opacity=".14"/><stop offset="1" stop-color="#6b1a23" stop-opacity="0"/></radialGradient><linearGradient id="rim" x2="0" y2="1"><stop offset=".45" stop-color="#d9696a" stop-opacity="0"/><stop offset="1" stop-color="#e79b96"/></linearGradient></defs><circle cx="200" cy="200" r="200" fill="url(#halo)" stroke="none"/><circle cx="200" cy="200" r="130" fill="#141112" stroke="url(#rim)" stroke-width=".8"/></svg></div>
      <div class="night">${mine.status !== 'active' ? `<div class="note">${esc(mine.name)} is no longer in the party. When your new character is ready, switch to them here. ${act('Switch character', 'switch')}</div>` : ''}
        <p class="small muted">Next session</p><h1>${s.date ? `${esc(day(s.date, { weekday: 'long' }))}<br>${esc(day(s.date, { day: 'numeric', month: 'long' }))}` : 'No date yet'}</h1>
        ${times ? `<p class="muted">${esc(times)}</p>` : ''}${s.date && s.date < isoToday() ? '<p class="red">This date has passed. Set the next one.</p>' : ''}
        <svg class="track" aria-hidden="true"><line x1="0" x2="100%" y1="6" y2="6" stroke="#463a3c" stroke-width="1"/><line x1="0" x2="${done}%" y1="6" y2="6" stroke="#b02c36" stroke-width="1"/><circle cx="${done}%" cy="6" r="7" fill="#d23c47" fill-opacity=".2" stroke="none"/><circle cx="${done}%" cy="6" r="2.6" fill="#d23c47" stroke="none"/></svg>
        <div class="ends small muted"><span>Session ${s.number} of ${total}${s.number > total ? ' (a buffer session)' : ''}</span>${buffer ? `<span>${total + 1}–${total + buffer} are buffer</span>` : ''}</div>
        ${act('Change date', 'editSession')}${edited(s)}</div>
      <section><h2>Who is coming?</h2>
        ${meId !== DM && mine.status === 'active' ? `<div class="seg even" role="group" aria-label="Your answer">${Object.keys(ANSWERS).map(a => `<button data-act="attend" data-id="${esc(a)}" aria-pressed="${answer(meId) === a}">${esc(a)}</button>`).join('')}</div>` : ''}
        ${party().length ? `<ul class="roll">${party().map(c => `<li><span>${esc(c.name)} <span class="muted small">${esc(c.player)}</span></span><span class="status ${ANSWERS[answer(c.id)] || ''}">${esc(answer(c.id) || 'No answer')}</span></li>`).join('')}</ul>` : '<p class="muted">Players appear here once they have added their characters.</p>'}
      </section>
      ${teaser ? `<section><p class="small muted mb">When we last left off</p><p class="teaser">${esc(teaser.cliffhanger)}</p><button class="plain" ${to({ tab: 'recaps', id: teaser.id })}>Read the session ${teaser.number} recap</button></section>` : ''}`;
  },
  recaps() {
    const r = view.id && data.recaps.get(view.id);
    if (r) {
      const part = (k, t) => listItems(r[k]).length ? `<section><h2>${t}</h2>${bullets(r[k])}</section>` : '';
      return `${back('recaps', { tab: 'recaps' })}<p class="muted mt">Session ${r.number}${r.date ? `, ${esc(day(r.date, { day: 'numeric', month: 'long', year: 'numeric' }))}` : ''}</p><h1>${esc(r.title || `Session ${r.number}`)}</h1><div class="drop"></div>
        ${part('happened', 'What happened')}${part('leads', 'New leads')}${part('people', 'New people met')}
        ${r.cliffhanger ? `<section><h2>Cliffhanger</h2><p class="teaser">${esc(r.cliffhanger)}</p></section>` : ''}
        ${r.dmNote ? `<section><h2>DM's note</h2><p class="pre">${esc(r.dmNote)}</p></section>` : ''}
        <section>${credit(r)}${tools('recaps', r, 'editRecap')}</section>`;
    }
    return head('Recaps') + listWithArchive('recaps', all('recaps').sort(recapOrder), x =>
      `<button class="linkrow ${x.archived ? 'archived' : ''}" ${to({ tab: 'recaps', id: x.id })}><span><span class="muted small">Session ${x.number}${x.date ? `, ${esc(day(x.date, { day: 'numeric', month: 'short', year: 'numeric' }))}` : ''}</span><strong>${esc(x.title || 'Untitled')}</strong></span>${icon('next')}</button>`,
      'No recaps yet. After your first session, tap + to add one.');
  },
  leads() {
    const order = { Following: 0, Open: 1, Resolved: 2 };
    const list = all('leads').filter(l => ui.leadFilter === 'All' || l.status === ui.leadFilter).sort((a, b) => order[a.status] - order[b.status] || newestFirst(a, b));
    return `${head('Leads')}
      <div class="seg mb" role="group" aria-label="Filter by status">${['All', 'Open', 'Following', 'Resolved'].map(f => `<button data-act="filter" data-id="${f}" aria-pressed="${ui.leadFilter === f}">${f}</button>`).join('')}</div>` +
      listWithArchive('leads', list, l => item(l, { title: l.text, cls: l.status === 'Resolved' ? 'quiet' : '', line: `${esc(l.kind)}, <span class="${l.status === 'Following' ? 'red' : ''}">${esc(l.status.toLowerCase())}</span>`,
        more: () => `${l.details ? `<p class="pre">${esc(l.details)}</p>` : ''}${l.archived ? '' : `<div class="seg" role="group" aria-label="Status">${['Open', 'Following', 'Resolved'].map(s => `<button data-act="leadStatus" data-id="${l.id}/${s}" aria-pressed="${l.status === s}">${s}</button>`).join('')}</div>`}${credit(l)}${tools('leads', l, 'editLead')}` }),
      ui.leadFilter === 'All' ? 'No leads yet. Tap + to add a rumour, a question, or a place to visit.' : `Nothing is marked ${ui.leadFilter}.`);
  },
  people: () => `${head('People')}
      <label class="small muted" for="search">Search by name</label><input id="search" type="search" class="mb" value="${esc(ui.search)}" autocomplete="off"><div id="people-list">${peopleList()}</div>`,
  me() {
    const x = me(), tabs = { journal: 'Journal', todos: 'To-do', theories: 'Theories', standouts: 'Stood out' }, t = ui.meTab;
    const mine = all(t);
    const body = !store.privateReady(t) ? empty('Loading your notes. If this takes long, check your connection.') : {
      journal: () => listWithArchive('journal', mine.sort(newestFirst), j => card(j, `<h3>${esc(j.title || when(j.createdAt))}</h3>${foldable(j)}<p class="meta">Written ${when(j.createdAt)}</p>${tools('journal', j, 'editJournal')}`), 'Your journal is empty. Tap + to write or paste anything, as long as you like.'),
      todos: () => listWithArchive('todos', mine.sort((a, b) => !!a.done - !!b.done || newestFirst(a, b)), i =>
        `<div class="todo ${i.done ? 'done' : ''}">${i.archived ? '' : `<button class="tick" role="checkbox" aria-checked="${!!i.done}" aria-label="${esc(i.text)}" data-act="tick" data-id="${i.id}"><span class="box">${icon('tick')}</span></button>`}<div class="grow">${esc(i.text)}</div>${i.archived ? act('Bring back', 'restore', `todos/${i.id}`, 'plain') : act('Edit', 'editTodo', i.id, 'plain')}</div>`, `Nothing on the list. What does ${x.name} want to do? Tap + to add it.`),
      theories: () => listWithArchive('theories', mine.sort(newestFirst), h => card(h, `<p class="pre">${esc(h.text)}</p>
        ${h.archived ? '' : `<button role="switch" aria-checked="${!!h.shared}" data-act="share" data-id="${h.id}">Share with party: ${h.shared ? 'On' : 'Off'}</button>`}${tools('theories', h, 'editTheory')}`), 'No theories yet. Tap + and say what you think is really going on.'),
      standouts: () => listWithArchive('standouts', mine.sort((a, b) => b.number - a.number), o => card(o, `<h3>Session ${o.number}</h3><p class="pre mt">${esc(o.text)}</p>${tools('standouts', o, 'editStandout')}`), 'Tap + to add one short entry per session: the moment that stayed with you.')
    }[t]();
    return `<header class="page"><div class="row big">${portrait(x)}<div class="grow"><h1>${esc(x.name)}</h1><p class="muted small">Other players do not see this page. Only theories you share appear elsewhere.</p></div></div></header>
      <div class="seg mb" role="group" aria-label="My pages">${Object.entries(tabs).map(([k, l]) => `<button data-act="meTab" data-id="${k}" aria-pressed="${t === k}">${l}</button>`).join('')}</div>${body}`;
  },
  more: () => `${head('Menu')}<div class="stack">${link('Party', 'Our characters', { tab: 'more', sub: 'party' })}${link('Fallen', 'Those we lost', { tab: 'more', sub: 'fallen' })}${link('Theories', 'What the party has shared', { tab: 'more', sub: 'theories' })}${link('Safety', 'Our lines and veils', { tab: 'more', sub: 'safety' })}${link('Settings', 'Switch character, export, install', { tab: 'more', sub: 'settings' })}</div>`
};
function peopleList() {
  const q = normal(ui.search);
  const list = all('people').filter(p => !q || normal(p.name).includes(q)).sort((a, b) => a.name.localeCompare(b.name));
  return listWithArchive('people', list, p => item(p, { lead: portrait(p), title: p.name, cls: `pic ${p.status === 'Dead' ? 'dead quiet' : ''}`, line: `<span class="${p.status === 'Dead' ? 'red' : ''}">${esc(p.status)}</span>${p.where ? `, ${esc(p.where)}` : ''}`,
    more: () => `${p.notes ? `<p class="small muted">What we think</p><p class="pre">${esc(p.notes)}</p>` : '<p class="muted">Nobody has written what we think of them yet.</p>'}${credit(p)}${tools('people', p, 'editPerson')}` }),
    q ? 'Nobody by that name.' : 'Nobody here yet. Tap + to add someone the party has met.');
}
function charCard(c) {
  const line = [c.cls, c.player && `played by ${c.player}`].filter(Boolean).join(', ');
  return card(c, `<div class="row">${portrait(c)}<div class="grow"><h3>${esc(c.name)}</h3><p class="muted">${esc(line)}</p></div></div>
    ${c.status === 'fallen' && c.epitaph ? `<p class="epitaph">${esc(c.epitaph)}</p>` : ''}${c.about ? `<p class="pre mt">${esc(c.about)}</p>` : ''}${edited(c)}
    <div class="actions">${act('Edit', 'editChar', c.id)}${c.status === 'active' ? act('Retire', 'retire', c.id, 'plain') + act('Mark as fallen', 'fall', c.id, 'plain')
      : (c.status === 'fallen' ? act('Change epitaph', 'fall', c.id, 'plain') : '') + act('Return to the party', 'revive', c.id, 'plain')}</div>`, c.status);
}
const subpages = {
  party() {
    const retired = all('characters').filter(c => c.status === 'retired');
    return head('Party', act('Add character', 'newChar')) + (party().map(charCard).join('') || empty('No characters yet.')) + (retired.length ? `<section><h2>Retired</h2>${retired.map(charCard).join('')}</section>` : '');
  },
  fallen: () => head('Fallen') + (all('characters').filter(c => c.status === 'fallen').map(charCard).join('') || empty('No one has fallen. Yet.')),
  theories: () => head('Theories') + (all('sharedTheories').filter(t => !t.archived).sort(newestFirst).map(t => card(t, `<p class="pre">${esc(t.text)}</p>${credit(t, 'Theory')}`)).join('') || empty('Nobody has shared a theory. You can share yours from the Me page.')),
  safety() {
    const s = meta('safety'), list = k => lines(s[k]).length ? bullets(s[k]) : '<p class="muted">Nothing listed yet.</p>';
    return `${head('Safety', act('Edit', 'editSafety'))}<div class="card"><h2>Lines</h2><p class="muted small mb">Never in the game.</p>${list('lines')}</div><div class="card"><h2>Veils</h2><p class="muted small mb">Happens off-screen.</p>${list('veils')}</div>${edited(s)}`;
  },
  settings() {
    const p = plan(), last = ls.get('cos.lastExport');
    return `${head('Settings')}<div class="stack">
      <div class="card"><h3>You are ${esc(myName())}</h3><div class="actions">${act('Switch character', 'switch')}</div></div>
      <div class="card"><h3>Backup</h3><p class="muted mt">Saves everything in the app to one file. ${last ? `Last exported on this phone ${when(+last)}.` : 'Not exported on this phone yet.'}</p><div class="actions">${act('Export everything', 'export', '', 'primary')}${act('Restore from a file', 'import', '', 'plain')}</div><input type="file" id="restore-file" aria-label="Backup file" hidden></div>
      <div class="card"><h3>Invite link</h3><p class="muted mt">Anyone with this link can read and change our notes. Only send it to the group.</p><div class="actions">${act('Share the link', 'invite')}</div></div>
      <div class="card"><h3>Put it on your home screen</h3>${installEvent ? `<div class="actions">${act('Install the app', 'install')}</div>` : '<p class="mt"><strong>iPhone:</strong> in Safari, tap Share, then Add to Home Screen.</p><p><strong>Android:</strong> in Chrome, tap the three dots, then Add to Home screen or Install app.</p>'}</div>
      <div class="card"><h3>Campaign length</h3><p class="mt">${p.total} sessions, plus ${p.buffer} buffer.</p>${edited(p)}<div class="actions">${act('Change', 'editPlan')}</div></div></div>`;
  }
};
function whoPage() {
  const gone = all('characters').filter(c => c.status !== 'active');
  const pick = c => `<button class="linkrow" data-act="pick" data-id="${c.id}"><span><strong>${esc(c.name)}</strong><span class="muted small">${esc(c.id === DM ? 'Running the game' : [c.player, c.cls].filter(Boolean).join(', '))}</span></span>${icon('next')}</button>`;
  return `<svg class="sigil" viewBox="0 0 40 40" aria-hidden="true">${FANG}</svg>${head('Who are you?')}<p class="muted mb">This phone will remember. You can switch in Settings.</p><div class="stack">${party().map(pick).join('')}${pick({ id: DM, name: 'Dungeon Master' })}${act('Add my character', 'newChar', '', 'primary wide mt')}</div>
    ${gone.length ? `<section><h2>Retired and fallen</h2><p class="muted small mb">Pick one of these to read that character's old notes.</p><div class="stack">${gone.map(pick).join('')}</div></section>` : ''}`;
}

/* ---------- drawing the screen ---------- */
let lastHtml = '', problem = '', slow = false;
function render(force) {
  if (!code || problem) return;
  const ok = store.ready(), known = ok && meId && me();
  nav.hidden = topBar.hidden = !known;
  fab.hidden = !known || view.tab === 'more' || !!view.id;
  topBar.querySelector('button').toggleAttribute('aria-current', view.tab === 'more');
  const b = $('#banner'), offline = ok && (!navigator.onLine || (slow && !store.connected()));
  b.hidden = !offline;
  b.textContent = offline ? `No connection. You can keep reading and writing.${store.pending() ? ' Your changes are kept on this phone and will be sent when you are back online.' : ''}` : '';
  let html;
  if (!ok) html = `<p class="loading">${slow ? "We can't reach the campaign notes. Check your internet connection. This page will fill in by itself once you are back online." : 'Lighting the candles…'}</p>`;
  else if (!known) html = whoPage();
  else html = view.sub ? back('menu', { tab: 'more' }) + subpages[view.sub]() : pages[view.tab]();
  if (known) nav.innerHTML = `<div>${[['home', 'Home'], ['recaps', 'Recaps'], ['leads', 'Leads'], ['people', 'People'], ['me', 'Me']].map(([k, l]) => `<button ${to({ tab: k })} ${view.tab === k ? 'aria-current="page"' : ''}>${icon(k)}${l}</button>`).join('')}</div>`;
  if (html === lastHtml && !force) return;
  const a = document.activeElement, inMain = a && main.contains(a) && a !== main;
  const mark = !inMain ? null : a.id ? `#${a.id}` : a.dataset.act ? `[data-act="${a.dataset.act}"][data-id="${CSS.escape(a.dataset.id)}"]` : null;
  const caret = a?.id === 'search' ? a.selectionStart : null;
  main.innerHTML = lastHtml = html;
  if (mark) { const el = main.querySelector(mark); el?.focus({ preventScroll: true }); if (caret !== null) el?.setSelectionRange(caret, caret); }
}
let queued = false;
const changed = () => { if (!queued) { queued = true; setTimeout(() => { queued = false; render(); }, 30); } };
function stop(title, text, extra = '') { problem = title; nav.hidden = topBar.hidden = fab.hidden = true; $('#banner').hidden = true; main.innerHTML = `${head(title)}<p>${esc(text)}</p>${extra}`; }
function failed(err) {
  console.error(err);
  if (err.code === 'permission-denied') stop('This link does not work', 'The app could not open the campaign with this link. Ask your Dungeon Master to send the full link again.', codeEntry());
  else if (err.code === 'resource-exhausted') stop('The free database is resting', "Today's free limit has been used up. It resets within a day, and nothing is lost. Please try again later.");
  else stop('Something went wrong', 'The app could not read the campaign notes. Close the app and open it again. If it keeps happening, see the README. Nothing has been deleted.');
}

/* ---------- forms for each kind of thing ---------- */
const IMAGE = { name: 'image', label: 'Picture link (optional)', type: 'url', placeholder: 'https://', hint: 'The link must open the picture itself, not a page around it. It often ends in .jpg or .png.' };
const charFields = [
  { name: 'name', label: 'Character name', required: true }, { name: 'player', label: 'Player name', required: true },
  { name: 'cls', label: 'Class' }, { name: 'about', label: 'Short description', type: 'textarea' }, IMAGE];
const leadFields = [
  { name: 'text', label: 'What is the lead?', required: true },
  { name: 'kind', label: 'Kind', type: 'choice', options: ['Rumour', 'Question', 'Place', 'Follow up'], value: 'Rumour' },
  { name: 'details', label: 'Details (optional)', type: 'textarea' },
  { name: 'status', label: 'Status', type: 'choice', options: ['Open', 'Following', 'Resolved'], value: 'Open' }];
const personFields = [
  { name: 'name', label: 'Name', required: true }, { name: 'where', label: 'Where did you meet them?' },
  { name: 'notes', label: 'What does the party think of them?', type: 'textarea', hint: 'Can be completely wrong. That is fine.' },
  { name: 'status', label: 'Status', type: 'choice', options: ['Alive', 'Dead', 'Unknown', 'Not sure'], value: 'Alive' }, IMAGE];
const wholeNumber = (v, label) => /^\d{1,3}$/.test(v) && +v > 0 ? '' : `${label} needs to be a whole number, like 5.`;
const num = (f, ...keys) => { const o = { ...f }; keys.forEach(k => { if (k in o) o[k] = +o[k]; }); return o; };

const leadForm = id => recordForm('leads', id, id ? 'Edit lead' : 'Add lead', leadFields, {
  check: v => !id && live('leads').some(l => normal(l.text) === normal(v.text)) ? 'That lead is already on the board.' : '' });
const personForm = id => recordForm('people', id, id ? 'Edit person' : 'Add person', personFields, {
  check(v) { const d = !id && all('people').find(p => normal(p.name) === normal(v.name)); return d ? `${d.name} is already in the list${d.archived ? ', under "Show archived"' : ''}.` : ''; } });
function charForm(id) {
  const choosing = !me();
  recordForm('characters', id, id ? 'Edit character' : 'Add character', charFields, { extra: { status: 'active' }, after(newId) { if (!id && choosing) become(newId); } });
}
function recapForm(id) {
  const s = session(), old = id ? data.recaps.get(id) : null;
  let sorted = null;
  const names = { number: 'session number', date: 'date', title: 'title', happened: 'what happened', leads: 'leads', people: 'people', cliffhanger: 'cliffhanger', dmNote: "DM's note" };
  const sort = () => {
    const text = sheet.querySelector('[name=paste]')?.value || '';
    if (!text.trim()) return formError('Paste your recap into the big box first.');
    formError('');
    const r = parseRecap(text), found = Object.keys(names).filter(k => r[k] !== undefined);
    found.forEach(k => setField(k, r[k]));
    sorted = text; keepDraft();
    sheet.querySelector('#sorted').textContent = `Filled in: ${found.map(k => names[k]).join(', ')}. ${r.unreadDate ? `I could not read the date "${r.unreadDate}", so please set it below. ` : ''}Check the boxes below, then save.`;
  };
  const fields = [
    ...(id ? [] : [{ name: 'paste', label: 'Paste a whole recap', type: 'textarea', rows: 8, placeholder: 'What happened:\n…\nNew leads:\n…\nNew people:\n…\nCliffhanger:\n…',
      hint: 'Uses your headings to fill in the boxes below. Or skip this and type into the boxes yourself.', after: '<p class="mt"><button type="button" data-run="sort">Sort into the boxes</button></p><p class="hint maybe" id="sorted" role="status"></p>' }]),
    { name: 'number', label: 'Session number', type: 'number', required: true }, { name: 'date', label: 'Date', type: 'date' }, { name: 'title', label: 'Short title' },
    { name: 'happened', label: 'What happened', type: 'textarea', rows: 7, hint: 'One point per line.' },
    { name: 'leads', label: 'New leads', type: 'textarea', hint: 'One per line. These go onto the Leads board too.' },
    { name: 'people', label: 'New people met', type: 'textarea', hint: 'One per line, like: Name - who they are. These go into People too.' },
    { name: 'cliffhanger', label: 'Cliffhanger', hint: 'One line. Shown on the Home page.' }, { name: 'dmNote', label: "DM's note (optional)", type: 'textarea', hint: 'Everyone can read this.' }];
  openForm({ key: `${code}.${meId}.recaps.${id || 'new'}`, col: 'recaps', record: old, title: id ? 'Edit recap' : 'New recap', fields,
    values: old || { number: s.number, date: s.date && s.date <= isoToday() ? s.date : isoToday() }, run: { sort },
    setup() { sheet.querySelector('[name=paste]')?.addEventListener('paste', () => setTimeout(sort, 0)); },
    check(v) {
      if (v.paste?.trim() && v.paste !== sorted && !v.happened.trim()) { sort(); return 'I sorted your pasted recap into the boxes. Please check them, then save again.'; }
      return wholeNumber(v.number, 'Session number')
        || (!id && live('recaps').some(r => r.number === +v.number) ? `There is already a recap for session ${+v.number}. Edit that one, or change the number.` : '')
        || (v.happened.trim() || v.title || v.cliffhanger ? '' : 'Please write something under "What happened".');
    },
    async submit({ paste, ...changes }, v, o) {
      const rid = save('recaps', id, num(changes, 'number'), { ...o, quiet: true });
      const already = old ? [...listItems(old.leads), ...peopleFrom(old.people).map(p => p.name)].map(normal) : [];
      const addNew = (col, key, items) => {
        const have = new Set([...all(col).map(x => normal(x[key])), ...already]);
        let count = 0;
        for (const item of items) { const n = normal(item[key]); if (!n || have.has(n)) continue; have.add(n); save(col, null, item, { quiet: true }); count++; }
        return count;
      };
      const leads = addNew('leads', 'text', listItems(v.leads).map(text => ({ text, kind: text.endsWith('?') ? 'Question' : 'Rumour', details: '', status: 'Open' })));
      const people = addNew('people', 'name', peopleFrom(v.people).map(p => ({ ...p, where: `Session ${+v.number}`, status: 'Alive', image: '' })));
      const bits = [leads && `${leads} new lead${leads > 1 ? 's' : ''}`, people && `${people} new ${people > 1 ? 'people' : 'person'}`].filter(Boolean);
      toast(`Recap saved${store.connected() ? '' : ' on this phone, and will be sent when you are back online'}.${bits.length ? ` Added ${bits.join(' and ')}.` : ''}`, 5000);
      go({ tab: 'recaps', id: rid });
      if (!id && +v.number >= session().number && await ask(`Move on to session ${+v.number + 1}?`, 'This updates the counter on the Home page and clears the old date, so you can set the next one.', 'Yes, move on', 'Not yet'))
        save('meta', 'session', { number: +v.number + 1, date: '', time: session().time || '', backup: '' }, { done: 'Home page updated.' });
    } });
}
function standoutForm(id) {
  const rec = id && data.standouts.get(id), latest = live('recaps').sort(recapOrder)[0]?.number;
  openForm({ key: `${code}.${meId}.standouts.${id || 'new'}`, col: 'standouts', record: rec, title: id ? `Session ${rec.number}` : 'What stood out?',
    fields: [...(id ? [] : [{ name: 'number', label: 'Session number', type: 'number', required: true }]), { name: 'text', label: 'What stood out?', type: 'textarea', required: true, hint: 'A sentence or two is plenty.' }],
    values: rec || { number: latest || session().number },
    check(v) { if (id) return ''; const x = data.standouts.get(`${meId}_${+v.number}`); return wholeNumber(v.number, 'Session number') || (x ? `You already have an entry for session ${+v.number}${x.archived ? ', under "Show archived"' : ''}. Edit that one instead.` : ''); },
    submit: (f, v, o) => save('standouts', id || `${meId}_${+v.number}`, { ...(id ? {} : { owner: meId }), ...num(f, 'number') }, o) });
}

/* ---------- everything a button can do ---------- */
function become(id) { meId = id; ls.set('cos.me', id); ui.meTab = 'journal'; store.watchPrivate(id); view = { tab: 'home' }; history.replaceState({ view }, ''); render(true); scrollTo(0, 0); }
async function setStatus(id, status, question, yes) { if (await ask('Are you sure?', question, yes)) save('characters', id, { status }); }
// The + button: everything you can add, with the most likely choice for this page first.
const ADD = [['newJournal', 'Journal entry', 'me'], ['newTodo', 'To-do', 'tick'], ['newTheory', 'Theory', 'theory'], ['newStandout', 'What stood out', 'star'], ['newLead', 'Lead', 'leads'], ['newPerson', 'Person', 'people'], ['newRecap', 'Session recap', 'recaps']];
const closeAdd = () => new Promise(r => { closing = r; history.back(); });
addBox.addEventListener('cancel', e => { e.preventDefault(); closeAdd(); });
addBox.addEventListener('click', async e => {
  const b = e.target.closest('button');
  if (!b && e.target !== addBox) return;
  if (!b) { const r = addBox.getBoundingClientRect(); if (e.clientY >= r.top) return; }
  await closeAdd();
  if (b?.dataset.add) actions[b.dataset.add]();
});
const actions = {
  add() {
    const first = { leads: 'newLead', people: 'newPerson', recaps: 'newRecap', me: { journal: 'newJournal', todos: 'newTodo', theories: 'newTheory', standouts: 'newStandout' }[ui.meTab] }[view.tab];
    const list = [...ADD].sort((a, b) => (b[0] === first) - (a[0] === first));
    addBox.innerHTML = `<div class="head"><h2 id="add-title">Add</h2><button type="button" class="plain">Close</button></div>${list.map(([a, l, i]) => `<button type="button" class="opt" data-add="${a}">${icon(i)}${l}</button>`).join('')}`;
    addBox.showModal(); history.pushState({ view, sheet: true }, '');
  },
  open(id) { if (!ui.open.delete(id)) ui.open.add(id); render(); },
  pick: become,
  async switch() { if (await ask('Switch character?', `This phone is set to ${myName()}.`, 'Switch')) { meId = null; ls.del('cos.me'); store.watchPrivate(null); render(true); scrollTo(0, 0); } },
  toggleArchived(col) { ui.archived[col] = !ui.archived[col]; render(); },
  async archive(path) {
    const [col, id] = path.split('/'), x = data[col].get(id), label = (x.name || x.title || x.text || `session ${x.number}`).slice(0, 60);
    if (await ask('Are you sure?', `Archive "${label}"? It will be hidden. You can bring it back later from "Show archived".`, 'Archive')) save(col, id, { archived: true }, { done: 'Archived.' });
  },
  restore(path) { const [col, id] = path.split('/'); save(col, id, { archived: false }, { done: 'Brought back.' }); },
  editSession() {
    openForm({ key: `${code}.session`, col: 'meta', record: data.meta.get('session') || { id: 'session' }, title: 'Next session', values: session(),
      fields: [{ name: 'number', label: 'Session number', type: 'number', required: true }, { name: 'date', label: 'Date', type: 'date', hint: 'Changing the date asks everyone again if they can come.' }, { name: 'time', label: 'Start time', type: 'time' }, { name: 'backup', label: 'Backup day', placeholder: 'For example: Sunday, same time' }],
      check: v => wholeNumber(v.number, 'Session number'), submit: (f, v, o) => save('meta', 'session', num({ number: v.number, ...f }, 'number'), o) });
  },
  attend(answer) { const s = session(); save('attendance', attendanceId(meId), { who: meId, number: s.number, date: s.date || '', answer }, { done: `Marked: ${answer}.` }); },
  newRecap: () => recapForm(), editRecap: recapForm,
  filter(f) { ui.leadFilter = f; render(); },
  newLead: () => leadForm(), editLead: leadForm,
  leadStatus(path) { const [id, status] = path.split('/'); if (data.leads.get(id).status !== status) save('leads', id, { status }, { done: `Marked ${status}.` }); },
  newPerson: () => personForm(), editPerson: personForm,
  newChar: () => charForm(), editChar: charForm,
  retire: id => setStatus(id, 'retired', `Retire ${data.characters.get(id).name}? They stay on the Party page, under Retired.`, 'Retire'),
  revive: id => setStatus(id, 'active', `Return ${data.characters.get(id).name} to the party?`, 'Return'),
  fall(id) {
    const c = data.characters.get(id);
    openForm({ key: `${code}.fall.${id}`, col: 'characters', record: c, title: c.name, intro: 'This character belongs on the Fallen page. Their player can then add a new character.', values: { epitaph: c.epitaph }, button: 'Save to the Fallen page',
      fields: [{ name: 'epitaph', label: 'Epitaph', hint: 'One line to remember them by.' }], submit: (f, v, o) => save('characters', id, { ...f, status: 'fallen' }, o) });
  },
  fold(id) { if (!ui.unfolded.delete(id)) ui.unfolded.add(id); render(); },
  meTab(t) { ui.meTab = t; render(); },
  newJournal: () => actions.editJournal(),
  editJournal: id => recordForm('journal', id, id ? 'Edit entry' : 'New entry', [{ name: 'title', label: 'Title (optional)' }, { name: 'text', label: 'Notes', type: 'textarea', rows: 14, required: true }], { extra: { owner: meId } }),
  newTodo: () => actions.editTodo(),
  editTodo(id) {
    recordForm('todos', id, id ? 'Edit to-do' : 'Add a to-do', [{ name: 'text', label: `What does ${myName()} want to do?`, required: true, after: id ? '<p class="mt"><button type="button" class="plain" data-run="archive">Archive this to-do</button></p>' : '' }], { extra: { owner: meId, done: false } });
    form.run = { async archive() {
      const f = form;
      if (!await ask('Are you sure?', 'Archive this to-do? You can bring it back later.', 'Archive')) return;
      ls.del(draftKey(f.key)); form = null; await closeForm(); save('todos', id, { archived: true }, { done: 'Archived.' });
    } };
  },
  tick(id) { const t = data.todos.get(id); save('todos', id, { done: !t.done }, { done: t.done ? 'Back on the list.' : 'Done.' }); },
  newTheory: () => actions.editTheory(),
  editTheory: id => recordForm('theories', id, id ? 'Edit theory' : 'New theory', [{ name: 'text', label: 'What do you think is going on?', type: 'textarea', rows: 6, required: true, hint: id ? '' : 'Private until you switch on "Share with party".' }], { extra: { owner: meId, shared: false } }),
  async share(id) {
    const t = data.theories.get(id);
    if (!t.shared && !await ask('Share with the party?', 'Everyone will be able to read this theory.', 'Share')) return;
    save('theories', id, { shared: !t.shared }, { done: t.shared ? 'Private again.' : 'Shared with the party.' });
  },
  newStandout: () => standoutForm(), editStandout: standoutForm,
  editSafety() {
    openForm({ key: `${code}.safety`, col: 'meta', record: data.meta.get('safety') || { id: 'safety' }, title: 'Lines and veils', values: meta('safety'),
      fields: [{ name: 'lines', label: 'Lines: never in the game', type: 'textarea', rows: 7, hint: 'One per line.' }, { name: 'veils', label: 'Veils: happens off-screen', type: 'textarea', rows: 7, hint: 'One per line.' }], submit: (f, v, o) => save('meta', 'safety', f, o) });
  },
  editPlan() {
    openForm({ key: `${code}.plan`, col: 'meta', record: data.meta.get('settings') || { id: 'settings' }, title: 'Campaign length', values: plan(),
      fields: [{ name: 'total', label: 'Planned sessions', type: 'number', required: true }, { name: 'buffer', label: 'Buffer sessions', type: 'number', required: true, hint: 'Use 0 for none.' }],
      check: v => wholeNumber(v.total, 'Planned sessions') || (/^\d{1,3}$/.test(v.buffer) ? '' : 'Buffer sessions needs to be a whole number.'),
      submit: (f, v, o) => save('meta', 'settings', num({ total: v.total, buffer: v.buffer }, 'total', 'buffer'), o) });
  },
  async invite() {
    const url = `${location.origin}${location.pathname}#${code}`;
    if (navigator.share) { try { await navigator.share({ title: 'COS Companion', url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(url); toast('Link copied. Paste it into your group chat.'); } catch { await ask('Copy this link', url, 'Done', 'Close'); }
  },
  async install() { const e = installEvent; installEvent = null; await e.prompt(); render(); },
  async export() {
    toast('Gathering everything…', 20000);
    let everything;
    try { everything = await store.fetchAll(); } catch (e) { console.error(e); return toast('Could not reach the database, so nothing was exported. Try again with a good connection.', 7000); }
    const name = `cos-companion-backup-${isoToday()}.md`, file = new File([makeBackup(everything, meId, myName())], name, { type: 'text/plain' });
    if (iOS && navigator.canShare?.({ files: [file] })) {
      $('#toast').classList.remove('on');
      if (!await ask('Backup ready', 'Choose "Save to Files" on the next screen to keep it.', 'Continue')) return;
      try { await navigator.share({ files: [file] }); } catch (e) { return toast(e.name === 'AbortError' ? 'Not saved.' : 'The phone would not save the file. Try from a computer.', 5000); }
    } else {
      const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name;
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    }
    ls.set('cos.lastExport', Date.now()); toast('Exported. Keep the file somewhere safe.'); render();
  },
  import: () => $('#restore-file').click(),
  useCode() {
    const c = codeFrom($('#code').value);
    if (!c) { const e = $('#code-error'); e.textContent = 'That is not a full invite link. It should have a # near the end, followed by a long code.'; e.hidden = false; return; }
    ls.set('cos.code', c); history.replaceState(null, '', `${location.pathname}#${c}`); location.reload();
  }
};
async function restoreFrom(file) {
  let backup, now;
  try { backup = readBackup(await file.text()); } catch { return toast('That does not look like a COS Companion backup file.', 6000); }
  try { now = await store.fetchAll(); } catch { return toast('Could not reach the database. Try again with a good connection.', 6000); }
  const missing = store.ALL.flatMap(c => { const have = new Set(now[c].map(x => x.id)); return (backup.data[c] || []).filter(x => !have.has(x.id)).map(x => [c, x]); });
  if (!missing.length) return toast('Nothing is missing. Everything in that file is already here.', 6000);
  const n = missing.length;
  if (!await ask('Are you sure?', `This file was saved ${when(Date.parse(backup.saved))}. ${n} item${n > 1 ? 's are' : ' is'} missing here and will be added. Nothing already here is changed.`, 'Restore')) return;
  toast('Restoring…', 60000);
  try { await Promise.all(missing.map(([c, { id, ...fields }]) => store.put(c, id, fields))); toast(`Restored ${n} item${n > 1 ? 's' : ''}.`); }
  catch (e) { console.error(e); toast('Some items could not be restored. Try the same file again.', 8000); }
}

document.addEventListener('click', e => {
  const b = e.target.closest('[data-go],[data-act]'); if (!b) return;
  if (b.dataset.go) go(JSON.parse(b.dataset.go)); else actions[b.dataset.act](b.dataset.id || undefined);
});
main.addEventListener('input', e => { if (e.target.id === 'search') { ui.search = e.target.value; $('#people-list').innerHTML = peopleList(); lastHtml = ''; } });
main.addEventListener('change', e => { if (e.target.id === 'restore-file' && e.target.files[0]) { const f = e.target.files[0]; restoreFrom(f).finally(() => { e.target.value = ''; }); } });

/* ---------- starting up ---------- */
const iOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
if (iOS) $('#manifest').remove();   // makes iPhones keep the full link, secret code included, in the home screen icon
let installEvent = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvent = e; render(); });
['online', 'offline'].forEach(n => addEventListener(n, () => render()));
addEventListener('pagehide', () => { if (sheet.open) keepDraft(); });

const codeFrom = s => (s || '').trim().match(/(?:^|#)([A-Za-z0-9]{20,64})$/)?.[1] || null;
const codeEntry = () => `<div class="card mt"><label for="code">Paste your invite link here</label><input id="code" class="mt" autocomplete="off" autocapitalize="off" spellcheck="false"><p class="error mt" id="code-error" role="alert" hidden></p><button class="primary wide mt" data-act="useCode">Open the campaign</button></div>`;
addEventListener('hashchange', () => { const c = codeFrom(location.hash); if (c && c !== code) location.reload(); });

function boot() {
  if (!store.configured) return stop('Almost ready', 'The database has not been connected yet.');
  code = codeFrom(location.hash) || ls.get('cos.code');
  if (!code) return stop('Welcome', 'Open the app with the invite link your Dungeon Master sent you, or paste it here.', codeEntry());
  ls.set('cos.code', code);
  history.replaceState({ view }, '', `${location.pathname}#${code}`);
  store.start(code, changed, failed);
  if (meId) store.watchPrivate(meId);
  setTimeout(() => { slow = true; render(); }, 8000);
  navigator.storage?.persist?.();
}
try { boot(); } catch (e) { failed(e); }
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(e => console.warn(e));
