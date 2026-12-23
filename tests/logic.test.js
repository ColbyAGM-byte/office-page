// Node tests for logic.js (made-up jobs only - no customer data). Run: node tests/logic.test.js
// Brief tests 4 (contractor message), 10 (arrival estimate), 13 (grey vs locked), plus live status and message rules.
'use strict';
const assert = require('assert');
const OL = require('../logic.js');

let failed = 0, passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('ok   ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + (e && e.message)); }
}
const M = OL.mins;

/* ---------- arrival estimate ---------- */
const stops = [
  { id: 'a', start: '08:00', end: '12:00', ws: '08:00', we: '09:30', est: 90, address: 'A St', customer: 'Smith' },
  { id: 'b', start: '12:00', end: '15:00', est: 60, address: 'B St', customer: 'Jones' },
  { id: 'c', start: '15:00', end: '17:00', est: null, address: 'C St', customer: 'Brown' }
];
const drive = { 'A St→B St': { min: 8, guessed: false } };

test('10a. no Time in yet: first stop at its window start, "not started yet"', () => {
  const e = OL.estimate(stops, {}, drive, M('07:30'));
  assert.strictEqual(e.a.notStarted, true);
  assert.strictEqual(e.a.lo, M('07:45')); assert.strictEqual(e.a.hi, M('08:15'));
  assert.ok(OL.estimateText(e.a).includes('not started yet'));
});
test('10b. Time in on the first stop: next stop = Time in + estimate + drive + 5, +-15', () => {
  const e = OL.estimate(stops, { a: { tin: '08:30' } }, drive, M('09:00'));
  // 8:30 + 90 = 10:00, + 8 drive + 5 = 10:13 -> 9:58-10:28
  assert.strictEqual(e.b.at, M('10:13'));
  assert.strictEqual(e.b.lo, M('09:58')); assert.strictEqual(e.b.hi, M('10:28'));
  assert.strictEqual(e.b.after, 'Smith'); assert.strictEqual(e.b.drive, 8);
  assert.ok(OL.estimateText(e.b).startsWith('Likely there 9:58-10:28 AM (after Smith, 8 min drive)'), OL.estimateText(e.b));
  assert.strictEqual(e.b.early, true, 'before its 12:00 window -> may be early');
  // later stop: chained, +-30, guessed drive (no Maps entry) = 20
  // 10:13 + 60 + 20 + 5 = 11:38
  assert.strictEqual(e.c.at, M('11:38')); assert.strictEqual(e.c.hi - e.c.lo, 60); assert.strictEqual(e.c.guessed, true);
  assert.ok(OL.estimateText(e.c).includes('drive time guessed'));
});
test('10c. past the estimate: "running over" and finish = now + 15', () => {
  const e = OL.estimate(stops, { a: { tin: '08:00' } }, drive, M('10:30'));
  assert.strictEqual(e.a.over, true);
  assert.strictEqual(e.b.at, M('10:45') + 8 + 5);
});
test('10d. timed out: the next stop chains from Time out', () => {
  const e = OL.estimate(stops, { a: { tin: '08:00', tout: '09:00' } }, drive, M('09:05'));
  assert.strictEqual(e.b.at, M('09:13'));
});
test('10e. estimate after the window -> likely late (amber)', () => {
  const e = OL.estimate([stops[0], Object.assign({}, stops[1], { ws: '10:00', we: '11:00' })], { a: { tin: '10:00' } }, drive, M('10:10'));
  assert.strictEqual(e.b.late, true);
  assert.ok(OL.estimateText(e.b).includes('likely late - call the customer'));
});
test('10f. range already passed with no Time in: "No Time in yet", never "Likely there"', () => {
  const at = OL.estimate(stops, {}, drive, M('08:15')).a;
  assert.ok(OL.estimateText(at).startsWith('Likely there 7:45-8:15 AM'), 'still inside the range at its last minute');
  const e = OL.estimate(stops, {}, drive, M('08:16'));
  assert.strictEqual(OL.estimateText(e.a), 'No Time in yet - was expected 7:45-8:15 AM');
  assert.ok(OL.estimateText(e.b).startsWith('Likely there '), 'a later stop whose range is ahead is unchanged');
});
test('10g. next stop: passed range after a finished job; the late warning stays', () => {
  const rows = { a: { tin: '08:00', tout: '09:00' } };   // next stop 9:13, 8:58-9:28
  assert.strictEqual(OL.estimateText(OL.estimate(stops, rows, drive, M('10:00')).b), 'No Time in yet - was expected 8:58-9:28 AM');
  const late = [stops[0], Object.assign({}, stops[1], { ws: '08:00', we: '09:00' })];
  assert.strictEqual(OL.estimateText(OL.estimate(late, rows, drive, M('10:00')).b), 'No Time in yet - was expected 8:58-9:28 AM - likely late - call the customer');
  const there = OL.estimate(stops, { a: rows.a, b: { tin: '09:20' } }, drive, M('10:00'));
  assert.strictEqual(OL.estimateText(there.b), '', 'once timed in, no arrival line');
});

