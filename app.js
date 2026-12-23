// AGM Office Page v1.0 (Phase 1, 12/12/2026) - read only: Look up, Today, live crew status, arrival estimate,
// ready-to-use messages (Copy only), Open event. Nothing here writes to a calendar, ticket, crew app sheet or customer.
// No keys, IDs or customer data live in this file: the private link carries the key and the script's deployment ID.
'use strict';

const VERSION = '1.10';
const STORE = 'agm-office';
const POLL_MS = 60000;             // crew app rows, while Today is visible (Colby 12/12)
const DAY_RELOAD_MS = 5 * 60000;   // the calendar part (from the cache)
const HOURS = [7 * 60 + 30, 17 * 60 + 30];   // 7:30 AM - 5:30 PM (Colby 12/12)

/* ---------- keys: each person's link opens once per computer; then the page remembers them by name ----------
   Stored here (this computer only): { a: deployment, people: [{k, name}], cur: key in use, t: session for cur }.
   A person with a PIN (Users tab) also needs a session from their PIN; switching drops the previous person's session. */
let KEY = '', DEPLOY = '', TOKEN = '';
let ST = { a: '', people: [], cur: '', t: '' };
function saveST() { try { localStorage.setItem(STORE, JSON.stringify(ST)); } catch (e) { /* private window: this visit only */ } }
function useKey(k) { KEY = k || ''; ST.cur = KEY; TOKEN = ST.t = ''; saveST(); }
function person(k) { return ST.people.find(p => p.k === k); }
(function takeKey() {
  const P = new URLSearchParams(location.search);
  const k = P.get('k') || '', a = P.get('a') || '';
  if (k || a) history.replaceState(null, '', location.pathname);   // never left in the address bar or history
  try {
    const s = JSON.parse(localStorage.getItem(STORE) || 'null');
    if (s && s.k && !s.people) ST = { a: s.a, people: [{ k: s.k, name: '' }], cur: s.k, t: '' };   // the 1.0 format
    else if (s && s.people) ST = Object.assign(ST, s);
  } catch (e) { /* start empty */ }
  if (k && a) {
    ST.a = a;
    if (!person(k)) ST.people.push({ k, name: '' });
    if (ST.cur !== k) { ST.cur = k; ST.t = ''; }
    saveST();
  }
  KEY = ST.cur || ''; DEPLOY = ST.a || ''; TOKEN = ST.t || '';
})();
const api_url = () => 'https://script.google.com/macros/s/' + encodeURIComponent(DEPLOY) + '/exec';

/* ---------- helpers ---------- */
const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const todayStr = () => OL.ymd(new Date());
/** "Sat 3/1/25" when the date is not this year */
const dateLbl = s => OL.dayShort(s) + (String(s).slice(0, 4) !== String(new Date().getFullYear()) ? '/' + String(s).slice(2, 4) : '');
const shift = (s, n) => { const d = OL.toDate(s); d.setDate(d.getDate() + n); return OL.ymd(d); };
const S = { tab: 'today',   // home page = Today (Colby 12/12)
  user: '', role: '', day: todayStr(), dayData: null, crew: null, lastOk: 0, failing: false, results: [], sel: -1, job: null };

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 2200);
}

/* ---------- talking to Google: the crew app's call method (plain POST, no headers, no preflight) ---------- */
async function api(action, body, ms) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms || 30000);
  try {
    const r = await fetch(api_url(), { method: 'POST', body: JSON.stringify(Object.assign({}, body, { a: action, k: KEY, t: TOKEN })), redirect: 'follow', signal: ctl.signal });
    let j;
    try { j = await r.json(); } catch (e) { throw new Error('Google sent no answer'); }
    if (j.error === 'not allowed') { showPeople('That link is not allowed (turned off or wrong). Ask Colby for a new link.'); throw new Error('not allowed'); }
    if (j.error === 'pin') { nameIt(KEY, j.user); showPin(KEY); throw new Error('PIN needed'); }
    if (!j.ok) throw new Error(j.error || 'Google said no');
    if (j.user) { S.user = j.user; S.role = j.role; $('#who').textContent = 'Signed in as ' + j.user; nameIt(KEY, j.user); }
    return j;
  } catch (e) {
    if (e && e.name === 'AbortError') throw new Error('Google took too long');
    throw e;
  } finally { clearTimeout(timer); }
}

