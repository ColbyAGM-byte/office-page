// AGM Office Page - page logic with no screen work: times, live status, the arrival estimate and the
// ready-to-use messages (MESSAGES.md). Loaded by index.html and by the Node tests.
'use strict';

const OL = (function () {
  const pad = n => String(n).padStart(2, '0');
  const mins = hhmm => { const m = /^(\d{1,2}):(\d{2})/.exec(String(hhmm || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
  const hhmm = m => pad(Math.floor(((m % 1440) + 1440) % 1440 / 60)) + ':' + pad(((m % 60) + 60) % 60);
  /** "13:05" -> "1:05 PM" */
  const t12 = s => { const m = mins(s); if (m == null) return ''; const h = Math.floor(m / 60), mi = m % 60; return ((h + 11) % 12 + 1) + ':' + pad(mi) + ' ' + (h < 12 ? 'AM' : 'PM'); };
  /** "08:00","09:30" -> "8:00-9:30 AM"; "08:00","12:00" -> "8:00 AM-12:00 PM" */
  const range12 = (a, b) => {
    const A = t12(a), B = t12(b);
    if (!A || !B) return A || B;
    return A.slice(-2) === B.slice(-2) ? A.slice(0, -3) + '-' + B : A + '-' + B;
  };
  const toDate = s => { const p = String(s).split('-').map(Number); return new Date(p[0], p[1] - 1, p[2], 12); };
  const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  /** "2026-12-15" -> "Tuesday, December 15" */
  const dayLong = s => { const d = toDate(s); return DAYS[d.getDay()] + ', ' + MONTHS[d.getMonth()] + ' ' + d.getDate(); };
  /** "2026-12-15" -> "Tue 12/15" */
  const dayShort = s => { const d = toDate(s); return DAYS[d.getDay()].slice(0, 3) + ' ' + (d.getMonth() + 1) + '/' + d.getDate(); };
  /** "12/14" (no year) -> the nearest such date to today, as yyyy-MM-dd */
  const fromMD = (md, today) => {
    const m = /^(\d{1,2})\/(\d{1,2})/.exec(String(md || ''));
    if (!m) return '';
    const t = toDate(today);
    let best = '', diff = Infinity;
    [-1, 0, 1].forEach(dy => {
      const d = new Date(t.getFullYear() + dy, Number(m[1]) - 1, Number(m[2]), 12);
      const x = Math.abs(d - t);
      if (x < diff) { diff = x; best = ymd(d); }
    });
    return best;
  };
  /** Working days (Mon-Fri) from today to a day: 0 = today, 1 = next working day ... */
  const workdaysUntil = (today, day) => {
    let n = 0, d = toDate(today);
    const end = toDate(day);
    if (end <= d) return 0;
    while (d < end) { d.setDate(d.getDate() + 1); if (d.getDay() !== 0 && d.getDay() !== 6) n++; }
    return n;
  };
  const dur = m => m == null ? '' : (m >= 60 ? Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + (m % 60) + ' m' : '') : m + ' m');

  /* ---------- live status on a stop card (brief: Live crew status 1; From the crew app 4) ---------- */

  /**
   * stop: {start, end, ws, we}, row: crew app row or undefined, now: minutes, live: crew on the app.
   * -> {text, sev: ''|'amber'|'red', changed, needsClose, late}
   */
  function stopStatus(stop, row, now, live) {
    if (!live) return { text: 'no live status', sev: '' };
    const winEnd = mins(stop.we || stop.end);
    if (row && row.close) {
      const c = row.close;
      return { text: (c.door || c.text) + (c.t ? ' ' + t12(c.t) : ''), sev: c.sev || '', changed: !!(row.tinE || row.toutE), close: c };
    }
    if (row && row.tout) return { text: 'Done ' + t12(row.tout), sev: '', changed: !!row.toutE, needsClose: now >= 17 * 60 };
    if (row && row.tin) return { text: 'On site since ' + t12(row.tin), sev: '', changed: !!row.tinE, needsClose: now >= 17 * 60 };
    if (winEnd != null && now > winEnd) return { text: 'Late - window ended, no Time in', sev: 'red', late: true };
    return { text: 'Not started', sev: '' };
  }

  /* ---------- arrival estimate (brief: Live crew status 2; Final review 10) ---------- */

  const jobLen = s => {
    if (s.est != null && !(s.estDays)) return s.est;
    const a = mins(s.start), b = mins(s.end);
    return a != null && b != null && b > a ? b - a : 60;
  };

  /**
   * stops: one column's job stops in order [{id, start, end, ws, we, est, estDays, day, address, customer}]
   * rows: {eventId: crew app row}, drive: {'addrA→addrB': {min, guessed}}, now: minutes since midnight.
   * -> {eventId: {lo, hi, after, drive, guessed, early, late, passed, notStarted, over}}  (over is on the current stop)
   */
  function estimate(stops, rows, drive, now) {
    const out = {};
    let cur = -1;
    stops.forEach((s, i) => { const r = rows[s.id]; if (r && (r.tin || r.tout || r.close)) cur = i; });
    let finish = null, prev = null;
    if (cur >= 0) {
      const s = stops[cur], r = rows[s.id] || {};
      prev = s;
      if (r.tout) finish = mins(r.tout);
      else if (r.close && r.close.t && !r.tin) finish = mins(r.close.t);
      else if (r.tin) {
        finish = mins(r.tin) + jobLen(s);
        if (now > finish) { finish = now + 15; out[s.id] = { over: true }; }   // "running over the estimate"
      } else finish = now;
    }
    let k = 0;
    for (let i = cur + 1; i < stops.length; i++) {
      const s = stops[i];
      const r = rows[s.id];
      if (r && (r.tin || r.tout || r.close)) continue;
      const wS = mins(s.ws || s.start), wE = mins(s.we || s.end);
      const e = { after: '', drive: null, guessed: false };
      let arr;
      if (prev === null) { arr = wS; e.notStarted = true; }                 // no Time in yet today: the window start
      else if (s.day && s.day > 1 && cur < 0) { arr = wS; }                   // a multi-day job's later day starts at the window
      else {
        const d = drive[(prev.address || '') + '→' + (s.address || '')];
        e.drive = d ? d.min : 20;
        e.guessed = !d || !!d.guessed;
        e.after = prev.customer || '';
        arr = finish + e.drive + 5;                                           // + 5 minutes to load up
      }
      k++;
      const spread = k === 1 ? 15 : 30;
      e.lo = arr - spread; e.hi = arr + spread; e.at = arr;
      if (now > e.hi) e.passed = true;                                        // the whole range is behind us and still no Time in
      if (wS != null && arr < wS) e.early = true;
      else if (wE != null && arr > wE) e.late = true;
      e.win = [s.ws || s.start, s.we || s.end];
      out[s.id] = Object.assign(out[s.id] || {}, e);
      finish = arr + jobLen(s);   // later stops chain the same way (lunch is not modelled - the range covers it)
      prev = s;
    }
    return out;
  }

  /** The card's estimate line. */
  function estimateText(e) {
    if (!e || e.lo == null) return '';
    if (e.passed) return 'No Time in yet - was expected ' + range12(hhmm(e.lo), hhmm(e.hi)) + (e.late ? ' - likely late - call the customer' : '');
    let t = 'Likely there ' + range12(hhmm(e.lo), hhmm(e.hi));
    if (e.notStarted) t += ' (not started yet)';
    else if (e.after) t += ' (after ' + e.after + ', ' + e.drive + ' min drive' + (e.guessed ? ' - drive time guessed' : '') + ')';
    if (e.early) t += ' - within window - crew may be early (window ' + range12(e.win[0], e.win[1]) + ')';
    if (e.late) t += ' - likely late - call the customer';
    return t;
  }

  /* ---------- ready-to-use messages (MESSAGES.md - Copy only in Phase 1) ---------- */

  const CONTACT = 'Reply to this email or call us at 843-650-2468.';
  const ASK = 'Need to reschedule, or have a question? Reply to this email or call us at 843-650-2468.';
  const DIV = '----------';
  const subj = (phrase, wo) => phrase + ', AGM-GLASS (WO ' + wo + ')';
  const noPrice = s => String(s || '').replace(/\$\s?[\d,]+(\.\d{1,2})?/g, '').replace(/\s{2,}/g, ' ').trim();
  const join = parts => parts.filter(p => p != null).join('\n');

  function where(m) {
    const out = [];
    if (m.site) out.push(m.site);
    if (m.address) out.push(m.address);
    return out;
  }
  function siteAccess(m) {
    if (!m.siteContact || !(m.siteContact.name || m.siteContact.phone)) return null;
    const sc = m.siteContact;
    return ['', 'SITE ACCESS', [sc.name, phoneFmt(sc.phone)].filter(Boolean).join(', ')];
  }
  const phoneFmt = d => /^\d{10}$/.test(String(d || '')) ? d.slice(0, 3) + '-' + d.slice(3, 6) + '-' + d.slice(6) : (d || '');
  function windowsBlock(days) {
    const out = [];
    days.forEach((v, i) => { if (i) out.push(''); out.push(dayLong(v.date)); out.push(range12(v.ws || v.start, v.we || v.end).replace('-', ' - ')); });
    return out;
  }
  const place = m => m.site || String(m.address || '').split(',')[0];

  function bodyConfirmation(m, days, firstLine) {
    return join([
      firstLine || null, firstLine ? '' : null,
      'Your appointment is confirmed.', '',
      'ARRIVAL WINDOW'].concat(windowsBlock(days)).concat([
      '', 'Your technician will call when they are on the way, usually about 30 minutes out.', '', DIV, '',
      'WHERE'].concat(where(m)).concat(siteAccess(m) || []).concat([
      '', 'WHAT WE ARE DOING', noPrice(m.description), '',
      'BEFORE WE ARRIVE', 'Please clear a path to the work area.', '', DIV, '', ASK, '', 'AGM-Glass'])));
  }

  /**
   * Which messages to offer for a job, with subject, body and text version.
   * job: the script's job_ answer (msg, event.status, event.sent). today: 'yyyy-MM-dd'.
   * -> {to, offered: [{id, name, subject, body, text, note}], notes: [..]}
   */
  function messages(job, today) {
    const m = job.msg || {};
    const st = (job.event && job.event.status) || {};
    const sent = (job.event && job.event.sent) || [];
    const notes = [];
    if (m.seawatch) notes.push('Seawatch - no customer emails (Colby deals with Eileen and John directly).');
    if (m.pickup) notes.push('Pickup - no customer emails.');
    if (m.callOnly) notes.push('Call only (NO EMAIL - CALL ONLY).');
    if (!m.callOnly && m.noEmail) notes.push('No email on the ticket - call instead.');
    if (notes.length) return { to: '', offered: [], notes: notes };

    const to = [m.contact.name, m.contact.email ? '<' + m.contact.email + '>' : ''].filter(Boolean).join(' ');
    const wo = m.wo;
    const offered = [];
    const up = (m.upcoming || []).slice().sort((a, b) => a.date < b.date ? -1 : 1);
    const word = (up[0] && up[0].status) || st.word || '';
    const tail = ' Questions? Call 843-650-2468.';

    // 1. Request received - re-send (only when one was sent)
    if (sent.some(x => x.kind === 'rr')) {
      offered.push({
        id: 'rr', name: 'Request received (re-send)', subject: subj('REQUEST RECEIVED', wo),
        body: join(['We have your request, and your job is in our system.', '', 'WHAT WE HAVE',
          m.contact.name ? 'Customer: ' + m.contact.name : null, m.contact.phone ? 'Phone: ' + phoneFmt(m.contact.phone) : null,
          m.contact.email ? 'Email: ' + m.contact.email : null,
          where(m).length ? 'Location: ' + where(m).join(', ') : null, m.description ? 'Job: ' + noPrice(m.description) : null]
          .concat(siteAccess(m) || []).concat(['', DIV, '', 'WHAT HAPPENS NEXT',
            'We are working on your date. You will get a second email with your scheduled date and arrival window once it is set. If your job needs material ordered, your date is set once that material is on its way to us.',
            '', DIV, '', 'Please review the details above. If anything is incorrect, ' + CONTACT.charAt(0).toLowerCase() + CONTACT.slice(1), '', 'AGM-Glass'])),
        text: 'AGM-Glass: we have your request (WO ' + wo + ') and your job is in our system.' + tail
      });
    }

    // 2. Not set yet: GREY with no date told (never a date, week or range)
    if (word === 'GREY' || (!word && !up.length)) {
      offered.push({
        id: 'notset', name: 'Not set yet', subject: subj('JOB UPDATE', wo),
        body: join(['Your job is in our system and we are working on your date.', '',
          'You will get an email with your scheduled date and arrival window once it is set.', '', DIV, '', 'WHERE'].concat(where(m))
          .concat(['', 'WHAT WE ARE DOING', noPrice(m.description), '', DIV, '', ASK, '', 'AGM-Glass'])),
        text: 'AGM-Glass: your job (WO ' + wo + ') is in our system and we are working on your date. We will email your scheduled date and arrival window once it is set.' + tail
      });
      const next = up[0];
      if (next) {
        notes.push(workdaysUntil(today, next.date) <= 5
          ? 'A confirmation draft is waiting in info@ - send that draft.'
          : 'Not told yet - the confirmation goes from the system.');
      }
    }

    // 3. Planned week - repeats what they were told (TOLD WEEK OF only)
    if (word === 'TOLD') {
      const wk = fromMD((up[0] && up[0].tw) || st.week, today);
      if (wk) offered.push({
        id: 'week', name: 'Planned week', subject: subj('PLANNED WEEK', wo),
        body: join(['Your job is planned for the week of ' + dayLong(wk) + '.', '', 'We will email you the exact day and arrival window about a week ahead.',
          '', DIV, '', 'WHERE'].concat(where(m)).concat(['', 'WHAT WE ARE DOING', noPrice(m.description), '', DIV, '',
          'ANY DAYS THAT WON\'T WORK?', 'If there are days that week when we can\'t get in, reply to this email and let us know. We\'ll plan around them.', '',
          ASK, '', 'AGM-Glass'])),
        text: 'AGM-Glass: your job is planned for the week of ' + dayShort(wk) + '. We will email the exact day and arrival window about a week ahead.' + tail
      });
    }

    // 4 / 5. LOCKED: Scheduled (re-send) when the logged confirmation matches; New time when it does not
    if (word === 'LOCKED') {
      const days = up.filter(v => v.status === 'LOCKED');
      const conf = sent.filter(x => x.kind === 'conf' || x.kind === 'tfc').pop();
      const cur = days[0];
      const curText = cur ? dayShort(cur.date) + ', ' + range12(cur.ws || cur.start, cur.we || cur.end) : '';
      const same = conf && cur && norm(conf.what) === norm(curText);
      const where1 = place(m);
      const winTxt = days.map(v => dayShort(v.date) + ', ' + range12(v.ws || v.start, v.we || v.end)).join(' and ');
      if (!days.length) notes.push('No upcoming visit found for this job.');
      else if (!conf) notes.push('LOCKED, but no confirmation email is logged (told by phone?) - no re-send offered.');
      else if (same) offered.push({
        id: 'conf', name: 'Scheduled (confirmation re-send)', subject: subj('APPOINTMENT CONFIRMATION', wo), body: bodyConfirmation(m, days),
        text: 'AGM-Glass: your appointment is confirmed for ' + winTxt + (where1 ? ' at ' + where1 : '') + '.' + tail,
        note: days.some(v => !v.ws) ? 'Window read from the event (no window on the STATUS line) - check it.' : ''
      });
      else offered.push({
        id: 'tfc', name: 'New time', subject: subj('APPOINTMENT CONFIRMATION', wo) + ' - TIME FRAME CHANGE',
        body: bodyConfirmation(m, days, 'PLEASE NOTE: YOUR APPOINTMENT TIME FRAME HAS CHANGED FROM WHAT WAS PREVIOUSLY COMMUNICATED.'),
        text: 'AGM-Glass: your appointment time frame has changed - it is now ' + winTxt + (where1 ? ' at ' + where1 : '') + '.' + tail,
        note: 'Call first (E3: CALL TODAY, then the email). The customer was told ' + conf.what + '.'
      });
    }

    // 6. Waiting on material (never a ship date, supplier or order number)
    if ((m.readyWhen || ['TBD', 'B/O', 'ORDERED'].indexOf(m.material) >= 0) && m.material !== 'ARRIVED' && word !== 'COMPLETED') {   // not shipped (Shipping notes)
      offered.push({
        id: 'material', name: 'Waiting on material', subject: subj('JOB UPDATE', wo),
        body: join(['Your job is waiting on material we ordered for it.', '',
          'We will set your date once that material is on its way to us, and you will get an email with your scheduled date and arrival window.',
          '', DIV, '', 'WHERE'].concat(where(m)).concat(['', 'WHAT WE ARE DOING', noPrice(m.description), '', DIV, '', ASK, '', 'AGM-Glass'])),
        text: 'AGM-Glass: your job (WO ' + wo + ') is waiting on material we ordered. We will set your date once it is on its way to us.' + tail
      });
    }
    // missing fields: the whole line is left out (an empty WHAT WE ARE DOING keeps its header only when there is text)
    offered.forEach(o => { o.body = o.body.replace(/\nWHAT WE ARE DOING\n\n/g, '\n').replace(/\nWHERE\n\n/g, '\n').replace(/\n{3,}/g, '\n\n'); });
    return { to: to, offered: offered, notes: notes };
  }
  /** Not set yet for an unbooked ticket (only the number is known; missing lines are left out). */
  function ticketNotSet(n) {
    return {
      id: 'notset', name: 'Not set yet', subject: subj('JOB UPDATE', n),
      body: join(['Your job is in our system and we are working on your date.', '',
        'You will get an email with your scheduled date and arrival window once it is set.', '', DIV, '', ASK, '', 'AGM-Glass']),
      text: 'AGM-Glass: your job (WO ' + n + ') is in our system and we are working on your date. We will email your scheduled date and arrival window once it is set. Questions? Call 843-650-2468.'
    };
  }
  /* ---------- Ticket check ---------- */
  /** How long a ticket has waited, in calendar days: "today", "1 day", "31 days". */
  const ticketAge = (day, today) => {
    const n = Math.max(0, Math.round((toDate(today) - toDate(day)) / 864e5));
    return n === 0 ? 'today' : n + (n === 1 ? ' day' : ' days');
  };
  /** "3 tickets not booked: 2 In Intake, 1 Needs Info" */
  const ticketCount = list => {
    const by = w => list.filter(t => t.where === w).length;
    return list.length + (list.length === 1 ? ' ticket' : ' tickets') + ' not booked: ' + by('In Intake') + ' In Intake, ' + by('Needs Info') + ' Needs Info';
  };

  /** "Thu 12/10, 8:00-9:30 AM" and "Thu 12/10, 8:00 - 9:30 AM" compare equal. */
  const norm = s => String(s || '').toUpperCase().replace(/\s+/g, '').replace(/[–]/g, '-').replace(/:00/g, '');

  /* ---------- job box colors (Colby 12/12) ----------
     Tint of the whole box = what the crew did (the crew app's close-out, as the crew app colors it).
     The Customer line inside = whether the customer knows this visit's date. Words always shown, never color alone. */
  const OUTCOME = { Done: 'done', Partly: 'part', 'Not done': 'ret', Canceled: 'canc' };
  /** {cls: 'done'|'part'|'ret'|'canc'|'', text} from a close-out, else from the title ("COMPLETED 12/7"). */
  function outcome(close, title) {
    if (close && OUTCOME[close.result]) {
      const text = close.result === 'Not done' ? 'Not done - return trip needed' + (close.next && !/^return trip/i.test(close.next) ? ' - ' + close.next : '')
        : (close.text || close.result) + (close.result === 'Partly' && close.next ? ' - ' + close.next : '');
      return { cls: OUTCOME[close.result], text: text };
    }
    const t = String(title || '');
    if (/PARTIALLY COMPLETED/i.test(t)) return { cls: 'part', text: 'Partly completed' };
    if (/\bCOMPLETED\b/i.test(t)) return { cls: 'done', text: 'Completed' };
    return { cls: '', text: '' };
  }
  /**
   * What kind of visit it was: 'Measure', 'Install' or '' (a service call, repair, delivery...), from the first line of
   * the job details ("Measure - fogged IG", "WARRANTY. Install (homeowner)"), else the title ("- RE-MEASURE -").
   */
  function visitKind(v) {
    const line = String(v.line || '').replace(/^((return trip|warranty|call-?back|extra help)\b[\s\-.:]*)+(WO \d+[\s,\-]*)?/i, '');
    const m = /^(re-?)?(measure|install)\b/i.exec(line) || /\b(re-?)?(measure|install)\b/i.exec(String(v.title || ''));
    return !m ? '' : /^m/i.test(m[2]) ? 'Measure' : 'Install';
  }
  /**
   * "Completed 12/7" -> "Measure complete 12/7" / "Install complete 12/7". The crew app's "Install complete" on a measure
   * visit wins. An EXTRA HELP visit that doesn't say goes by the main visit that day. Any other visit keeps "Completed".
   */
  function endedText(v, visits, crew) {
    const ended = String(v.ended || '');
    if (!/^Completed\b/i.test(ended)) return ended;
    const onMeasure = (crew || []).some(c => c.id === v.id && c.date === v.date && c.close && c.close.result === 'Done' && c.close.kind === 'Install on measure');
    let kind = onMeasure ? 'Install' : visitKind(v);
    if (!kind && /\bEXTRA HELP\b/i.test(v.title)) {
      kind = (visits || []).filter(x => x.date === v.date && !/\bEXTRA HELP\b/i.test(x.title) && !/^Cancell?ed/i.test(x.cal)).map(visitKind).filter(String)[0] || '';
    }
    return kind ? ended.replace(/^Completed/i, kind + ' complete') : ended;
  }
  /**
   * A visit on the Cancelled or Rescheduled calendar: 'Cancelled', 'Rescheduled' or '' (can't tell). Read from the title
   * ("- CANCELLED by customer", "- POSTPONED, needs parts"), else a first line that starts with such a word. A new date
   * wins: "CANCELLED, rebooked 11/17" is Rescheduled. No word at all: Rescheduled when the same kind of visit is on a
   * crew's calendar later.
   */
  function offKind(v, visits) {
    const read = s => {
      s = String(s || '').replace(/\bnot\s+(be\s+)?(reschedul|rebook)\w*/gi, '');   // "will not be rescheduled"
      return /\b(reschedul|rebook|postpone)\w*|\bmoved\b/i.test(s) ? 'Rescheduled' : /\b(cancel|void)\w*/i.test(s) ? 'Cancelled' : '';
    };
    const line = String(v.line || '');
    return read(v.title) || (/^(cancel|reschedul|postpone|moved|void)/i.test(line) ? read(line) : '') ||
      ((visits || []).some(x => x.date > v.date && !/^Cancell?ed/i.test(x.cal) && visitKind(x) === visitKind(v)) ? 'Rescheduled' : '');
  }
  /** Customer line for a visit today or ahead: C confirmed (green), S sent / told - no reply (yellow), N not contacted (red). */
  function customerLine(cf, how) {
    if (cf === 'C') return { cls: 'g', text: 'Customer confirmed', how: how || '' };
    if (cf === 'S') return { cls: 'y', text: 'Sent - no reply yet', how: how || '' };
    if (cf === 'N') return { cls: 'r', text: 'Not contacted yet', how: '' };
    return null;
  }

  /**
   * The note to paste into the open event when the customer calls and confirms: "12/22 Amy: customer confirmed by phone
   * for Tue 12/29". It is worded for the Customer line's green rule (customerState in the script): written date first,
   * the word "confirmed", then the visit's date, so it stops counting if the job is moved.
   * j: the open job, user: who is signed in, today: yyyy-MM-dd. -> {text}, {hint} when the note belongs in another
   * event, or null when none is needed (past, cancelled, completed or already confirmed).
   */
  function confirmNote(j, user, today) {
    const ev = j.event || {}, visits = (j.job || {}).visits || [];
    if (!ev.date || ev.date < today || !['S', 'N'].includes(ev.cf) || /^Cancell?ed/i.test(ev.cal) ||
      (ev.status || {}).word === 'COMPLETED' || outcome(null, ev.title).cls) return null;
    // an EXTRA HELP event shows its main job's color, so a note in it would change nothing
    const extra = t => /\bEXTRA HELP\b/i.test(t || '');
    if (extra(ev.title)) {
      const main = visits.find(v => v.date === ev.date && v.id !== ev.id && !extra(v.title) && !/^Cancell?ed/i.test(v.cal));
      if (main) return { hint: 'This is an extra help event. If the customer confirms, the note goes in the main job\'s event (' + main.cal + ', same day).' };
    }
    const md = s => dayShort(s).split(' ')[1];
    return { text: md(today) + ' ' + (user || 'Office') + ': customer confirmed by phone for ' + dayShort(ev.date) };
  }

  return { outcome, confirmNote, visitKind, endedText, offKind, customerLine, mins, hhmm, t12, range12, dayLong, dayShort, fromMD, workdaysUntil, dur, ymd, toDate, stopStatus, estimate, estimateText, messages, ticketNotSet, ticketAge, ticketCount, jobLen, phoneFmt };
})();

if (typeof module !== 'undefined') module.exports = OL;