/* ---------- live status ---------- */
test('stop status: not started / on site / done / late / no live status / needs close-out', () => {
  const s = { start: '08:00', end: '10:00' };
  assert.strictEqual(OL.stopStatus(s, null, M('07:00'), true).text, 'Not started');
  assert.strictEqual(OL.stopStatus(s, { tin: '10:12', tinE: true }, M('10:20'), true).text, 'On site since 10:12 AM');
  assert.strictEqual(OL.stopStatus(s, { tin: '10:12', tinE: true }, M('10:20'), true).changed, true);
  assert.strictEqual(OL.stopStatus(s, null, M('10:30'), true).sev, 'red');
  assert.strictEqual(OL.stopStatus(s, null, M('10:30'), false).text, 'no live status');
  assert.strictEqual(OL.stopStatus(s, { tin: '09:00' }, M('17:05'), true).needsClose, true);
  const c = OL.stopStatus(s, { tin: '09:00', close: { text: 'Partly - material missing', sev: 'amber', t: '11:20' } }, M('11:30'), true);
  assert.strictEqual(c.sev, 'amber'); assert.ok(c.text.startsWith('Partly'));
});

/* ---------- messages ---------- */
function job(o) {
  const m = Object.assign({
    wo: '194421', customer: 'Smith', contact: { name: 'Bob Smith', phone: '8435550101', email: 'bob@example.com' },
    site: '', siteContact: null, address: '1 Main St, Conway, SC 29526', description: 'Install shower door - $1,250.00 total',
    seawatch: false, pickup: false, callOnly: false, noEmail: false, upcoming: [], readyWhen: false, material: ''
  }, o.msg || {});
  return { msg: m, event: { status: o.status || {}, sent: o.sent || [] } };
}
const ids = r => r.offered.map(x => x.id);