/* ---------- sign in / switch (12/12: names on this computer, optional PIN, Forget asks first) ---------- */
function nameIt(k, name) { const p = person(k); if (p && name && p.name !== name) { p.name = name; saveST(); } }
function panel(on) {
  $('#signin').hidden = !on;
  $('#lookup').hidden = on || S.tab !== 'lookup';
  $('#today').hidden = on || S.tab !== 'today';
  $('#tickets').hidden = on || S.tab !== 'tickets';
}
/** Switch / signed out: the people remembered here, plus "add someone" with a private link. Changes nothing yet. */
function showPeople(msg) {
  panel(true);
  $('#pin-form').hidden = true; $('#add-box').hidden = false;
  const list = ST.people.filter(p => p.k);
  $('#people-box').hidden = !list.length;
  $('#add-title').textContent = list.length ? 'Someone else' : 'Open your private link';
  $('#add-hint').textContent = list.length ? 'New on this computer? Paste the private link Colby sent you:' : 'This page opens from the private link Colby sends you. Paste it here if you have it:';
  $('#people').innerHTML = list.map((p, i) =>
    '<div class="person"><button data-pick="' + i + '"' + (p.k === KEY && S.user ? ' class="on"' : '') + '>' + esc(p.name || 'Saved link ' + (i + 1)) + '</button>' +
    '<a href="#" class="forget" data-forget="' + i + '">Forget</a></div>').join('');
  $('#signin-err').textContent = msg || '';
  $('#signin-cancel').hidden = !(KEY && S.user);   // only when someone is signed in to go back to
}
function showSignin(msg) { showPeople(msg); }
function showPin(k) {
  panel(true);
  const p = person(k) || {};
  $('#people-box').hidden = true; $('#add-box').hidden = true;
  $('#pin-form').hidden = false;
  $('#pin-title').textContent = 'PIN for ' + (p.name || 'this person');
  $('#pin').value = ''; $('#signin-err').textContent = '';
  $('#signin-cancel').hidden = true;
  setTimeout(() => $('#pin').focus(), 0);
}
function closePanel() {
  $('#add-box').hidden = false; $('#signin-err').textContent = '';
  panel(false);
  if (S.tab === 'lookup') $('#q').focus(); else if (S.tab === 'tickets') loadTickets(); else loadDay(S.day);
}
async function pick(k) {
  if (k === KEY && S.user) { closePanel(); return; }   // already signed in as this person
  useKey(k); S.user = ''; $('#who').textContent = '';
  $('#signin-err').textContent = 'Opening...';
  try { await api('me', {}); closePanel(); }
  catch (err) { if (err.message !== 'PIN needed' && err.message !== 'not allowed') $('#signin-err').textContent = err.message; }
}
$('#people').addEventListener('click', e => {
  const b = e.target.closest('[data-pick]'), f = e.target.closest('[data-forget]');
  const list = ST.people.filter(p => p.k);
  if (b) { pick(list[+b.dataset.pick].k); return; }
  if (f) {
    e.preventDefault();
    const p = list[+f.dataset.forget];
    if (!confirm('Forget ' + (p.name || 'this saved link') + ' on this computer?\n\nThey will need their private link from Colby again.')) return;
    ST.people = ST.people.filter(x => x.k !== p.k);
    dropSaved(p.k);
    if (p.k === KEY) { useKey(''); S.user = ''; $('#who').textContent = ''; }
    saveST();
    showPeople();
  }
});
$('#pin-form').addEventListener('submit', async e => {
  e.preventDefault();
  const pin = $('#pin').value.trim();
  if (!/^\d{4}$/.test(pin)) { $('#signin-err').textContent = 'The PIN is 4 numbers.'; return; }
  $('#signin-err').textContent = 'Checking...';
  try {
    const r = await fetch(api_url(), { method: 'POST', body: JSON.stringify({ a: 'unlock', k: KEY, pin }), redirect: 'follow' });
    const j = await r.json();
    if (j.ok) { TOKEN = ST.t = j.t || ''; saveST(); $('#pin').value = ''; await api('me', {}); closePanel(); return; }
    $('#pin').value = '';
    $('#signin-err').textContent = j.error === 'wrong' ? 'Wrong PIN - ' + j.left + (j.left === 1 ? ' try' : ' tries') + ' left.'
      : j.error === 'locked' ? 'Too many wrong PINs. Wait 15 minutes, or ask Colby.'
      : j.error === 'not allowed' ? 'That link is not allowed (turned off or wrong). Ask Colby for a new link.' : (j.error || 'Google said no');
  } catch (err) { $('#signin-err').textContent = 'Google sent no answer - try again.'; }
});
$('#pin-back').addEventListener('click', () => { useKey(''); S.user = ''; $('#who').textContent = ''; $('#add-box').hidden = false; showPeople(); });
$('#signin-form').addEventListener('submit', e => {
  e.preventDefault();
  try {
    const u = new URL($('#signin-link').value.trim());
    const k = u.searchParams.get('k'), a = u.searchParams.get('a');
    if (!k || !a) throw new Error();
    ST.a = a; DEPLOY = a;
    if (!person(k)) ST.people.push({ k, name: '' });
    $('#signin-link').value = '';
    pick(k);
  } catch (err) { $('#signin-err').textContent = 'That is not a private link.'; }
});
$('#signin-cancel').addEventListener('click', () => closePanel());
$('#switch').addEventListener('click', e => { e.preventDefault(); showPeople(); });   // nothing changes until a name is picked

/* ---------- tabs ---------- */
function setTab(t) {
  S.tab = t;
  document.querySelectorAll('.tab').forEach(b => { const on = b.dataset.tab === t; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
  $('#lookup').hidden = t !== 'lookup';
  $('#today').hidden = t !== 'today';
  $('#tickets').hidden = t !== 'tickets';
  if (t === 'today') loadDay(S.day);
  else if (t === 'tickets') loadTickets();
  else $('#q').focus();
}
document.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => setTab(b.dataset.tab)));

/* =================== Look up =================== */
$('#search-form').addEventListener('submit', e => { e.preventDefault(); search(false); });
$('#older').addEventListener('click', () => search(true));

async function search(older) {
  const q = $('#q').value.trim();
  if (!q) return;
  $('#results').innerHTML = '<p class="hint">' + (older ? 'Reading the calendars (slower)...' : 'Searching...') + '</p>';
  try {
    const j = await api(older ? 'older' : 'search', { q }, older ? 60000 : 20000);
    renderResults(j, older);
  } catch (err) { $('#results').innerHTML = '<p class="err">' + esc(err.message) + '</p>'; }
}

/** One visit's chip: how it ended (green / yellow, grey cancelled, blue rescheduled) or, today and ahead, the Customer line
    (green / yellow / red). visits: every visit of the job. open: the open job, for the Visits box - spells the chip out
    and says measure or install complete. */
function visitChip(v, visits, open) {
  if (/^Cancell?ed/i.test(v.cal) || /^Cancell?ed/i.test(v.ended || '')) {
    const off = OL.offKind(v, visits);
    return '<span class="chip ' + (off === 'Rescheduled' ? 'b' : 'gr') + '">' + (off || 'Cancelled or rescheduled') + '</span>';
  }
  const out = OL.outcome(null, v.ended && /Partly/i.test(v.ended) ? 'PARTIALLY COMPLETED' : v.ended ? 'COMPLETED' : '');
  if (out.cls) return '<span class="chip ' + (out.cls === 'done' ? 'g' : 'y') + '">' + esc(open ? OL.endedText(v, visits, open.crew) : v.ended) + '</span>';
  if (v.date >= todayStr()) {
    const cl = OL.customerLine(v.cf, v.ch);
    if (cl) return '<span class="chip ' + cl.cls + '"><span class="dot"></span>' + esc(cl.text + (open && cl.how ? ' - ' + cl.how : '')) + '</span>';
  }
  return v.told ? '<span class="chip">' + esc(v.told) + '</span>' : '';
}

function renderResults(j, older) {
  S.results = [];
  let h = '';
  (j.tickets || []).forEach(t => { h += '<div class="ticket">Ticket ' + esc(t.n) + ' - ' + esc(t.where) + ' (not booked yet) <button class="ghost" data-tmsg="' + esc(t.n) + '">Not set yet message</button></div>'; });
  (j.groups || []).forEach(g => {
    h += '<div class="group"><h3>' + esc(g.customer) + '</h3>';
    g.jobs.forEach(job => {
      const v0 = job.visits[0] || {};
      const i = S.results.push({ cal: v0.cal, id: v0.id }) - 1;
      const vis = job.visits.slice(0, 4).map(v => esc(dateLbl(v.date) + ' ' + OL.range12(v.start, v.end) + ' ' + v.cal) + ' ' + visitChip(v, job.visits)).join('<br>');
      h += '<div class="jobline" data-i="' + i + '"><span class="num">' + esc(job.label) + '</span> ' + esc(job.title) +
        (job.open ? ' <span class="pill open">open</span>' : '') + (job.origInv ? ' <span class="pill">call-back on ' + esc(job.origInv) + '</span>' : '') +
        '<div class="sub">' + esc(job.address) + '</div><div class="visits">' + vis + (job.visits.length > 4 ? '<br>+ ' + (job.visits.length - 4) + ' more' : '') + '</div></div>';
    });
    h += '</div>';
  });
  if (!h) h = '<p class="hint">Nothing found' + (older ? ' in older events' : ' in the last 12 months and ahead - try Search older') + '.</p>';
  else if (older) h = '<p class="hint">Older than 12 months (read from the calendars):</p>' + h;
  $('#results').innerHTML = h;
  S.sel = -1;
  if (S.results.length === 1) openJob(S.results[0].cal, S.results[0].id, 0);
}

$('#results').addEventListener('click', e => {
  const t = e.target.closest('[data-tmsg]');
  if (t) { showTicketMsg(t.dataset.tmsg); return; }
  const el = e.target.closest('.jobline');
  if (!el) return;
  const r = S.results[Number(el.dataset.i)];
  if (r) openJob(r.cal, r.id, Number(el.dataset.i));
});

// keyboard: Up / Down through the results, Enter opens (search box keeps Enter = search)
document.addEventListener('keydown', e => {
  if (S.tab !== 'lookup' || !S.results.length) return;
  if (document.activeElement === $('#q') && e.key === 'Enter') return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    S.sel = Math.max(0, Math.min(S.results.length - 1, S.sel + (e.key === 'ArrowDown' ? 1 : -1)));
    markSel();
  } else if (e.key === 'Enter' && S.sel >= 0) { const r = S.results[S.sel]; openJob(r.cal, r.id, S.sel); }
  else if (e.key === '/' && document.activeElement !== $('#q')) { e.preventDefault(); $('#q').focus(); }
});
function markSel() {
  document.querySelectorAll('.jobline').forEach(el => el.classList.toggle('sel', Number(el.dataset.i) === S.sel));
  const el = document.querySelector('.jobline.sel'); if (el) el.scrollIntoView({ block: 'nearest' });
}

async function openJob(cal, id, i) {
  if (i != null) { S.sel = i; markSel(); }
  $('#job').innerHTML = '<p class="hint">Opening the job (read live from the calendar)...</p>';
  try {
    const j = await api('job', { cal, id });
    S.job = j;
    renderJob(j);
  } catch (err) { $('#job').innerHTML = '<p class="err">' + esc(err.message) + '</p>'; }
}