test('13. GREY job: no Scheduled message; Not set yet offered; draft-waiting note inside 5 working days', () => {
  const r = OL.messages(job({ msg: { upcoming: [{ date: '2026-12-15', start: '08:00', end: '10:00', status: 'GREY' }] }, status: { word: 'GREY' } }), '2026-12-12');
  assert.ok(!ids(r).includes('conf')); assert.ok(ids(r).includes('notset'));
  assert.ok(r.notes.includes('A confirmation draft is waiting in info@ - send that draft.'));
  const far = OL.messages(job({ msg: { upcoming: [{ date: '2027-01-15', start: '08:00', end: '10:00', status: 'GREY' }] }, status: { word: 'GREY' } }), '2026-12-12');
  assert.ok(far.notes.includes('Not told yet - the confirmation goes from the system.'));
  assert.ok(!/12\/15|December|2027|January/.test(r.offered[0].body), 'never a date for a grey job');
});
test('13. LOCKED job with a matching logged confirmation offers Scheduled (exact subject, window from STATUS)', () => {
  const r = OL.messages(job({
    msg: { upcoming: [{ date: '2026-12-15', start: '08:00', end: '12:00', ws: '08:00', we: '09:30', status: 'LOCKED' }] },
    status: { word: 'LOCKED' }, sent: [{ on: '12/9/26', kind: 'conf', what: 'Tue 12/15, 8:00-9:30 AM' }]
  }), '2026-12-12');
  const c = r.offered.find(x => x.id === 'conf');
  assert.ok(c, JSON.stringify(r));
  assert.strictEqual(c.subject, 'APPOINTMENT CONFIRMATION, AGM-GLASS (WO 194421)');
  assert.ok(c.body.includes('Tuesday, December 15\n8:00 - 9:30 AM'), c.body);
  assert.ok(c.body.endsWith('AGM-Glass'));
  assert.ok(!c.body.includes('$'), 'no prices');
  assert.ok(c.text.includes('Tue 12/15, 8:00-9:30 AM'));
});
test('New time: LOCKED, told a different window -> TIME FRAME CHANGE with "Call first"', () => {
  const r = OL.messages(job({
    msg: { upcoming: [{ date: '2026-12-16', start: '10:00', end: '13:00', ws: '10:00', we: '11:30', status: 'LOCKED' }] },
    status: { word: 'LOCKED' }, sent: [{ on: '12/9/26', kind: 'conf', what: 'Tue 12/15, 8:00-9:30 AM' }]
  }), '2026-12-12');
  const t = r.offered.find(x => x.id === 'tfc');
  assert.ok(t); assert.ok(!ids(r).includes('conf'));
  assert.ok(t.subject.endsWith(' - TIME FRAME CHANGE'));
  assert.ok(t.body.startsWith('PLEASE NOTE: YOUR APPOINTMENT TIME FRAME HAS CHANGED'));
  assert.ok(t.note.startsWith('Call first'));
});
test('LOCKED by phone with no confirmation logged: no re-send', () => {
  const r = OL.messages(job({ msg: { upcoming: [{ date: '2026-12-15', start: '08:00', end: '10:00', ws: '08:00', we: '09:30', status: 'LOCKED' }] }, status: { word: 'LOCKED' } }), '2026-12-12');
  assert.deepStrictEqual(ids(r), []);
});
test('multi-day job names every day', () => {
  const r = OL.messages(job({
    msg: { upcoming: [{ date: '2026-12-15', start: '08:00', end: '12:00', ws: '08:00', we: '09:30', status: 'LOCKED' }, { date: '2026-12-16', start: '08:00', end: '12:00', ws: '08:00', we: '09:30', status: 'LOCKED' }] },
    status: { word: 'LOCKED' }, sent: [{ on: '12/9/26', kind: 'conf', what: 'Tue 12/15, 8:00-9:30 AM' }]
  }), '2026-12-12');
  const c = r.offered.find(x => x.id === 'conf');
  assert.ok(c.body.includes('Tuesday, December 15') && c.body.includes('Wednesday, December 16'));
});
test('4. contractor job: addressed to the contractor\'s contact, no homeowner, no price', () => {
  const r = OL.messages(job({
    msg: { customer: 'Boomer Custom Builders', contact: { name: 'Boomer', phone: '7048981268', email: 'boomer@example.com' }, site: 'Margate - Unit 4', description: 'Install 3 shower doors $4,200' },
    status: { word: 'GREY' }, sent: [{ on: '12/1/26', kind: 'rr', what: '' }]
  }), '2026-12-12');
  assert.strictEqual(r.to, 'Boomer <boomer@example.com>');
  r.offered.forEach(o => { assert.ok(!o.body.includes('$') && !o.body.includes('4,200'), o.id); assert.ok(!/homeowner/i.test(o.body)); });
  const rr = r.offered.find(x => x.id === 'rr');
  assert.ok(rr.body.includes('Customer: Boomer') && rr.body.includes('Location: Margate - Unit 4, 1 Main St'));
});
test('never offered: Seawatch, pickups, CALL ONLY, no email', () => {
  assert.deepStrictEqual(OL.messages(job({ msg: { seawatch: true }, status: { word: 'LOCKED' } }), '2026-12-12').offered, []);
  assert.deepStrictEqual(OL.messages(job({ msg: { pickup: true }, status: { word: 'GREY' } }), '2026-12-12').offered, []);
  const co = OL.messages(job({ msg: { callOnly: true }, status: { word: 'GREY' } }), '2026-12-12');
  assert.deepStrictEqual(co.offered, []); assert.ok(co.notes[0].startsWith('Call only'));
  assert.deepStrictEqual(OL.messages(job({ msg: { noEmail: true }, status: { word: 'GREY' } }), '2026-12-12').offered, []);
});
test('planned week (TOLD WEEK OF) and waiting on material', () => {
  const r = OL.messages(job({ msg: { upcoming: [{ date: '2026-12-16', start: '08:00', end: '10:00', status: 'TOLD', tw: '12/14' }], readyWhen: true }, status: { word: 'TOLD', week: '12/14' } }), '2026-12-12');
  const w = r.offered.find(x => x.id === 'week');
  assert.ok(w.body.startsWith('Your job is planned for the week of Monday, December 14.'));
  assert.strictEqual(w.subject, 'PLANNED WEEK, AGM-GLASS (WO 194421)');
  const mat = r.offered.find(x => x.id === 'material');
  assert.ok(mat && mat.subject === 'JOB UPDATE, AGM-GLASS (WO 194421)');
  ['B/O', 'ORDERED', 'TBD'].forEach(st => assert.ok(OL.messages(job({ msg: { material: st }, status: { word: 'GREY' } }), '2026-12-12').offered.some(x => x.id === 'material'), st));
  assert.ok(!OL.messages(job({ msg: { material: 'ship 12/3' }, status: { word: 'GREY' } }), '2026-12-12').offered.some(x => x.id === 'material'));
  assert.ok(!OL.messages(job({ msg: { readyWhen: true, material: 'ARRIVED' }, status: { word: 'GREY' } }), '2026-12-12').offered.some(x => x.id === 'material'));
});
test('every message: AGM-Glass sign-off, divider of ten hyphens, contact line, no person named', () => {
  const r = OL.messages(job({ msg: { upcoming: [{ date: '2026-12-15', start: '08:00', end: '10:00', ws: '08:00', we: '09:30', status: 'LOCKED' }], readyWhen: true },
    status: { word: 'LOCKED' }, sent: [{ on: '12/1/26', kind: 'rr' }, { on: '12/9/26', kind: 'conf', what: 'Tue 12/15, 8:00-9:30 AM' }] }), '2026-12-12');
  assert.ok(r.offered.length >= 3);
  r.offered.forEach(o => {
    assert.ok(o.body.endsWith('\nAGM-Glass'), o.id);
    assert.ok(o.body.includes('\n----------\n'), o.id);
    assert.ok(o.body.includes('843-650-2468'), o.id);
    assert.ok(!/Colby|Doris|Pam/.test(o.body), o.id);
    assert.ok(o.text.startsWith('AGM-Glass: ') && o.text.endsWith('Call 843-650-2468.'), o.id);
  });
});