function renderJob(j) {
  const ev = j.event, job = j.job || { visits: [] };
  const st = ev.status || {};
  let h = '<h2>' + esc(job.label || ev.title) + ' - ' + esc(j.msg.customer) + '</h2>';
  h += '<div class="sub">' + esc(ev.address) + '</div>';
  h += '<div class="state"><b>' + esc(st.word || 'No STATUS line') + '</b> ' + esc(st.text ? st.text.replace(/^\w+(\s+WEEK OF)?\s*-?\s*/i, '') : '') +
    (ev.callOnly ? ' <span class="pill red">CALL ONLY</span>' : '') + (st.readyWhen ? ' <span class="pill amber">READY WHEN</span>' : '') +
    (ev.origInv ? ' <a href="#" data-search="' + esc(ev.origInv) + '">Call-back on original invoice ' + esc(ev.origInv) + '</a>' : '') + '</div>';
  const note = OL.confirmNote(j, S.user, todayStr());
  h += '<div class="actions">' + (ev.link ? '<a class="btn" href="' + esc(ev.link) + '" target="_blank" rel="noopener noreferrer">Open event</a>' : '') +
    (j.photos.folder ? '<a class="btn" href="' + esc(j.photos.folder) + '" target="_blank" rel="noopener noreferrer">Photo folder' + (j.photos.count != null ? ' (' + j.photos.count + ')' : '') + '</a>' +
      (j.photos.count ? ' <button class="ghost" id="view-photos">View photos and scans</button>' : '') : '<span class="hint">No JOB PHOTOS folder attached</span>') +
    ' <button class="ghost" id="print-job" title="Prints this job on one page (without the ready-to-use messages)">Print</button>' +
    (note && note.text ? ' <button class="ghost" id="copy-confirmed" title="For when the customer calls and confirms ' + esc(OL.dayShort(ev.date)) + '. Copies a note to paste into the event.">Copy confirmed note</button>' : '') +
    '<div id="confirmed-note" class="confirmed-note"' + (note && note.hint ? '>' + esc(note.hint) : ' hidden>') + '</div></div>';
  if (ev.flags && ev.flags.length) h += '<div class="note">' + ev.flags.map(esc).join('<br>') + '</div>';

  h += '<div class="panels">';
  // visits
  h += '<div class="panel wide all-visits"><h4>Visits</h4><table class="visits"><tr><th>Date</th><th>Window</th><th>Crew</th><th>Told</th><th>Customer / how it ended</th></tr>' +
    job.visits.map(v => '<tr><td>' + esc(dateLbl(v.date)) + '</td><td>' + esc(OL.range12(v.start, v.end)) + '</td><td>' + esc(v.cal) + '</td><td>' + esc(v.told) + '</td><td>' + visitChip(v, job.visits, j) + '</td></tr>').join('') +
    '</table>' + (ev.sent && ev.sent.length ? '<div class="sub">Emails logged: ' + ev.sent.map(s => esc(s.on + ' ' + ({ rr: 'request received', pw: 'planned week', conf: 'confirmation', rem: 'reminder', tfc: 'time frame change', ack: 'acknowledgement' }[s.kind] || s.kind) + (s.what ? ' (' + s.what + ')' : ''))).join(' · ') + '</div>' : '') + '</div>';
  // Office panel
  h += '<div class="panel"><h4>Office</h4>' + (ev.office.length ? '<div class="lines">' + ev.office.map(esc).join('\n') + '</div>' : '<span class="hint">No OFFICE: lines</span>') + '</div>';
  // material
  h += '<div class="panel"><h4>Material</h4>' + (j.material.lines.length ? '<b>' + esc(j.material.state) + '</b><div class="lines">' + j.material.lines.map(l => esc(dateLbl(l.date) + ': ' + l.line)).join('\n') + '</div>' : '<span class="hint">No Shipping notes line for this WO</span>') + '</div>';
  // crew app
  h += '<div class="panel wide"><h4>Crew app</h4>' + crewPanel(j.crew) + '</div>';
  // Block 1, Block 2
  h += '<div class="panel"><h4>Job details (Block 1)</h4><div class="lines">' + ev.b1.map(esc).join('\n') + '</div></div>';
  h += '<div class="panel"><h4>Communication (Block 2)</h4><div class="lines">' + (ev.b2.length ? ev.b2.map(esc).join('\n') : '<span class="hint">None logged yet.</span>') + '</div></div>';
  // same customer / same address, feedback
  if (j.related.length) h += '<div class="panel"><h4>Same customer / same address</h4>' + j.related.map(r => '<div><a href="#" data-open="' + esc(r.cal) + '|' + esc(r.id) + '">' + esc(dateLbl(r.date) + ' ' + r.label) + '</a> ' + esc(r.title) + ' <span class="pill">' + esc(r.why) + '</span>' + (r.access ? '<div class="sub">ACCESS: ' + esc(r.access) + '</div>' : '') + '</div>').join('') + '</div>';
  if (j.feedback.length) h += '<div class="panel"><h4>Customer feedback</h4>' + j.feedback.map(f => '<div><b>' + esc(dateLbl(f.date)) + '</b> ' + esc(f.title) + '<div class="sub">' + esc(f.text) + '</div></div>').join('') + '</div>';
  // messages
  h += '<div class="panel wide messages"><h4>Ready-to-use messages (Copy only - paste into a new info@ email)</h4>' + messagesHtml(j) + '</div>';
  h += '</div>';
  $('#job').innerHTML = h;
  $('#print-job').addEventListener('click', () => window.print());
  const vp = $('#view-photos'); if (vp) vp.addEventListener('click', () => viewPhotos(ev.cal, ev.id));
}

function crewPanel(list) {
  if (!list || !list.length) return '<span class="hint">Nothing from the crew app for this job.</span>';
  return list.map(c => {
    let h = '<div><b>' + esc(dateLbl(c.date)) + '</b> ';
    h += c.tin ? 'Time in ' + esc(OL.t12(c.tin)) + (c.tinE ? '<span class="mark" title="typed in by the man">changed</span>' : '') : 'no Time in';
    if (c.tout) h += ' · Time out ' + esc(OL.t12(c.tout)) + (c.toutE ? '<span class="mark" title="typed in by the man">changed</span>' : '');
    if (c.took) h += ' · <b>took ' + esc(OL.dur(c.took.mins)) + (c.took.est != null ? ' (estimated ' + esc(OL.dur(c.took.est)) + ')' : '') + '</b>';
    if (c.close) {
      const x = c.close;
      h += '<div class="' + (x.sev === 'red' ? 'err' : x.sev === 'amber' ? 'note' : '') + '">' + esc(x.door || x.text) + (x.next ? ' - ' + esc(x.next) : '') +
        (x.reason ? '<br>Reason: ' + esc(x.reason) : '') + (x.asked ? '<br>Customer asked for: ' + esc(x.asked) : '') + (x.nextStep ? '<br>Next: ' + esc(x.nextStep) : '') +
        (x.note ? '<br>Close-out note: ' + esc(x.note) : '') + '</div>';
    }
    if (c.photos) h += '<div class="sub">' + c.photos + ' photo' + (c.photos > 1 ? 's' : '') + ' / scans sent that day</div>';
    c.notes.forEach(n => { h += '<div class="sub">' + esc((n.t ? OL.t12(n.t) + ' ' : '') + n.type + (n.by ? ' (' + n.by + ')' : '') + ': ') + esc(n.text) + '</div>'; });
    return h + '</div>';
  }).join('<hr>');
}

/* ---------- print one job on one page (the Print button or Ctrl+P) ----------
   The print layout is a fixed letter-page width with every size in em, so the text starts at a comfortable size
   and only gets smaller until the job fits. A long job then drops the side-by-side boxes for two running columns
   ("packed"), which wastes no space. Nothing is cut: past the smallest size it runs onto a second page. */
const PAGE = { margin: 0.4, height: (11 - 2 * 0.4) * 96 - 10, max: 14, easy: 10.5, min: 7 };   // inches; then screen pixels (96 = 1 inch)
window.addEventListener('beforeprint', () => {
  if (S.tab !== 'lookup' || $('#lookup').hidden || !$('#job .panels')) return;   // no job open
  const job = $('#job'), now = new Date();
  job.dataset.printed = 'AGM Office - printed ' + dateLbl(OL.ymd(now)) + ' ' + OL.t12(OL.hhmm(nowMin()));
  const page = document.createElement('style');
  page.id = 'print-page';
  page.textContent = '@page { size: letter portrait; margin: ' + PAGE.margin + 'in; }';   // this job only, not the day sheet
  document.head.appendChild(page);
  document.body.classList.add('print-job');
  const fit = (from, to) => {
    for (let px = from; px >= to; px -= 0.25) {
      job.style.fontSize = px + 'px';
      if (job.getBoundingClientRect().height <= PAGE.height) return true;
    }
    return false;
  };
  if (!fit(PAGE.max, PAGE.easy)) { document.body.classList.add('print-packed'); fit(PAGE.max, PAGE.min); }
});
window.addEventListener('afterprint', () => {
  document.body.classList.remove('print-job', 'print-packed');
  $('#job').style.fontSize = '';
  const page = $('#print-page'); if (page) page.remove();
});

/* ---------- messages (Copy only) ---------- */
function messagesHtml(j) {
  const M = OL.messages(j, j.today || todayStr());
  S.msgs = M.offered;
  let h = M.notes.map(n => '<div class="note">' + esc(n) + '</div>').join('');
  if (M.to) h += '<div class="sub">To: ' + esc(M.to) + (j.msg.contact && j.msg.contact.phone ? ' · ' + esc(OL.phoneFmt(j.msg.contact.phone)) : '') + '</div>';
  M.offered.forEach((o, i) => {
    h += '<div class="msg"><div class="subj">' + esc(o.name) + '</div>' + (o.note ? '<div class="note">' + esc(o.note) + '</div>' : '') +
      '<div class="sub">Subject: ' + esc(o.subject) + '</div><pre>' + esc(o.body) + '</pre>' +
      '<div class="actions"><button data-copy="' + i + ':subject">Copy subject</button><button data-copy="' + i + ':body">Copy email</button><button class="ghost" data-copy="' + i + ':text">Copy text</button></div>' +
      '<div class="sub">Text: ' + esc(o.text) + '</div></div>';
  });
  if (!M.offered.length && !M.notes.length) h += '<span class="hint">No message fits this job right now.</span>';
  return h;
}
function showTicketMsg(n) {
  const o = OL.ticketNotSet(n);
  S.msgs = [o];
  $('#job').innerHTML = '<h2>Ticket ' + esc(n) + ' (not booked yet)</h2><p class="hint">Only the number is known - add the recipient from the ticket.</p>' +
    '<div class="msg"><div class="subj">' + esc(o.name) + '</div><div class="sub">Subject: ' + esc(o.subject) + '</div><pre>' + esc(o.body) + '</pre>' +
    '<div class="actions"><button data-copy="0:subject">Copy subject</button><button data-copy="0:body">Copy email</button><button class="ghost" data-copy="0:text">Copy text</button></div></div>';
}
/** Customer called and confirmed: copies the note for the open event. The page writes nothing to the calendar itself. */
async function copyConfirmed() {
  const note = OL.confirmNote(S.job, S.user, todayStr()), box = $('#confirmed-note');
  if (!note || !note.text) { toast('This visit has passed - open the job again'); return; }
  let copied = true;
  try { await navigator.clipboard.writeText(note.text); } catch (err) { copied = false; }
  box.innerHTML = (copied ? 'Copied: ' : 'Copy failed - select this note and copy it: ') + '<b>' + esc(note.text) + '</b><br>' +
    'Now click <b>Open event</b>, paste it on its own line under CUSTOMER AND STAFF COMMUNICATION, and save. Texted or emailed instead? Change "by phone".';
  box.hidden = false;
}
$('#job').addEventListener('click', async e => {
  if (e.target.closest('#copy-confirmed')) { copyConfirmed(); return; }
  const c = e.target.closest('[data-copy]');
  if (c) {
    const [i, part] = c.dataset.copy.split(':');
    const o = (S.msgs || [])[Number(i)];
    if (!o) return;
    try { await navigator.clipboard.writeText(o[part]); toast('Copied - paste into a new info@ email'); }
    catch (err) { toast('Copy failed - select the text and copy it'); }
    return;
  }
  const s = e.target.closest('[data-search]');
  if (s) { e.preventDefault(); $('#q').value = s.dataset.search; search(false); return; }
  const op = e.target.closest('[data-open]');
  if (op) { e.preventDefault(); const [cal, id] = op.dataset.open.split('|'); openJob(cal, id); }
});

/* ---------- photos and scans (office only - never a link sent to a customer) ---------- */
async function viewPhotos(cal, id) {
  $('#viewer').hidden = false;
  $('#viewer-title').textContent = 'Photos and scans';
  const body = $('#viewer-body');
  body.innerHTML = '<p style="color:#fff">Loading...</p>';
  try {
    const j = await api('photos', { cal, id });
    const files = j.files || [];
    body.innerHTML = files.map(f => '<figure data-id="' + esc(f.id) + '" style="margin:0;color:#ddd;font-size:12px"><div class="ph" style="width:220px;height:160px;background:#333;border-radius:6px"></div>' + esc((f.where ? f.where + ' / ' : '') + f.name) + '</figure>').join('') || '<p style="color:#fff">No photos.</p>';
    for (let i = 0; i < files.length; i += 12) {
      const ids = files.slice(i, i + 12).map(f => f.id);
      const t = await api('thumbs', { cal, id, ids, size: 400 }, 60000);
      (t.thumbs || []).forEach(x => {
        const fig = body.querySelector('figure[data-id="' + CSS.escape(x.id) + '"] .ph');
        if (fig && x.data) fig.outerHTML = '<img src="' + x.data + '" alt="" style="width:220px">';
      });
      if ($('#viewer').hidden) break;
    }
  } catch (err) { body.innerHTML = '<p class="err">' + esc(err.message) + '</p>'; }
}
$('#viewer-close').addEventListener('click', () => { $('#viewer').hidden = true; });
document.addEventListener('keydown', e => { if (e.key === 'Escape') $('#viewer').hidden = true; });