test('12/12 job box: tint from the crew close-out, else the title', () => {
  assert.strictEqual(OL.outcome({ result: 'Done', text: 'Install complete' }).cls, 'done');
  assert.strictEqual(OL.outcome({ result: 'Partly', text: 'Partly - glass broke', next: 'return trip needed - glass' }).cls, 'part');
  const r = OL.outcome({ result: 'Not done', text: 'Not done - wrong size', next: 'return trip needed - remake' });
  assert.deepStrictEqual([r.cls, r.text], ['ret', 'Not done - return trip needed']);
  assert.strictEqual(OL.outcome({ result: 'Canceled', text: 'Customer canceled' }).cls, 'canc');
  assert.strictEqual(OL.outcome(null, 'Ocean Creek Resort - COMPLETED 12/7').cls, 'done');
  assert.strictEqual(OL.outcome(null, 'Smith - PARTIALLY COMPLETED 12/7').cls, 'part');
  assert.strictEqual(OL.outcome(null, 'Smith - install').cls, '');
});
test('Visits box: measure or install complete, from the first line, else the title', () => {
  const t = (line, title, ended) => OL.endedText({ id: 'a', date: '2026-12-07', cal: 'Crew', line, title: title || '194500 - Smith - COMPLETED 12/7', ended: ended || 'Completed 12/7' });
  assert.strictEqual(t('Measure - fogged IG.'), 'Measure complete 12/7');
  assert.strictEqual(t('Re-measure - shower door.'), 'Measure complete 12/7');
  assert.strictEqual(t('Return trip - re-measure the 2nd shower now that the stone is installed'), 'Measure complete 12/7');
  assert.strictEqual(t('Install (contractor) per quote, from the measure completed 11/18'), 'Install complete 12/7');
  assert.strictEqual(t('WARRANTY. Install (homeowner). Replace the mirror'), 'Install complete 12/7');
  assert.strictEqual(t('Extra help - WO 194500, install the replacement panel'), 'Install complete 12/7');
  assert.strictEqual(t('COMPLETED 12/7.', '98500 - Smith - MEASURE - COMPLETED 12/7'), 'Measure complete 12/7');
  assert.strictEqual(t('Service - put the door back', '194500 - Smith - RE-INSTALL - COMPLETED 12/7'), 'Install complete 12/7');
  assert.strictEqual(t('Install', '', 'Completed'), 'Install complete');
  // anything else keeps its words
  assert.strictEqual(t('Service call - door rollers'), 'Completed 12/7');
  assert.strictEqual(t('Check - confirm a glass size (measured 11/16)'), 'Completed 12/7');
  assert.strictEqual(t('', ' '), 'Completed 12/7');
  assert.strictEqual(t('Install', '', 'Partly completed 12/7'), 'Partly completed 12/7');
});
test('Visits box: installed on the measure visit, and extra help', () => {
  const v = { id: 'a', date: '2026-12-07', cal: 'Crew', line: 'Measure - rollers', title: '98500 - Smith - COMPLETED 12/7', ended: 'Completed 12/7' };
  const crew = (kind, date) => [{ id: 'a', date: date || '2026-12-07', close: { result: 'Done', kind } }];
  assert.strictEqual(OL.endedText(v, [v], crew('Install on measure')), 'Install complete 12/7');
  assert.strictEqual(OL.endedText(v, [v], crew('Install on measure', '2026-12-08')), 'Measure complete 12/7');
  assert.strictEqual(OL.endedText(v, [v], crew('Measure')), 'Measure complete 12/7');
  const main = { id: 'b', date: '2026-12-11', cal: 'Crew', line: 'Install - shower door', title: '194500 - Smith - COMPLETED 12/11', ended: 'Completed 12/11' };
  const help = { id: 'c', date: '2026-12-11', cal: 'Man', line: 'Extra help - the ticket line reads 3M', title: '194500 - Smith - EXTRA HELP - COMPLETED 12/11', ended: 'Completed 12/11' };
  assert.strictEqual(OL.endedText(help, [v, main, help], []), 'Install complete 12/11');
  assert.strictEqual(OL.endedText(help, [v, help], []), 'Completed 12/11');
});
test('Cancelled and rescheduled are told apart', () => {
  const v = (title, line, date) => ({ date: date || '2026-12-07', cal: 'Cancelled or Rescheduled', title: '98500 - Smith' + title, line: line || 'Measure - fogged IG' });
  const k = (title, line, visits) => OL.offKind(v(title, line), visits);
  assert.strictEqual(k(' - CANCELLED by customer 12/5'), 'Cancelled');
  assert.strictEqual(k(' - CANCELLED 12/5, will not be rescheduled'), 'Cancelled');
  assert.strictEqual(k(' - VOIDED, duplicate'), 'Cancelled');
  assert.strictEqual(k(' - MEASURE - RESCHEDULED'), 'Rescheduled');
  assert.strictEqual(k(' - NOT DONE (rescheduled)'), 'Rescheduled');
  assert.strictEqual(k(' - POSTPONED, needs parts'), 'Rescheduled');
  assert.strictEqual(k(' - MOVED to Thu 12/3'), 'Rescheduled');
  assert.strictEqual(k(' - CANCELLED, customer cancelled, rebooked 12/17'), 'Rescheduled');
  assert.strictEqual(k('', 'CANCELLED 12/7 (was the crew, 12:00 PM)'), 'Cancelled');
  assert.strictEqual(k('', 'RESCHEDULED - was Fri 12/7'), 'Rescheduled');
  // no word: a later visit of the same kind on a crew's calendar, else not known
  const later = { date: '2026-12-10', cal: 'Crew', title: '98500 - Smith', line: 'Measure - fogged IG' };
  assert.strictEqual(k('', '', [later]), 'Rescheduled');
  assert.strictEqual(k('', '', [Object.assign({}, later, { line: 'Install 1 IG' })]), '');
  assert.strictEqual(k('', '', [Object.assign({}, later, { date: '2026-12-01' })]), '');
  assert.strictEqual(k(' - ON HOLD, waiting on customer', '', [v('', '', '2026-12-20')]), '');
});
test('12/12 Customer line: confirmed green, sent yellow, not contacted red', () => {
  assert.deepStrictEqual(OL.customerLine('C', 'by phone 12/9'), { cls: 'g', text: 'Customer confirmed', how: 'by phone 12/9' });
  assert.strictEqual(OL.customerLine('S', 'emailed 12/9').cls, 'y');
  assert.strictEqual(OL.customerLine('N').cls, 'r');
  assert.strictEqual(OL.customerLine(''), null);
});
test('Confirmed note: dated, named, for the open visit only', () => {
  const j = (ev, visits) => ({ event: Object.assign({ id: 'a', cal: 'Crew', title: 'Smith - Install', date: '2026-12-29', cf: 'S', status: { word: 'LOCKED' } }, ev), job: { visits: visits || [] } });
  const n = (ev, visits) => OL.confirmNote(j(ev, visits), 'Amy', '2026-12-22');
  assert.deepStrictEqual(n({}), { text: '12/22 Amy: customer confirmed by phone for Tue 12/29' });
  assert.deepStrictEqual(n({ cf: 'N', date: '2026-12-22' }), { text: '12/22 Amy: customer confirmed by phone for Tue 12/22' });
  assert.strictEqual(n({ cf: 'C' }), null);                       // already green
  assert.strictEqual(n({ date: '2026-12-21' }), null);            // past
  assert.strictEqual(n({ cal: 'Cancelled or Rescheduled' }), null);
  assert.strictEqual(n({ title: 'Smith - COMPLETED 12/22', date: '2026-12-22' }), null);
  assert.strictEqual(n({ status: { word: 'COMPLETED' } }), null);
  // an extra help event copies its main job's color: point to the main event, or give the note when there is none
  const main = { id: 'b', cal: 'Crew 2', title: 'Smith - Install', date: '2026-12-29' };
  assert.ok(/main job's event \(Crew 2, same day\)/.test(n({ title: 'Smith - EXTRA HELP' }, [main]).hint));
  assert.ok(n({ title: 'Smith - EXTRA HELP' }, [Object.assign({}, main, { date: '2026-12-30' })]).text);
});
test('Ticket check: age in calendar days, across a month and a clock change', () => {
  assert.strictEqual(OL.ticketAge('2026-12-22', '2026-12-22'), 'today');
  assert.strictEqual(OL.ticketAge('2026-12-21', '2026-12-22'), '1 day');
  assert.strictEqual(OL.ticketAge('2026-11-20', '2026-12-22'), '32 days');
  assert.strictEqual(OL.ticketAge('2026-10-31', '2026-11-02'), '2 days');
  assert.strictEqual(OL.ticketAge('2027-03-13', '2027-03-15'), '2 days');
});
test('Ticket check: count line', () => {
  assert.strictEqual(OL.ticketCount([{ where: 'In Intake' }, { where: 'Needs Info' }, { where: 'In Intake' }]), '3 tickets not booked: 2 In Intake, 1 Needs Info');
  assert.strictEqual(OL.ticketCount([{ where: 'Needs Info' }]), '1 ticket not booked: 0 In Intake, 1 Needs Info');
});
console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