/* =================== Today =================== */
$('#prev').addEventListener('click', () => loadDay(shift(S.day, -1)));
$('#next').addEventListener('click', () => loadDay(shift(S.day, 1)));
$('#go-today').addEventListener('click', () => loadDay(todayStr()));
function nextWorkday() { let d = shift(todayStr(), 1); while ([0, 6].includes(OL.toDate(d).getDay())) d = shift(d, 1); return d; }
$('#go-tomorrow').addEventListener('click', () => loadDay(nextWorkday()));
// calendar: the browser's own date picker; any day, back or ahead
$('#pick').addEventListener('click', () => {
  const p = $('#pick-date'); p.value = S.day || todayStr();
  try { p.showPicker(); } catch (err) { p.focus(); p.click(); }
});
$('#pick-date').addEventListener('change', e => { if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) loadDay(e.target.value); });
/** The date under each button, and which button is the day shown. */
function navDates(day) {
  const t = todayStr(), tm = nextWorkday();
  $('#prev-d').textContent = OL.dayShort(shift(day, -1));
  $('#next-d').textContent = OL.dayShort(shift(day, 1));
  $('#today-d').textContent = OL.dayShort(t);
  $('#tomorrow-d').textContent = OL.dayShort(tm);
  $('#go-today').classList.toggle('on', day === t);
  $('#go-tomorrow').classList.toggle('on', day === tm);
}
$('#refresh').addEventListener('click', () => loadDay(S.day, true));
$('#print').addEventListener('click', () => window.print());

let daySeq = 0;
/* ---------- 12/12 speed: days already loaded are shown at once, then brought up to date ----------
   DAYS: this visit's copies {date: {j, at}}. Saved copies (this computer, per person, last 8 days looked at) are
   shown only once the person is signed in this visit (S.user), so a PIN still guards them. */
const DAYS = {};
const SAVED = 'agm-office-days';
const keyTag = k => { let h = 5381; for (let i = 0; i < k.length; i++) h = ((h * 33) ^ k.charCodeAt(i)) >>> 0; return h.toString(36); };
function savedAll() { try { return JSON.parse(localStorage.getItem(SAVED) || '{}'); } catch (e) { return {}; } }
function savedDay(day) { const m = savedAll()[keyTag(KEY)]; return m && m[day] || null; }
function saveDay(day, j, at) {
  const all = savedAll(), t = keyTag(KEY), m = all[t] = all[t] || {};
  m[day] = { j, at };
  Object.keys(m).sort((a, b) => m[b].at - m[a].at).slice(8).forEach(d => delete m[d]);
  try { localStorage.setItem(SAVED, JSON.stringify(all)); } catch (e) { /* full or private window: this visit only */ }
}
function dropSaved(k) { const all = savedAll(); delete all[keyTag(k)]; try { localStorage.setItem(SAVED, JSON.stringify(all)); } catch (e) { /* fine */ } }
function copyOf(day) {
  const mem = DAYS[day];
  if (mem && mem.k === KEY) return mem;
  if (!S.user) return null;   // not signed in yet this visit: show nothing saved
  const s = savedDay(day);
  return s ? { j: s.j, at: s.at, k: KEY, saved: true } : null;
}
async function fetchDay(day) {
  const k = KEY, j = await api('day', { date: day }, 45000), at = Date.now();
  if (k !== KEY) throw new Error('switched');
  DAYS[day] = { j, at, k };
  saveDay(day, j, at);
  return DAYS[day];
}

async function loadDay(day, fresh) {
  S.day = day;
  const seq = ++daySeq;
  $('#dayname').textContent = OL.dayLong(day) + (day === todayStr() ? ' (today)' : '');
  navDates(day);
  const c = copyOf(day);
  if (c) {
    S.dayData = c.j; S.crew = c.j.crew; S.copyAt = c.at; S.copySaved = !!c.saved;
    renderDay(); stamp();
    // loaded (or loaded ahead) under 45 seconds ago in this visit: nothing newer to fetch yet
    if (!fresh && !c.saved && Date.now() - c.at < 45000) { S.dayAt = c.at; S.copyAt = 0; S.lastOk = c.at; S.failing = false; stamp(); aheadFrom(day); return; }
  } else if (!S.dayData || S.dayData.date !== day) { S.copyAt = 0; $('#columns').innerHTML = '<p class="hint">Loading...</p>'; }
  try {
    const d = await fetchDay(day);
    if (seq !== daySeq) return;
    S.dayData = d.j; S.crew = d.j.crew; S.dayAt = d.at; S.copyAt = 0;
    ok();
    renderDay();
    aheadFrom(day);
  } catch (err) { if (seq === daySeq && err.message !== 'switched') { fail(); if (!S.dayData) $('#columns').innerHTML = '<p class="err">' + esc(err.message) + '</p>'; } }
}

/** Load ahead, one at a time, the days the buttons go to (the day before, the day after, today, the next work day). */
let aheadRun = 0;
async function aheadFrom(day) {
  const run = ++aheadRun;
  const want = [shift(day, 1), nextWorkday(), todayStr(), shift(day, -1)].filter((d, i, a) => d !== day && a.indexOf(d) === i);
  for (const d of want) {
    if (run !== aheadRun || document.visibilityState !== 'visible' || !S.user) return;
    const m = DAYS[d];
    if (m && m.k === KEY && Date.now() - m.at < 4 * 60000) continue;
    try { await fetchDay(d); } catch (e) { return; }
  }
}

function ok() { S.lastOk = Date.now(); S.failing = false; stamp(); }
function fail() { S.failing = true; stamp(); }
function stamp() {
  const el = $('#stamp');
  const d = new Date(S.lastOk || Date.now());
  const hm = x => OL.t12(OL.hhmm(x.getHours() * 60 + x.getMinutes())).replace(/ (AM|PM)$/, '');
  if (S.copyAt && S.tab === 'today') { el.textContent = (S.failing ? 'not updating - showing ' : 'Updating... showing ') + (S.copySaved ? 'saved ' : '') + 'copy from ' + hm(new Date(S.copyAt)); el.classList.toggle('bad', S.failing); return; }
  el.textContent = S.failing ? 'not updating - refresh' : 'Updated ' + hm(d);
  el.classList.toggle('bad', S.failing);
}

function renderDay() {
  const D = S.dayData, C = S.crew || { rows: {}, activity: [] };
  if (!D) return;
  const now = nowMin(), isToday = D.date === todayStr();
  // activity strip, newest first; issues in red / amber
  const acts = (C.activity || []).slice();
  $('#activity').innerHTML = isToday ? acts.map(a => '<span class="act ' + esc(a.sev) + '">' + esc(OL.t12(a.t).replace(/ (AM|PM)$/, '') + ' ' + a.who + ' - ' + a.text + (a.job ? ' - ' + a.job : '')) + '</span>').join('') : '';
  $('#shipping').innerHTML = D.shipping.length ? '<b>Pickups and deliveries:</b> ' + D.shipping.map(s => esc((s.start ? OL.t12(s.start) + ' ' : '') + s.title)).join(' · ') : '';
  let h = '';
  D.columns.forEach(col => {
    h += '<div class="col"><h3><span>' + esc(col.label) + '</span>' + (col.colby ? '' : col.live ? '' : '<span class="pill">no live status</span>') + '</h3>';
    col.out.forEach(o => { h += '<div class="out">' + esc(o.who) + ' out ' + (o.allDay ? 'all day' : esc(OL.range12(o.start, o.end))) + '</div>'; });
    const est = isToday && col.live ? OL.estimate(col.stops, C.rows || {}, D.drive || {}, now) : {};
    const items = col.stops.map(s => ({ t: s.start, html: stopHtml(s, col, est[s.id], now, isToday) }))
      .concat((col.busy || []).map(b => ({ t: b.start, html: '<div class="busy">' + esc(OL.range12(b.start, b.end)) + ' ' + esc(b.title) + '</div>' })));
    items.sort((a, b) => a.t < b.t ? -1 : a.t > b.t ? 1 : 0);
    h += items.map(x => x.html).join('') || '<p class="hint">No stops.</p>';
    h += '</div>';
  });
  $('#columns').innerHTML = h;
}

function stopHtml(s, col, e, now, isToday) {
  const row = (S.crew && S.crew.rows || {})[s.id];
  let alert = '', live = '', flags = [];
  const out = OL.outcome(row && row.close, s.title);   // closed out: the tint and the outcome line say it once
  if (isToday && !col.colby) {
    const st = OL.stopStatus(s, row, now, col.live);
    live = out.cls ? '' : esc(st.text) + (st.changed ? '<span class="mark" title="a time typed in by the man">changed</span>' : '');
    alert = out.cls ? '' : st.sev;
    if (st.needsClose) { flags.push(['amber', 'Needs a close-out']); alert = alert || 'amber'; }
    if (row && row.took) live += (live ? ' · ' : '') + 'took ' + esc(OL.dur(row.took.mins)) + (row.took.est != null ? ' (estimated ' + esc(OL.dur(row.took.est)) + ')' : '');
    if (row && row.close && row.close.door) flags.push(['red', [row.close.reason, row.close.asked ? 'asked for ' + row.close.asked : ''].filter(Boolean).join(' - ')]);
    if (row && row.photos) flags.push(['', row.photos + ' photo' + (row.photos > 1 ? 's' : '') + ' / scans today']);
    if (row && row.notes && row.notes.length) flags.push(['', row.notes.length + ' note' + (row.notes.length > 1 ? 's' : '') + ' today']);
  }
  let estLine = '';
  if (e && e.over) { estLine = '<div class="est amber">running over the estimate</div>'; alert = alert || 'amber'; }
  if (e && e.lo != null) { estLine += '<div class="est' + (e.late ? ' amber' : '') + '">' + esc(OL.estimateText(e)) + '</div>'; if (e.late) alert = alert || 'amber'; }
  // the box tint: what the crew did (crew app close-out); the Customer line: only before the work is closed out
  const ahead = (S.dayData && S.dayData.date) >= todayStr();
  const cl = !out.cls && ahead ? OL.customerLine(s.cf, s.ch) : null;
  const win = s.ws ? OL.range12(s.ws, s.we) : OL.range12(s.start, s.end);
  const chips = [];
  if (s.status) chips.push('<span class="chip' + (s.status === 'LOCKED' ? ' b' : '') + '">' + esc(s.status + (s.status === 'TOLD' ? ' week of ' + s.tw : '')) + '</span>');
  if (s.days) chips.push('<span class="chip">DAY ' + s.day + ' of ' + s.days + '</span>');
  if (s.callOnly) chips.push('<span class="chip r">CALL ONLY</span>');
  if (s.material) chips.push('<span class="chip' + (/ARRIVED|in shop/i.test(s.material) ? ' g' : /B\/O|TBD|ORDERED/i.test(s.material) ? ' y' : '') + '">material: ' + esc(s.material) + '</span>');
  return '<div class="stop ' + esc(out.cls) + (alert ? ' alert-' + esc(alert) : '') + '" data-cal="' + esc(s.cal) + '" data-id="' + esc(s.id) + '">' +
    '<div class="hd"><span>' + s.n + '. ' + esc(win) + '</span><span class="wo">' + esc(s.label) + '</span></div>' +
    '<div class="cust">' + esc(s.customer) + '</div>' +
    '<div class="sub">' + esc(s.line) + (s.town ? ' - ' + esc(s.town) : '') + '</div>' +
    (out.text ? '<div class="outcome ' + esc(out.cls) + '">' + (out.cls === 'done' ? '&#10003; ' : '') + esc(out.text) + '</div>' : '') +
    (cl ? '<div class="cline ' + cl.cls + '"><span class="dot"></span>' + esc(cl.text) + (cl.how ? '<span class="how">' + esc(cl.how) + '</span>' : '') + '</div>' : '') +
    (chips.length ? '<div class="chips">' + chips.join('') + (s.ws && (s.ws !== s.start || s.we !== s.end) ? '<span class="chip">block ' + esc(OL.range12(s.start, s.end)) + '</span>' : '') + '</div>' : '') +
    (s.reminder ? '<div class="flag' + (/^No/.test(s.reminder) ? ' amber' : '') + '">' + esc(s.reminder) + '</div>' : '') +
    (live ? '<div class="live">' + live + '</div>' : '') + estLine +
    flags.map(f => '<div class="flag ' + f[0] + '">' + esc(f[1]) + '</div>').join('') + '</div>';
}

$('#columns').addEventListener('click', e => {
  const el = e.target.closest('.stop');
  if (!el) return;
  setTab('lookup');
  openJob(el.dataset.cal, el.dataset.id);
});

/* ---------- real time: only while someone is looking (Final review 8) ---------- */
function inHours() { const m = nowMin(); return m >= HOURS[0] && m < HOURS[1]; }
function watching() { return $('#signin').hidden && S.tab === 'today' && document.visibilityState === 'visible' && S.day === todayStr() && inHours() && KEY; }
setInterval(async () => {
  if (!watching()) return;
  try {
    if (Date.now() - (S.dayAt || 0) > DAY_RELOAD_MS) { await loadDay(S.day); return; }
    const j = await api('crew', { date: S.day }, 30000);
    S.crew = j; ok(); renderDay();
  } catch (err) { fail(); }
}, POLL_MS);
// re-draw every minute for Late / estimates even without new rows
setInterval(() => { if (S.tab === 'today' && document.visibilityState === 'visible') { renderDay(); if (Date.now() - S.lastOk > 3 * POLL_MS && watching()) fail(); } }, 60000);
document.addEventListener('visibilitychange', () => { if (watching() && Date.now() - S.lastOk > POLL_MS) loadDay(S.day); });

/* =================== Ticket check (read only) =================== */
let ticketSeq = 0;
async function loadTickets(fresh) {
  const seq = ++ticketSeq, k = KEY;
  $('#tickets-stamp').textContent = '';
  $('#tickets-list').innerHTML = '<p class="hint">Reading the ticket folders...</p>';
  try {
    const j = await api('tickets', { fresh: !!fresh }, 45000);
    if (seq !== ticketSeq || k !== KEY) return;
    renderTickets(j);
    $('#tickets-stamp').textContent = 'Updated ' + OL.t12(OL.hhmm(nowMin()));
  } catch (err) { if (seq === ticketSeq) $('#tickets-list').innerHTML = '<p class="err">' + esc(err.message) + '</p>'; }
}
function renderTickets(j) {
  const list = j.tickets || [], failed = j.failed || [];
  let h = failed.map(f => '<p class="err">The ' + esc(f) + ' folder could not be read, so its tickets are missing here. Tell Colby.</p>').join('');
  if (j.reasons === false) h += '<p class="err">The reasons could not be read right now. Try Refresh now.</p>';
  if (list.length) {
    h += '<p>' + esc(OL.ticketCount(list)) + '</p><table class="visits"><tr><th>Ticket</th><th>Customer</th><th>Owner</th><th>Reason</th><th>Folder</th><th>Waiting</th><th>Added</th></tr>' +
      list.map(t => '<tr><td><b>' + esc(t.n) + '</b></td><td>' + (t.cu ? esc(t.cu) : '<span class="hint">no name yet</span>') + '</td><td>' + (t.own ? esc(t.own) : '<span class="hint">no owner yet</span>') + '</td><td>' + (t.why ? esc(t.why) + (t.on ? '<div class="sub">as of ' + esc(t.on) + '</div>' : '') : '<span class="hint">no reason yet</span>') + (t.visit ? '<div class="sub">one visit is on the calendar: ' + esc(dateLbl(t.visit)) + '</div>' : '') + '</td><td>' + esc(t.where) + '</td><td>' + esc(OL.ticketAge(t.day, j.today)) + '</td><td>' + esc(dateLbl(t.day)) + '</td></tr>').join('') + '</table>';
  } else if (!failed.length) h += '<p class="hint">Every ticket in Intake and Needs Info is booked.</p>';
  $('#tickets-list').innerHTML = h;
}
$('#tickets-refresh').addEventListener('click', () => loadTickets(true));

/* ---------- start ---------- */
async function start() {
  if (!KEY || !DEPLOY) { showPeople(); return; }
  $('#lookup').hidden = S.tab !== 'lookup';
  $('#today').hidden = S.tab !== 'today';
  // the day and the sign-in check go out together (12/12 speed); a saved copy waits for the check (copyOf)
  const me = api('me', {}).then(() => { if (S.tab === 'today' && $('#signin').hidden && !S.dayAt && S.day) { const c = copyOf(S.day); if (c && !S.dayData) { S.dayData = c.j; S.crew = c.j.crew; S.copyAt = c.at; S.copySaved = true; renderDay(); stamp(); } } })
    .catch(err => { if (err.message !== 'not allowed' && err.message !== 'PIN needed') toast(err.message); });
  if (S.tab === 'today') loadDay(S.day); else setTab(S.tab);
  await me;
}
start();
