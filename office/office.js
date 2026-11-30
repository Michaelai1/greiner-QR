/* Choice Safety office dashboard. Same look, sections and clicks as Peine's office page.
 * Sign in: the Greiner office code (cs_portal_login, slug greiner), swapped at once for a 12 hour Choice ticket
 * (cs_choice_office_ticket). The swap ends the Greiner sign in on the server, and only the ticket is kept, in this
 * tab only (sessionStorage). Overview reads cs_choice_office; Toolbox Talks, History, Training and Documents read
 * cs_choice_office_tabs and change things only through cs_choice_office_* calls. Every call checks the ticket and the
 * Choice viewer list again, and only Choice rows are ever read or written. No phone numbers, emails, codes, links or
 * text bodies are ever shown, and nothing on this page sends a text or changes a talk link. */
(function () {
  'use strict';
  var CFG = window.CHOICE_OFFICE_CONFIG || {};
  var TZ = 'America/Indiana/Indianapolis';
  var SKEY = 'choice.office.ticket';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var SECTIONS = [['overview', 'Overview'], ['talks', 'Toolbox Talks'], ['history', 'History'],
                  ['training', 'Training'], ['documents', 'Documents']];
  var S = { data: null, loading: null };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmt(v, opts) {
    if (!v) return '';
    var d = new Date(v); if (isNaN(d)) return '';
    return d.toLocaleString('en-US', Object.assign({ timeZone: TZ }, opts));
  }
  /* A plain date (week_start, planned_week, issued, expires) has no time: it is shown as that calendar date.
     A timestamp is always shown as the Indianapolis date and time it happened. */
  function day(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
    if (!m) return '';
    return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12)).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });
  }
  function dayTs(v) { return fmt(v, { month: 'short', day: 'numeric', year: 'numeric' }); }
  function when(v) { return fmt(v, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); }
  function size(n) {
    if (n == null) return '';
    n = Number(n); if (n < 1024) return n + ' B';
    if (n < 1048576) return Math.round(n / 1024) + ' KB';
    return (n / 1048576).toFixed(1) + ' MB';
  }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }

  /* ---------------------------------------------------------------- helpers (Peine's names) */
  function head(title, note, right) {
    return '<div class="pg-hd"><div><h2>' + esc(title) + '</h2>' + (note ? '<p>' + esc(note) + '</p>' : '') +
      '</div>' + (right || '') + '</div>';
  }
  function kpi(n, label, sub, cls, wide) {
    return '<div class="kpi' + (wide ? ' wide' : '') + '"><div class="l">' + esc(label) + '</div><div class="n">' + esc(String(n)) + '</div>' +
      '<div class="s ' + (cls || '') + '">' + esc(sub || '') + '</div></div>';
  }
  function pill(cls, txt) { return '<span class="pill ' + cls + '">' + esc(txt) + '</span>'; }
  function table(cols, rows, emptyMsg, cls) {
    if (!rows.length) return '<div class="empty">' + esc(emptyMsg) + '</div>';
    return '<div class="tw"><table' + (cls ? ' class="' + cls + '"' : '') + '><thead><tr>' +
      cols.map(function (c) { return '<th' + (c.r ? ' class="r"' : '') + '>' + esc(c.t) + '</th>'; }).join('') +
      '</tr></thead><tbody>' + rows.join('') + '</tbody></table></div>';
  }
  function panel(title, sub, body, flush) {
    return '<div class="panel"><div class="panel-hd"><div><h3>' + esc(title) + '</h3>' +
      (sub ? '<div class="sub">' + esc(sub) + '</div>' : '') + '</div></div>' +
      '<div class="panel-bd' + (flush ? ' flush' : '') + '">' + body + '</div></div>';
  }
  function td(label, html, cls) { return '<td data-l="' + esc(label) + '"' + (cls ? ' class="' + cls + '"' : '') + '>' + html + '</td>'; }
  function paint(html) { $('#main').innerHTML = html; }
  function closeDrawer() { $$('.scrim,.drawer').forEach(function (e) { e.remove(); }); }
  function drawer(title, sub, body) {
    closeDrawer();
    var scrim = document.createElement('div'); scrim.className = 'scrim'; scrim.onclick = closeDrawer;
    var dr = document.createElement('div'); dr.className = 'drawer';
    dr.innerHTML = '<div class="drawer-hd"><div><h3>' + esc(title) + '</h3>' +
      (sub ? '<div class="small muted" style="margin-top:.2rem">' + esc(sub) + '</div>' : '') +
      '</div><button class="x" aria-label="Close">&times;</button></div><div class="drawer-bd">' + body + '</div>';
    dr.querySelector('.x').onclick = closeDrawer;
    document.body.appendChild(scrim); document.body.appendChild(dr);
  }

  /* ---------------------------------------------------------------- the data */
  function rpc(fn, body) {
    return fetch(CFG.url + '/rest/v1/rpc/' + fn, {
      method: 'POST',
      headers: { apikey: CFG.anonKey, 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {})
    }).then(function (r) {
      return r.json().catch(function () { return null; }).then(function (j) {
        if (!r.ok) { var e = new Error((j && j.message) || 'Request failed'); e.refused = /^(invalid token|invalid ticket|insufficient scope|not allowed)$/.test(e.message); throw e; }
        return j;
      });
    });
  }
  function getSession() {
    try {
      var s = JSON.parse(sessionStorage.getItem(SKEY) || 'null');
      if (!s || !s.ticket) return null;
      if (s.expires_at && new Date(s.expires_at) <= new Date()) { sessionStorage.removeItem(SKEY); return null; }
      return s;
    } catch (e) { return null; }
  }
  function load(force) {
    if (S.data && !force) return Promise.resolve(S.data);
    if (S.loading) return S.loading;
    var s = getSession();
    if (!s) return Promise.reject(Object.assign(new Error('signed out'), { refused: true }));
    S.loading = rpc('cs_choice_office', { p_ticket: s.ticket }).then(function (d) {
      if (!d || !d.ok) throw new Error('unavailable');
      S.data = d; S.loadedAt = Date.now(); return d;
    }).then(function (d) { S.loading = null; return d; }, function (e) { S.loading = null; throw e; });
    return S.loading;
  }
  function weeks(d) { return d.weeks || []; }
  function leaders(w) { return (w.links || []).filter(function (l) { return l.role !== 'observer'; }); }
  /* Every supervisor record of a week, earliest first. A week can have more than one (two supervisors each record
     their own crew), so the crew list is all of them together, each name once. */
  function records(w) {
    return leaders(w).filter(function (l) { return l.recorded_at; })
      .sort(function (a, b) { return new Date(a.recorded_at) - new Date(b.recorded_at); });
  }
  function recordOf(w) { return records(w)[0] || null; }
  function crewOf(w) {
    var seen = {}, out = [];
    records(w).forEach(function (r) {
      (r.attendees || []).forEach(function (n) {
        var k = String(n).trim().toLowerCase();
        if (k && !seen[k]) { seen[k] = 1; out.push(String(n).trim()); }
      });
    });
    return out.sort(function (a, b) { return a.localeCompare(b); });
  }
  function crewCount(w) { return crewOf(w).length; }
  function recordedBy(w) {
    var seen = {}, out = [];
    records(w).forEach(function (r) { var n = r.presenter || r.name; if (n && !seen[n]) { seen[n] = 1; out.push(n); } });
    return out.join(', ');
  }
  function thisWeek(d) { return weeks(d).filter(function (w) { return w.week_start === d.current_week; })[0] || null; }
  /* Only weeks before the current calendar week can be missed: the week in progress never counts against anyone. */
  function past(d) { var cal = d.calendar_week || d.current_week; return weeks(d).filter(function (w) { return w.week_start < cal; }); }
  function isOpenWeek(d, w) { var cal = d.calendar_week || d.current_week; return w.week_start >= cal; }
  /* A record made 7 or more days after its week started counts, but is labelled late (Nov 9 was recorded on Nov 16). */
  function isLate(w, r) { return !!(r && r.recorded_at && (new Date(r.recorded_at) - new Date(w.week_start + 'T00:00:00')) >= 7 * 864e5); }
  function weekPill(d, w, r) {
    if (r) return isLate(w, r) ? pill('p-warn', 'Recorded late') : pill('p-ok', 'Recorded');
    if (!isOpenWeek(d, w)) return pill('p-bad', 'Not recorded');
    var now = w.week_start === d.current_week || w.week_start === (d.calendar_week || d.current_week);
    return pill('p-info', now ? 'This week' : 'Coming up');
  }
  function textStatus(t) {
    if (!t) return pill('p-grey', 'No text');
    if (t.status === 'sent') return pill('p-ok', 'Sent ' + when(t.sent_at || t.send_at));
    if (t.status === 'scheduled') return pill('p-info', 'Goes ' + when(t.send_at));
    if (t.status === 'held') return pill('p-warn', 'Not released yet');
    if (t.status === 'cancelled') return pill('p-grey', t.kind === 'reminder' ? 'Not needed' : 'Cancelled');
    if (t.status === 'failed') return pill('p-bad', 'Did not send');
    if (t.status === 'sending') return pill('p-info', 'Sending now');
    return pill('p-grey', t.status);
  }
  function firstText(l, kind) { return (l.texts || []).filter(function (t) { return t.kind === kind; })[0] || null; }
  function roleName(l) { return l.role === 'observer' ? 'View only copy' : 'Supervisor'; }
  function fmtName(f) { return f === 'video' ? 'Video' : f === 'doc' ? 'Document' : f === 'guided' ? 'Guided' : (f || ''); }

  /* ---------------------------------------------------------------- Overview */
  function pgOverview(d) {
    /* Laid out like Peine's Overview (Michael, Nov 29): numbers, Delivery, this week, schedule. No warning banners. */
    var tw = thisWeek(d), all = weeks(d), crew = d.crew || [];
    var lead = tw ? leaders(tw) : [], views = tw ? (tw.links || []).filter(function (l) { return l.role === 'observer'; }) : [];
    var done = lead.filter(function (l) { return l.recorded_at; }).length;
    var twRec = tw ? recordOf(tw) : null;
    var opened = tw ? (tw.links || []).filter(function (l) { return l.opened_at; }).length : 0;
    var html = head('Overview', 'Week of ' + day(d.current_week) + '. All times Indianapolis.');
    html += '<div class="cards">' +
      kpi(tw ? tw.title : 'Not scheduled', 'this week’s talk', tw ? 'Format: ' + fmtName(tw.format) : 'No talk set for this week', 'c-grey', true) +
      kpi(lead.length, 'assigned', plural(lead.length, 'supervisor') + (views.length ? ' + ' + views.length + ' view only' : ''), 'c-grey') +
      kpi(twRec ? 1 : 0, 'completed', twRec ? 'recorded by ' + recordedBy(tw) + ', ' + plural(crewCount(tw), 'person', 'people') : 'a supervisor records it for the crew', 'c-grey') +
      kpi(twRec ? 0 : lead.length, 'outstanding', twRec ? 'done for this week' : 'of ' + lead.length + ' assigned', 'c-grey') +
      '</div>';

    /* Delivery, read from this week's texts and the last week that went out. */
    function talkTexts(w) { return (w.links || []).map(function (l) { return firstText(l, 'talk'); }).filter(Boolean); }
    function remTexts(w) { return (w.links || []).map(function (l) { return firstText(l, 'reminder'); }).filter(Boolean); }
    function timeOf(v) { return fmt(v, { hour: 'numeric', minute: '2-digit' }); }
    var twTalk = tw ? talkTexts(tw) : [], twRem = tw ? remTexts(tw) : [];
    var live = twTalk.some(function (t) { return t.status === 'scheduled' || t.status === 'sent' || t.status === 'sending'; });
    var nextT = null, nextW = null, lastW = null, lastSent = [];
    all.forEach(function (w) {
      talkTexts(w).forEach(function (t) {
        if (t.status === 'scheduled' && (!nextT || new Date(t.send_at) < new Date(nextT.send_at))) { nextT = t; nextW = w; }
      });
      var sent = talkTexts(w).filter(function (t) { return t.status === 'sent'; });
      if (sent.length && (!lastW || w.week_start > lastW.week_start)) { lastW = w; lastSent = sent; }
    });
    var firstSent = lastSent.slice().sort(function (x, y) { return new Date(x.sent_at || x.send_at) - new Date(y.sent_at || y.send_at); })[0];
    function kv(k, v) { return '<div class="kv"><span class="k">' + esc(k) + '</span><span class="v">' + v + '</span></div>'; }
    var dl = kv('Employee delivery', tw ? (live ? 'On' : 'Not released yet') : 'No talk this week') +
      kv('Weekly schedule', twTalk[0] ? 'Mondays, ' + esc(timeOf(twTalk[0].send_at)) : 'Mondays') +
      kv('Current Toolbox Talk', tw ? esc(tw.title) : '—') +
      kv('Active recipients', String((tw && tw.links || []).length)) +
      kv('Reminders', twRem[0] ? esc(timeOf(twRem[0].send_at)) + ' if nobody has recorded it' : 'Off') +
      kv('Next scheduled delivery', nextT ? esc(when(nextT.send_at) + ' · ' + nextW.title) : 'Nothing scheduled') +
      kv('Last delivery', lastW ? esc(when(firstSent.sent_at || firstSent.send_at) + ' · ' + lastSent.length + ' sent') : 'None yet');
    html += panel('Delivery', 'Read from the database. Supervisors get the talk by text and record it for their crew.', dl);

    html += '<div class="cards">' +
      kpi(crew.length, 'crew members', 'on the Choice roster', 'c-grey') +
      kpi(lead.length, 'supervisors', 'record the talk for the crew', 'c-grey') +
      kpi(views.length, 'view only', 'get a copy of the talk', 'c-grey') +
      kpi((d.documents || []).length, 'current documents', 'Toolbox Talk uploads', 'c-grey') +
      '</div>';

    var rows = (tw ? tw.links || [] : []).map(function (l) {
      var st = l.role === 'observer' ? (l.opened_at ? 'Opened' : 'Not opened') : l.recorded_at ? 'Recorded' : l.opened_at ? 'Opened' : 'Not opened';
      return '<tr>' + td('Person', '<span class="t-main">' + esc(l.name) + '</span>') + td('Role', esc(roleName(l))) +
        td('Status', pill(st === 'Recorded' ? 'p-ok' : 'p-grey', st)) + td('Opened', l.opened_at ? esc(when(l.opened_at)) : '—') + '</tr>';
    });
    html += panel('This week', opened + ' opened · ' + (twRec ? 1 : 0) + ' recorded',
      table([{ t: 'Person' }, { t: 'Role' }, { t: 'Status' }, { t: 'Opened' }], rows, 'No talk has gone out this week yet.', 'hist') +
      (rows.length ? '<div class="small" style="padding:10px 16px"><a href="#talks">See all ' + rows.length + '</a></div>' : ''), true);

    var sched = all.map(function (w) {
      var st = w.week_start === d.current_week ? 'Current week' : w.week_start > d.current_week ? 'Scheduled'
        : recordOf(w) ? 'Recorded' : talkTexts(w).some(function (t) { return t.status === 'sent'; }) ? 'Sent' : 'Scheduled';
      return '<tr>' + td('Week of', '<span class="t-main">' + esc(day(w.week_start)) + '</span>') + td('Talk', esc(w.title)) +
        td('Format', esc(fmtName(w.format))) + td('Status', pill(st === 'Current week' ? 'p-info' : 'p-grey', st)) + '</tr>';
    });
    html += panel('Schedule', 'Newest first', table([{ t: 'Week of' }, { t: 'Talk' }, { t: 'Format' }, { t: 'Status' }], sched,
      'No Toolbox Talk has been sent to Choice yet.', 'hist'), true);
    paint(html);
  }

  /* ================================================================ Toolbox Talks, History, Training, Documents
     Peine's office code (peine-pilot-weekend app/office: talks.js, history.js, training.js, documents.js), with the data
     layer swapped. Every read is cs_choice_office_tabs; every change is one cs_choice_office_* call that checks the
     Choice ticket and the viewer list again. Files go into the private bucket cs-choice-office through a one use upload
     slot, and open through a signed link that is minted on the click and lasts 60 seconds. Nothing here sends a text or
     touches a talk link. */
  /* Signed links are asked for with a 60 second life. The server's 60 seconds limit when a link can be MADE; the life of
     the link is what this page asks for, which is why it is the shortest that still opens a file. */
  var SIGNED_URL_TTL = 60;
  var T = { data: null, loading: null, at: 0 };

  function pDate(v, opts) {
    if (!v) return '—';
    var x = v instanceof Date ? v : new Date(v);
    if (isNaN(x)) return '—';
    return x.toLocaleString('en-US', Object.assign({ timeZone: TZ }, opts || { month: 'short', day: 'numeric', year: 'numeric' }));
  }
  function pWhen(v) { return v ? pDate(v, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—'; }
  function full(v) { return v ? pDate(v, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''; }
  function dateOnly(iso) { return day(iso) || '—'; }
  function kv(k, v, bad) {
    return '<div class="kv"><span class="k">' + esc(k) + '</span><span class="v' + (bad ? ' bad' : '') + '">' + v + '</span></div>';
  }
  function tableWrap(cols, rows, emptyMsg) { return table(cols, rows, emptyMsg || 'Nothing here.'); }
  function subtabs(current, tabs, attr) {
    return '<div class="subtabs">' + tabs.map(function (t) {
      return '<button data-' + attr + '="' + t[0] + '"' + (current === t[0] ? ' class="on"' : '') + '>' + esc(t[1]) + '</button>';
    }).join('') + '</div>';
  }
  function wireSubtabs(attr, fn) {
    $$('[data-' + attr + ']').forEach(function (b) { b.onclick = function () { fn(b.getAttribute('data-' + attr)); }; });
  }
  function searchBar(id, val, ph, extra) {
    return '<div class="fbar"><div class="search">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>' +
      '<input id="' + id + '" placeholder="' + esc(ph) + '" value="' + esc(val || '') + '"></div>' + (extra || '') + '</div>';
  }
  function wireSearch(id, cb) {
    var e = $('#' + id); if (!e) return;
    e.oninput = function () { cb(e.value); };
    if (e.value) { e.focus(); try { e.setSelectionRange(e.value.length, e.value.length); } catch (x) {} }
  }
  function has(str, q) { return !q || String(str == null ? '' : str).toLowerCase().indexOf(q) !== -1; }
  function toast(m) {
    var t = document.createElement('div'); t.className = 'toast'; t.textContent = m;
    document.body.appendChild(t); setTimeout(function () { t.remove(); }, 2600);
  }
  function days(iso) { return iso ? Math.round((new Date(iso + 'T12:00:00') - new Date()) / 86400000) : null; }
  /* Current, expiring soon (60 days) or expired: Peine's thresholds. */
  function certStatus(expires) {
    var d = days(expires);
    if (d === null) return { k: 'none', cls: 'p-grey', label: 'No expiry', days: 99999 };
    if (d < 0) return { k: 'expired', cls: 'p-bad', label: 'Expired', days: d };
    if (d <= 60) return { k: 'expiring', cls: 'p-warn', label: 'Expiring', days: d };
    return { k: 'current', cls: 'p-ok', label: 'Current', days: d };
  }
  function weekStartLocal() {
    var f = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
    var local = new Date(f.format(new Date()) + 'T12:00:00');
    local.setDate(local.getDate() - ((local.getDay() + 6) % 7));
    return f.format(local);
  }
  function wireDrop(dropId, inputId, onFiles) {
    var zone = $('#' + dropId), input = $('#' + inputId);
    if (!zone || !input) return;
    zone.onclick = function () { input.click(); };
    input.onchange = function () { if (input.files && input.files.length) onFiles(input.files); };
    ['dragenter', 'dragover'].forEach(function (ev) {
      zone.addEventListener(ev, function (e) { e.preventDefault(); e.stopPropagation(); zone.classList.add('over'); });
    });
    ['dragleave', 'drop'].forEach(function (ev) {
      zone.addEventListener(ev, function (e) { e.preventDefault(); e.stopPropagation(); zone.classList.remove('over'); });
    });
    zone.addEventListener('drop', function (e) {
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) onFiles(e.dataTransfer.files);
    });
  }

  /* ---------------------------------------------------------------- the data for the tabs */
  function api(fn, args) {
    var s = getSession();
    if (!s) { signedOut('ended'); return Promise.reject(new Error('signed out')); }
    return rpc(fn, Object.assign({ p_ticket: s.ticket }, args || {})).then(function (r) {
      if (r && r.ok === false) throw new Error(r.error || 'not saved');
      return r;
    }, function (e) { if (e.refused) signedOut('ended'); throw e; });
  }
  function loadTabs(force) {
    if (T.data && !force) return Promise.resolve(T.data);
    if (T.loading) return T.loading;
    T.loading = api('cs_choice_office_tabs').then(function (d) {
      if (!d || !d.ok) throw new Error('unavailable');
      T.data = d; T.at = Date.now(); T.loading = null; return d;
    }, function (e) { T.loading = null; throw e; });
    return T.loading;
  }
  /* After a change: read again, repaint the tab that is open, then (optionally) reopen a drawer. */
  function refresh(then) {
    T.data = null;
    return loadTabs(true).then(function (d) {
      var t = currentTab();
      if (TABS[t]) TABS[t](d);
      if (then) then(d);
      return d;
    }).catch(function (e) { toast('Saved, but the page could not refresh: ' + e.message); });
  }

  /* ---------------------------------------------------------------- files (private bucket cs-choice-office) */
  var EXT_MIME = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
    gif: 'image/gif', heic: 'image/heic', heif: 'image/heif', csv: 'text/csv', doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xls: 'application/vnd.ms-excel',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ppt: 'application/vnd.ms-powerpoint',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' };
  var CERT_MIME = /^(application\/pdf|image\/(png|jpeg|webp|gif|heic|heif))$/;
  var MAX_BYTES = 15 * 1024 * 1024;
  function mimeOf(f) { var ext = (String(f.name || '').split('.').pop() || '').toLowerCase(); return EXT_MIME[ext] || f.type || ''; }
  function fileProblem(f, kind) {
    if (!f.size) return '“' + f.name + '” is empty.';
    if (f.size > MAX_BYTES) return '“' + f.name + '” is over the 15 MB limit.';
    var m = mimeOf(f), ok = false;
    for (var k in EXT_MIME) if (EXT_MIME[k] === m) ok = true;
    if (kind === 'certificate' ? !CERT_MIME.test(m) : !ok) {
      return '“' + f.name + '” is not a ' + (kind === 'certificate' ? 'PDF or picture.' : 'PDF, picture, Office or CSV file.');
    }
    return '';
  }
  function encPath(p) { return String(p).split('/').map(encodeURIComponent).join('/'); }
  /* Every storage request carries this tab's Choice ticket: the bucket rules only open a file to the person whose
     upload slot or 60 second opening it is, and only while their ticket is live and they are on the viewer list. */
  function storageHeaders(extra) {
    var s = getSession();
    if (!s || !s.ticket) throw Object.assign(new Error('signed out'), { refused: true });
    return Object.assign({ apikey: CFG.anonKey, Authorization: 'Bearer ' + CFG.anonKey, 'x-choice-ticket': s.ticket }, extra || {});
  }
  /* One file: ask for an upload slot (server checks the ticket, type and size), put the file into it, and hand the
     slot's path to the save call, which checks that the file really arrived. */
  function upload(kind, file, onProgress) {
    var mime = mimeOf(file);
    return api('cs_choice_office_upload_start', { p_kind: kind, p_filename: file.name, p_mime: mime, p_size: file.size })
      .then(function (slot) {
        if (onProgress) onProgress(15);
        return fetch(CFG.url + '/storage/v1/object/' + slot.bucket + '/' + encPath(slot.path), {
          method: 'POST', headers: storageHeaders({ 'Content-Type': mime, 'x-upsert': 'false', 'cache-control': 'max-age=3600' }), body: file
        }).then(function (r) {
          if (!r.ok) return r.json().catch(function () { return null; }).then(function (j) {
            throw new Error((j && (j.message || j.error)) || 'the file did not upload');
          });
          if (onProgress) onProgress(100);
          return slot.path;
        });
      });
  }
  /* A link is minted on the click and never put into the page. */
  function openFile(kind, id, btn, download) {
    var w = download ? null : window.open('', '_blank');
    var old = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = 'Opening…'; }
    api('cs_choice_office_file_link', { p_kind: kind, p_id: id }).then(function (g) {
      return fetch(CFG.url + '/storage/v1/object/sign/' + g.bucket + '/' + encPath(g.path), {
        method: 'POST', headers: storageHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ expiresIn: SIGNED_URL_TTL })
      }).then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          if (!r.ok || !j.signedURL) throw new Error(j.message || 'the file could not be opened');
          return CFG.url + '/storage/v1' + j.signedURL + (download ? '&download=' + encodeURIComponent(g.filename || 'file') : '');
        });
      });
    }).then(function (u) {
      if (w && !w.closed) { try { w.opener = null; } catch (x) {} w.location.href = u; return; }
      var a = document.createElement('a'); a.href = u; a.rel = 'noopener';
      if (download) a.download = ''; else a.target = '_blank';
      document.body.appendChild(a); a.click(); a.remove();
    }).catch(function (e) {
      if (w && !w.closed) w.close();
      toast('Could not open that file — ' + e.message);
    }).then(function () { if (btn) { btn.disabled = false; btn.textContent = old; } });
  }
  function wireDownloads() {
    $$('[data-open]').forEach(function (b) {
      b.onclick = function (e) {
        e.stopPropagation();
        openFile(b.getAttribute('data-open'), b.getAttribute('data-id'), b, b.hasAttribute('data-download'));
      };
    });
  }

  /* ---------------------------------------------------------------- the talk itself (talks/library.js) */
  /* talk_key -> talk library entry, the same mapping the crew talk page uses (toolbox.html). Choice talks only. */
  var CHOICE_TALKS = {
    'choice-hazcom-sds-nov30': 'Choice Hazard Communication Standard_SDS.pdf',
    'choice-proper-lifting-technique-nov16': 'Choice Proper Lifting Technique (video)',
    'choice-cold-weather-awareness-nov9': 'Choice Toolbox Talk - Best Practice for Cold Weather Awareness.docx',
    'choice-hot-work-talk1': 'Choice Toolbox Talk - Hot Work_Talk #1_General Awareness and Tips.docx',
    'choice-walking-working-surfaces-video': 'Choice Toolbox Talk Video - Walking-Working Surfaces - Slopes, Ramps, and Dockboards'
  };
  function libOf(key) { return /^choice-/.test(key || '') ? (window.TBT_LIBRARY || {})[CHOICE_TALKS[key]] || null : null; }
  function libPages(key) { var l = libOf(key); return l && l.pages ? l.pages : []; }
  function libSections(key) { var l = libOf(key); return l && l.sections ? l.sections : []; }
  function libVideo(key) { var l = libOf(key); return l && l.video && l.video.provider === 'youtube' && /^[A-Za-z0-9_-]{6,20}$/.test(l.video.id) ? l.video : null; }
  function talkButtons(key, prefix) {
    return (libPages(key).length ? '<button class="btn btn-sm" id="' + prefix + '-orig">View original document</button>' : '') +
      (libSections(key).length ? '<button class="btn btn-sm" id="' + prefix + '-guided">View Guided Talk</button>' : '') +
      (libVideo(key) ? '<button class="btn btn-sm" id="' + prefix + '-video">Watch the video</button>' : '');
  }
  function wireTalkButtons(key, title, prefix, back) {
    var o = $('#' + prefix + '-orig'); if (o) o.onclick = function () { openOriginal(key, title, back); };
    var g = $('#' + prefix + '-guided'); if (g) g.onclick = function () { openGuided(key, title, back); };
    var v = $('#' + prefix + '-video'); if (v) v.onclick = function () {
      window.open('https://www.youtube.com/watch?v=' + encodeURIComponent(libVideo(key).id), '_blank', 'noopener');
    };
  }
  /* The original pages, exactly as the crew sees them, read only. */
  function openOriginal(key, title, back) {
    var pages = libPages(key);
    drawer(title, 'Original document · ' + plural(pages.length, 'page') + ' · read only',
      (back ? '<button class="linklike" id="ho-back">&larr; Back</button>' : '') +
      pages.map(function (p, i) {
        return '<img class="hi-page" src="../talks/' + esc(p.src) + '" width="' + esc(String(p.w)) + '" height="' + esc(String(p.h)) +
          '" alt="Page ' + (i + 1) + '" loading="lazy">';
      }).join(''));
    var b = $('#ho-back'); if (b) b.onclick = back;
  }
  /* The Guided Talk as stored for this talk: the same sections the crew reads. */
  function openGuided(key, title, back) {
    var list = libSections(key);
    drawer(title, 'Guided Talk · read only',
      (back ? '<button class="linklike" id="hg-back">&larr; Back</button>' : '') +
      (list.length ? list.map(function (s, i) {
        var paras = Array.isArray(s.p) ? s.p : Array.isArray(s.b) ? s.b.map(function (x) { return '* ' + x; }) : [s.b || s.text || ''];
        var html = '', bullets = [];
        var flush = function () { if (bullets.length) html += '<ul>' + bullets.join('') + '</ul>'; bullets = []; };
        paras.forEach(function (x) {
          x = String(x || '');
          if (/^\*/.test(x)) bullets.push('<li>' + esc(x.replace(/^\*\s*/, '')) + '</li>');
          else { flush(); html += '<p>' + esc(x) + '</p>'; }
        });
        flush();
        return '<div class="hi-sec"><h4>' + esc(s.h || 'Section ' + (i + 1)) + '</h4>' + html + '</div>';
      }).join('') : '<p class="small muted">This talk has no Guided Talk sections.</p>'));
    var b = $('#hg-back'); if (b) b.onclick = back;
  }
  function openTalkDoc(key, title) {
    var h = '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px">' + talkButtons(key, 'td') + '</div>';
    if (!libOf(key)) h = '<p class="small muted">This talk’s pages are not on this site.</p>';
    drawer(title, 'Toolbox Talk · read only', h);
    wireTalkButtons(key, title, 'td', function () { openTalkDoc(key, title); });
  }

  /* ---------------------------------------------------------------- shared record helpers */
  function isObs(p) { return p.role === 'observer'; }
  function crewOfPeople(people) {
    var seen = {}, out = [];
    people.filter(function (p) { return !isObs(p) && p.recorded_at; }).forEach(function (p) {
      (p.attendees || []).forEach(function (n) {
        var k = String(n).trim().toLowerCase();
        if (k && !seen[k]) { seen[k] = 1; out.push(String(n).trim()); }
      });
    });
    return out.sort(function (a, b) { return a.localeCompare(b); });
  }
  function recordersOf(people) {
    return people.filter(function (p) { return !isObs(p) && p.recorded_at; })
      .sort(function (a, b) { return new Date(a.recorded_at) - new Date(b.recorded_at); });
  }
  function textOf(p, kind) { return (p.texts || []).filter(function (t) { return t.kind === kind; })[0] || null; }
  function kindName(k) { return k === 'reminder' ? 'Reminder' : 'Talk text'; }
  function textLine(t) {
    var k = kindName(t.kind);
    if (t.status === 'sent') return { at: t.sent_at || t.send_at, w: k + ' sent', k: 'on' };
    if (t.status === 'scheduled') return { at: t.send_at, w: k + ' scheduled', k: 'miss' };
    if (t.status === 'held') return { at: t.send_at, w: k + ' prepared, not released yet', k: 'miss' };
    if (t.status === 'cancelled') return { at: t.send_at, w: t.kind === 'reminder' ? 'Reminder not needed (already recorded)' : k + ' cancelled', k: 'miss' };
    if (t.status === 'failed') return { at: t.send_at, w: k + ' did not send', k: 'bad' };
    if (t.status === 'sending') return { at: t.send_at, w: k + ' sending', k: 'miss' };
    return { at: t.send_at, w: k + ' · ' + t.status, k: 'miss' };
  }
  function timeline(ev) {
    ev.sort(function (x, y) { return new Date(x.at) - new Date(y.at); });
    return ev.length ? '<ul class="tl">' + ev.map(function (e) {
      return '<li class="' + e.k + '"><div class="w">' + esc(e.w) + '</div><div class="t">' + esc(pWhen(e.at)) + '</div></li>';
    }).join('') + '</ul>' : '<p class="small muted">No events recorded yet.</p>';
  }
  function personEvents(p) {
    var ev = (p.texts || []).map(textLine);
    if (p.opened_at) ev.push({ at: p.opened_at, w: 'Talk opened', k: 'on' });
    if (p.recorded_at) ev.push({ at: p.recorded_at, w: 'Recorded for the crew (' + plural((p.attendees || []).length, 'person', 'people') + ')', k: 'on' });
    (p.corrections || []).forEach(function (c) { ev.push({ at: c.at, w: 'Correction note added by ' + (c.by || 'Office'), k: 'miss' }); });
    return ev;
  }
  function crewPills(names, typed) {
    var t = {}; (typed || []).forEach(function (n) { t[String(n).trim().toLowerCase()] = 1; });
    if (!names.length) return '<div class="empty">No names on this record.</div>';
    return '<div class="att">' + names.map(function (n) {
      return '<span class="pill p-grey">' + esc(n) + (t[String(n).trim().toLowerCase()] ? ' · typed in' : '') + '</span>';
    }).join(' ') + '</div>';
  }

  /* ================================================================ Toolbox Talks (Peine talks.js) */
  var TF = { q: '', status: '' };
  function talkStatus(p) {
    if (isObs(p)) return p.opened_at ? 'opened' : 'new';
    return p.recorded_at ? 'done' : p.opened_at ? 'opened' : 'new';
  }
  function talkPill(p) {
    var s = talkStatus(p);
    return s === 'done' ? pill('p-ok', 'Recorded') : s === 'opened' ? pill('p-warn', 'Opened') : pill('p-grey', 'Not opened');
  }
  function tbTalks(D) {
    var tw = D.weeks.filter(function (w) { return w.week_start === D.current_week; })[0] || null;
    var ppl = tw ? tw.people : [];
    var lead = ppl.filter(function (p) { return !isObs(p); }), views = ppl.filter(isObs);
    var rec = recordersOf(ppl), crew = crewOfPeople(ppl);
    var opened = lead.filter(function (p) { return talkStatus(p) === 'opened'; }).length;
    var q = TF.q.trim().toLowerCase();
    var shown = ppl.filter(function (p) {
      if (!has(p.name, q)) return false;
      if (TF.status && talkStatus(p) !== TF.status) return false;
      return true;
    });

    var html = head('Toolbox Talks', 'Week of ' + dateOnly(D.current_week) + '. ' + plural(ppl.length, 'person', 'people') +
      ' assigned' + (tw ? ': ' + tw.title + '.' : '.'));
    html += '<div class="cards">' +
      kpi(lead.length, 'assigned', 'supervisors' + (views.length ? ' + ' + views.length + ' view only' : ''), 'c-grey') +
      kpi(rec.length, 'recorded', lead.length ? Math.round(rec.length / lead.length * 100) + '% of supervisors' : '—', rec.length ? 'c-ok' : 'c-grey') +
      kpi(opened, 'opened, not recorded', opened ? 'in progress' : 'none', opened ? 'c-warn' : 'c-ok') +
      kpi(crew.length, 'crew on the list', rec.length ? 'recorded by ' + rec.map(function (p) { return p.presenter || p.name; }).join(', ') : 'nobody has recorded yet', 'c-grey') +
      '</div>';
    html += searchBar('tb-q', TF.q, 'Search people by name…',
      '<select id="tb-status">' + [['', 'All statuses'], ['new', 'Not opened'], ['opened', 'Opened, not recorded'], ['done', 'Recorded']]
        .map(function (o) { return '<option value="' + o[0] + '"' + (TF.status === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') +
      '</select>' + (q || TF.status ? '<span class="small muted">' + shown.length + ' of ' + ppl.length + '</span>' : ''));

    var rows = shown.map(function (p) {
      var tt = textOf(p, 'talk'), rt = textOf(p, 'reminder');
      return '<tr class="click" data-asg="' + esc(p.id) + '">' +
        td('Person', '<span class="t-main">' + esc(p.name) + '</span>') +
        td('Role', esc(roleName(p))) +
        td('Status', talkPill(p)) +
        td('Talk text', textStatus(tt)) +
        td('Reminder', isObs(p) ? pill('p-grey', 'None') : textStatus(rt)) +
        td('First opened', esc(pWhen(p.opened_at))) +
        td('Recorded', isObs(p) ? '<span class="muted small">view only</span>' : esc(pWhen(p.recorded_at))) + '</tr>';
    });
    html += '<div class="panel"><div class="panel-hd"><div><h3>This week’s roster</h3>' +
      '<div class="sub">Click a row for the full delivery and engagement timeline.</div></div></div>' +
      '<div class="panel-bd flush">' + table([{ t: 'Person' }, { t: 'Role' }, { t: 'Status' }, { t: 'Talk text' }, { t: 'Reminder' },
        { t: 'First opened' }, { t: 'Recorded' }], rows, q || TF.status ? 'Nobody matches that filter.' : 'Nothing assigned for this week yet.', 'hist') +
      '</div></div>';
    html += '<p class="small muted">A supervisor records the talk once for the whole crew, on the talk page. The view only ' +
      'copy is for reading. Each link is personal and only its hash is stored, so links are never shown here, and texts ' +
      'and links are not changed from this page.</p>';
    if (rec.length) {
      html += panel('Crew on the list', 'Recorded by ' + rec.map(function (p) { return (p.presenter || p.name) + ', ' + when(p.recorded_at); }).join('; '),
        crewPills(crew, [].concat.apply([], rec.map(function (p) { return p.typed_in || []; }))));
    }

    var usage = {};
    D.weeks.forEach(function (w) { (usage[w.talk_key] = usage[w.talk_key] || []).push(w.week_start); });
    html += '<div class="panel" style="margin-top:18px"><div class="panel-hd"><div><h3>Talk library</h3><div class="sub">' +
      plural(D.talks.length, 'Choice talk') + ' on file</div></div></div><div class="panel-bd flush">' +
      table([{ t: 'Talk' }, { t: 'Weeks' }, { t: 'Pages', r: 1 }, { t: 'On-screen version' }, { t: '', r: 1 }],
        D.talks.map(function (t) {
          var l = libOf(t.talk_key), wk = (usage[t.talk_key] || []).slice().sort();
          return '<tr>' + td('Talk', '<span class="t-main">' + esc(t.title) + '</span>') +
            td('Weeks', esc(wk.map(day).join(', ') || '—')) +
            td('Pages', esc(String(libPages(t.talk_key).length || '—')), 'r num') +
            td('On-screen version', !l ? pill('p-grey', 'Not on this site') : libVideo(t.talk_key) ? pill('p-info', 'Video')
              : libSections(t.talk_key).length ? pill('p-ok', 'Ready') : pill('p-warn', 'Document only')) +
            td('', l ? '<button class="btn btn-sm" data-talkdoc="' + esc(t.talk_key) + '">Open</button>' : '', 'r') + '</tr>';
        }), 'No Choice talk is on file yet.', 'hist') + '</div></div>';

    paint(html);
    wireSearch('tb-q', function (v) { TF.q = v; tbTalks(D); });
    var ss = $('#tb-status'); if (ss) ss.onchange = function () { TF.status = ss.value; tbTalks(D); };
    $$('[data-asg]').forEach(function (tr) {
      tr.onclick = function (e) { if (e.target.closest('button')) return; openAssignment(D, tw, tr.getAttribute('data-asg')); };
    });
    $$('[data-talkdoc]').forEach(function (b) {
      b.onclick = function () {
        var k = b.getAttribute('data-talkdoc'), t = D.talks.filter(function (x) { return x.talk_key === k; })[0];
        openTalkDoc(k, t ? t.title : 'Toolbox Talk');
      };
    });
  }

  /* One person this week: delivery, opening and the record on one timeline. */
  function openAssignment(D, w, id) {
    var p = (w ? w.people : []).filter(function (x) { return x.id === id; })[0];
    if (!p) return;
    var h = '<div class="sec-h">Assignment</div>' +
      kv('Talk', esc(w.title)) + kv('Week of', esc(dateOnly(w.week_start))) + kv('Role', esc(roleName(p))) +
      kv('Status', talkPill(p)) + kv('Read as', esc(fmtName(p.format_used) || '—'));
    h += '<div class="sec-h">Texts</div>' + kv('Talk text', textStatus(textOf(p, 'talk'))) +
      (isObs(p) ? kv('Reminder', 'None (view only copy)') : kv('Reminder', textStatus(textOf(p, 'reminder'))));
    h += '<div class="sec-h">Timeline</div>' + timeline(personEvents(p));
    if (!isObs(p)) {
      h += '<div class="sec-h">Crew on this record (' + (p.attendees || []).length + ')</div>' +
        (p.recorded_at ? crewPills(p.attendees || [], p.typed_in) : '<p class="small muted">Not recorded yet.</p>');
    }
    h += '<div class="sec-h">Actions</div><div style="display:flex;gap:8px;flex-wrap:wrap">' + talkButtons(w.talk_key, 'as') +
      '<button class="btn" id="as-hist">Open in History</button></div>' +
      '<p class="small muted" style="margin-top:10px">Links cannot be reissued, revoked or resent from this page: the texts ' +
      'already carry them. Ask ConfirmSafety if someone needs a new link.</p>';
    drawer(p.name, 'Toolbox Talk assignment', h);
    wireTalkButtons(w.talk_key, w.title, 'as', function () { openAssignment(D, w, id); });
    $('#as-hist').onclick = function () { HX.pending = id; location.hash = 'history'; };
  }

  /* ================================================================ History (Peine history.js) */
  var H = { topic: '', from: '', to: '', emp: '', status: '' };
  var HX = { data: [], D: null, pending: null };
  var H_STATUS = { completed: 'Recorded', incomplete: 'Not recorded', opened: 'Opened, not recorded', not_opened: 'Not opened' };
  function hStatusOf(p) { if (!isObs(p) && p.recorded_at) return 'completed'; if (p.opened_at) return 'opened'; return 'not_opened'; }
  function hStatusPill(p) {
    var k = hStatusOf(p);
    return k === 'completed' ? pill('p-ok', 'Recorded') : k === 'opened' ? pill('p-warn', 'Opened') : pill('p-grey', 'Not opened');
  }
  function hMatches(p, want) {
    if (!want) return true;
    var k = hStatusOf(p);
    return want === 'incomplete' ? k !== 'completed' && !isObs(p) : k === want;
  }
  function pct(n, d) { return d ? Math.round(n / d * 100) + '%' : '—'; }
  function issuesOf(p) {
    var out = [];
    (p.texts || []).forEach(function (m) { if (m.status === 'failed') out.push(kindName(m.kind) + ' did not send'); });
    if (p.taken_back) out.push('Link taken back after it was recorded');
    return out;
  }
  function summarize(D, t) {
    var sent = [], reminders = 0, failed = 0, held = 0, sched = [];
    t.people.forEach(function (p) {
      (p.texts || []).forEach(function (m) {
        if (m.kind === 'talk' && m.status === 'sent') sent.push(m.sent_at || m.send_at);
        if (m.kind === 'reminder' && m.status === 'sent') reminders++;
        if (m.status === 'failed') failed++;
        if (m.kind === 'talk' && m.status === 'held') held++;
        if (m.kind === 'talk' && m.status === 'scheduled') sched.push(m.send_at);
      });
    });
    sent.sort();
    var lead = t.people.filter(function (p) { return !isObs(p); });
    var recs = recordersOf(t.people);
    var delivery = sent.length ? (failed ? 'Delivered, ' + failed + ' failed' : 'Delivered')
      : sched.length ? 'Scheduled' : held ? 'Not released yet' : 'Not sent';
    var first = recs[0] || null;
    return { recipients: t.people.length, leaders: lead.length, opened: t.people.filter(function (p) { return p.opened_at; }).length,
      done: recs.length, crew: crewOfPeople(t.people), reminders: reminders, failed: failed, delivery: delivery,
      sentAt: sent[0] || null, schedAt: sched.sort()[0] || null, first: first, by: recs.map(function (p) { return p.presenter || p.name; }),
      week: weekPill(D, { week_start: t.week_start }, first ? { recorded_at: first.recorded_at } : null),
      missed: !first && !isOpenWeek(D, { week_start: t.week_start }) };
  }
  function deliveryPill(s) {
    var cls = /failed/.test(s.delivery) ? 'p-warn' : s.delivery === 'Delivered' ? 'p-ok' : s.delivery === 'Scheduled' ? 'p-info' : 'p-grey';
    return pill(cls, s.delivery);
  }
  function hBuild(D) {
    HX.D = D;
    HX.data = D.weeks.map(function (w) {
      var t = { schedule_id: w.week_start, week_start: w.week_start, title: w.title, talk_key: w.talk_key, format: w.format, people: w.people };
      t.sum = summarize(D, t);
      return t;
    });
  }
  function talksShown() {
    return HX.data.filter(function (t) {
      if (H.topic && t.title !== H.topic) return false;
      if (H.from && t.week_start < H.from) return false;
      if (H.to && t.week_start > H.to) return false;
      if (H.emp && !t.people.some(function (p) { return p.name === H.emp; })) return false;
      return true;
    });
  }
  function recordsShown() {
    var out = [];
    talksShown().forEach(function (t) {
      t.people.forEach(function (p) {
        if (H.emp && p.name !== H.emp) return;
        if (!hMatches(p, H.status)) return;
        out.push({ t: t, p: p });
      });
    });
    return out;
  }
  function uniq(list) { return list.filter(function (x, i) { return x && list.indexOf(x) === i; }).sort(); }
  function select(id, val, first, opts) {
    return '<select id="' + id + '" aria-label="' + esc(first) + '"><option value="">' + esc(first) + '</option>' +
      opts.map(function (o) {
        var v = Array.isArray(o) ? o[0] : o, l = Array.isArray(o) ? o[1] : o;
        return '<option value="' + esc(v) + '"' + (val === v ? ' selected' : '') + '>' + esc(l) + '</option>';
      }).join('') + '</select>';
  }
  function tbHistory(D) {
    hBuild(D);
    hRender();
    if (HX.pending) { var id = HX.pending; HX.pending = null; openPerson(id, false); }
  }
  function hRender() {
    var all = HX.data;
    var html = head('History', 'Every Toolbox Talk Choice got, and each person’s record. Records cannot be edited or deleted.',
      all.length ? '<button class="btn btn-sm" id="hi-csv">Download CSV</button>' : '');
    if (!all.length) {
      paint(html + '<div class="panel"><div class="panel-bd"><div class="empty">No Toolbox Talk has been sent to Choice yet.</div>' +
        '<p class="small muted" style="text-align:center;margin:0 0 6px">Each talk appears here once it is set up, with every person’s record.</p></div></div>');
      return;
    }
    var talks = talksShown();
    var byPerson = !!(H.emp || H.status);
    var recs = byPerson ? recordsShown() : [];
    var people = 0, recorded = 0, missed = 0, past = 0;
    talks.forEach(function (t) {
      people += t.sum.recipients;
      if (t.sum.first) recorded++;
      if (t.sum.missed) missed++;
      if (!isOpenWeek(HX.D, { week_start: t.week_start })) past++;
    });
    html += '<div class="cards">' +
      kpi(talks.length, talks.length === 1 ? 'talk' : 'talks', H.topic || H.from || H.to || H.emp ? 'matching the filters' : 'on record', 'c-grey') +
      kpi(people, 'assignments', 'people assigned across these talks', 'c-grey') +
      kpi(recorded, 'recorded', pct(recorded, past || talks.length) + ' of past weeks', recorded ? 'c-ok' : 'c-grey') +
      kpi(missed, 'not recorded', missed ? 'past weeks with no record' : 'none', missed ? 'c-warn' : 'c-ok') +
      '</div>';
    var names = [];
    all.forEach(function (t) { t.people.forEach(function (p) { names.push(p.name); }); });
    html += '<div class="fbar hi-f">' +
      select('hi-topic', H.topic, 'All topics', uniq(all.map(function (t) { return t.title; }))) +
      '<label class="hi-d">From <input type="date" id="hi-from" value="' + esc(H.from) + '"></label>' +
      '<label class="hi-d">To <input type="date" id="hi-to" value="' + esc(H.to) + '"></label>' +
      select('hi-emp', H.emp, 'All people', uniq(names)) +
      select('hi-status', H.status, 'Any status', [['completed', H_STATUS.completed], ['incomplete', H_STATUS.incomplete],
        ['opened', H_STATUS.opened], ['not_opened', H_STATUS.not_opened]]) +
      (H.topic || H.from || H.to || H.emp || H.status ? '<button class="linklike" id="hi-clear">Clear filters</button>' : '') + '</div>';

    if (byPerson) {
      html += '<div class="panel"><div class="panel-hd"><div><h3>Individual records</h3><div class="sub">' + plural(recs.length, 'record') +
        '. Clear the person and status filters to list talks.</div></div></div><div class="panel-bd flush">' +
        hTable(['Person', 'Talk', 'Week of', 'Status', 'Opened', 'Recorded', 'Crew', 'Notes'], recs.map(function (x) {
          var iss = issuesOf(x.p);
          return '<tr class="click" data-rec="' + esc(x.p.id) + '">' +
            td('Person', '<span class="t-main">' + esc(x.p.name) + '</span>' + (isObs(x.p) ? '<div class="t-sub">view only</div>' : '')) +
            td('Talk', esc(x.t.title)) + td('Week of', esc(dateOnly(x.t.week_start))) + td('Status', hStatusPill(x.p)) +
            td('Opened', esc(pWhen(x.p.opened_at))) + td('Recorded', esc(pWhen(x.p.recorded_at))) +
            td('Crew', x.p.recorded_at ? String((x.p.attendees || []).length) : '—', 'num') +
            td('Notes', ((iss.length ? '<span class="bad-t">' + esc(iss.join('; ')) + '</span>' : '') +
              ((x.p.corrections || []).length ? '<div class="t-sub">' + plural(x.p.corrections.length, 'correction note') + '</div>' : '')) ||
              '<span class="muted">—</span>') + '</tr>';
        }), 'No record matches those filters.') + '</div></div>';
    } else {
      html += '<div class="panel"><div class="panel-hd"><div><h3>Toolbox Talks</h3><div class="sub">Open a talk for who recorded it, ' +
        'the crew on the list, each person’s record, the original document and a printable completion record.</div></div></div>' +
        '<div class="panel-bd flush">' + hTable(['Talk', 'Week of', 'Sent', 'Recipients', 'Opened', 'Recorded by', 'Crew', 'Status', 'Delivery'],
          talks.map(function (t) {
            var s = t.sum;
            return '<tr class="click" data-talk="' + esc(t.schedule_id) + '">' +
              td('Talk', '<span class="t-main">' + esc(t.title) + '</span>') + td('Week of', esc(dateOnly(t.week_start))) +
              td('Sent', esc(s.sentAt ? pWhen(s.sentAt) : s.schedAt ? 'Goes ' + pWhen(s.schedAt) : '—')) +
              td('Recipients', esc(String(s.recipients)), 'num') + td('Opened', esc(String(s.opened)), 'num') +
              td('Recorded by', s.by.length ? esc(s.by.join(', ')) : '<span class="muted">—</span>') +
              td('Crew', s.first ? esc(String(s.crew.length)) : '—', 'num') +
              td('Status', s.week) + td('Delivery', deliveryPill(s)) + '</tr>';
          }), 'No talk matches those filters.') + '</div></div>';
    }
    paint(html);
    var bind = function (id, key) { var e = $('#' + id); if (e) e.onchange = function () { H[key] = e.value; hRender(); }; };
    bind('hi-topic', 'topic'); bind('hi-from', 'from'); bind('hi-to', 'to'); bind('hi-emp', 'emp'); bind('hi-status', 'status');
    var cl = $('#hi-clear'); if (cl) cl.onclick = function () { H.topic = H.from = H.to = H.emp = H.status = ''; hRender(); };
    var csv = $('#hi-csv');
    if (csv) csv.onclick = function () {
      var rows = byPerson ? recs : [];
      if (!byPerson) talks.forEach(function (t) { t.people.forEach(function (p) { rows.push({ t: t, p: p }); }); });
      download('choice-toolbox-talk-history-' + weekStartLocal() + '.csv', rows);
    };
    $$('[data-talk]').forEach(function (tr) { tr.onclick = function () { openTalk(tr.getAttribute('data-talk')); }; });
    $$('[data-rec]').forEach(function (tr) { tr.onclick = function () { openPerson(tr.getAttribute('data-rec')); }; });
  }
  /* A table that turns into labelled cards on a phone. */
  function hTable(cols, rows, empty) {
    if (!rows.length) return '<div class="empty">' + esc(empty) + '</div>';
    return '<div class="tw"><table class="hist"><thead><tr>' + cols.map(function (c) { return '<th>' + esc(c) + '</th>'; }).join('') +
      '</tr></thead><tbody>' + rows.join('') + '</tbody></table></div>';
  }
  function findTalk(id) { return HX.data.filter(function (t) { return t.schedule_id === id; })[0]; }
  function findPerson(id) {
    for (var i = 0; i < HX.data.length; i++) for (var j = 0; j < HX.data[i].people.length; j++) {
      if (HX.data[i].people[j].id === id) return { t: HX.data[i], p: HX.data[i].people[j] };
    }
    return null;
  }
  function talkFacts(t) {
    var s = t.sum;
    return [
      ['Topic', esc(t.title)],
      ['Week of', esc(dateOnly(t.week_start))],
      ['Sent', esc(s.sentAt ? full(s.sentAt) : s.schedAt ? 'Scheduled for ' + full(s.schedAt) : s.delivery)],
      ['Delivery', esc(s.delivery)],
      ['Format', esc(fmtName(t.format) || '—')],
      ['Recipients', esc(plural(s.leaders, 'supervisor') + (s.recipients - s.leaders ? ' + ' + (s.recipients - s.leaders) + ' view only' : ''))],
      ['Opened', esc(String(s.opened))],
      ['Recorded by', esc(s.by.length ? s.by.join(', ') + ' · ' + full(s.first.recorded_at) : 'Nobody')],
      ['Crew on the list', esc(s.first ? String(s.crew.length) : '—')],
      ['Reminders sent', esc(String(s.reminders))]
    ];
  }
  function openTalk(id) {
    var t = findTalk(id); if (!t) return;
    var h = '<div class="alert info small">This is the record as delivered. It cannot be edited or deleted; a correction is added as a note on a person’s record.</div>';
    h += '<div class="sec-h">Talk</div>' + talkFacts(t).map(function (x) { return kv(x[0], x[1]); }).join('');
    h += '<div style="display:flex;gap:8px;flex-wrap:wrap;margin:12px 0 4px">' + talkButtons(t.talk_key, 'ht') +
      '<button class="btn btn-sm" id="ht-print">Print completion record</button><button class="btn btn-sm" id="ht-csv">Download CSV</button></div>';
    h += '<div class="sec-h">Crew on the list (' + t.sum.crew.length + ')</div>' +
      (t.sum.first ? crewPills(t.sum.crew, [].concat.apply([], recordersOf(t.people).map(function (p) { return p.typed_in || []; })))
        : '<p class="small muted">Nobody recorded this week.</p>');
    h += '<div class="sec-h">People</div>' + hTable(['Person', 'Status', 'Opened', 'Recorded'], t.people.map(function (p) {
      var iss = issuesOf(p);
      return '<tr class="click" data-person="' + esc(p.id) + '">' +
        td('Person', '<span class="t-main">' + esc(p.name) + '</span> <span class="muted small">(' + esc(roleName(p)) + ')</span>' +
          (iss.length ? '<div class="t-sub bad-t">' + esc(iss.join('; ')) + '</div>' : '') +
          ((p.corrections || []).length ? '<div class="t-sub">Correction noted</div>' : '')) +
        td('Status', hStatusPill(p)) + td('Opened', esc(pWhen(p.opened_at))) +
        td('Recorded', isObs(p) ? 'View only' : esc(pWhen(p.recorded_at))) + '</tr>';
    }), 'Nobody was assigned this talk.');
    drawer(t.title, 'Week of ' + dateOnly(t.week_start) + ' · read only', h);
    wireTalkButtons(t.talk_key, t.title, 'ht', function () { openTalk(id); });
    $('#ht-print').onclick = function () { printRecord(t, t.people); };
    $('#ht-csv').onclick = function () {
      download('choice-toolbox-talk-' + slug(t.title) + '-' + t.week_start + '.csv', t.people.map(function (p) { return { t: t, p: p }; }));
    };
    $$('[data-person]').forEach(function (tr) { tr.onclick = function () { openPerson(tr.getAttribute('data-person'), true); }; });
  }
  function openPerson(id, fromTalk) {
    var x = findPerson(id); if (!x) return;
    var t = x.t, p = x.p, h = '';
    if (fromTalk) h += '<button class="linklike" id="hp-back">&larr; Back to ' + esc(t.title) + '</button>';
    h += '<div class="sec-h">Assignment</div>' +
      kv('Person', esc(p.name) + ' <span class="muted small">(' + esc(roleName(p).toLowerCase()) + ')</span>') +
      kv('Talk', esc(t.title)) + kv('Week of', esc(dateOnly(t.week_start))) + kv('Status', hStatusPill(p));
    h += '<div class="sec-h">Record</div>';
    if (isObs(p)) {
      h += '<p class="small muted">View only copy: ' + (p.opened_at ? 'opened ' + esc(full(p.opened_at)) : 'not opened') +
        '. Nothing is recorded on a view only copy; a supervisor records the crew.</p>';
    } else if (p.recorded_at) {
      h += '<div class="ack"><div class="small">Recorded by ' + esc(p.presenter || p.name) + ' on the talk page, ' + esc(full(p.recorded_at)) +
        ', for ' + plural((p.attendees || []).length, 'person', 'people') + '.</div></div>' + crewPills(p.attendees || [], p.typed_in);
    } else {
      h += '<p class="small muted">Not recorded. ' + (p.opened_at ? 'Opened ' + esc(full(p.opened_at)) + ' but not recorded.' : 'The talk was not opened.') + '</p>';
    }
    h += kv('First opened', esc(full(p.opened_at) || '—')) + kv('Recorded', esc(full(p.recorded_at) || '—')) + kv('Read as', esc(fmtName(p.format_used) || '—'));
    h += '<div class="sec-h">Delivery</div>' + timeline((p.texts || []).map(textLine));
    h += '<div class="sec-h">Corrections</div>';
    h += (p.corrections || []).length ? p.corrections.map(function (c) {
      return '<div class="corr"><div>' + esc(c.note) + '</div><div class="t-sub">' + esc((c.by || 'Office') + ' · ' + full(c.at)) + '</div></div>';
    }).join('') : '<p class="small muted">No corrections.</p>';
    h += '<div class="f"><label for="hp-note">Add a correction note</label>' +
      '<textarea id="hp-note" rows="3" maxlength="2000" placeholder="What is wrong or missing, and what actually happened"></textarea></div>' +
      '<p class="small muted">The original record above stays exactly as it is. Your note is added beside it with your name and the time, ' +
      'and cannot be changed or removed afterwards.</p>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-gold" id="hp-add">Add note</button>' +
      '<button class="btn" id="hp-print">Print this record</button></div>';
    drawer(p.name, t.title + ' · read only', h);
    var back = $('#hp-back'); if (back) back.onclick = function () { openTalk(t.schedule_id); };
    $('#hp-print').onclick = function () { printRecord(t, [p]); };
    $('#hp-add').onclick = function () {
      var note = ($('#hp-note').value || '').trim();
      if (note.length < 3) { toast('Write the correction first.'); return; }
      if (!confirm('Add this note to ' + p.name + '’s record? It cannot be changed or removed afterwards.')) return;
      var b = $('#hp-add'); b.disabled = true;
      api('cs_choice_office_add_correction', { p_assignment: p.id, p_note: note }).then(function () {
        toast('Correction added.');
        return refresh(function () { openPerson(p.id, fromTalk); });
      }).catch(function (e) { b.disabled = false; toast(e.message || 'Could not add the note.'); });
    };
  }
  function printRecord(t, people) {
    var by = ($('#who') && $('#who').textContent) || '';
    var h = '<h1>Choice — Toolbox Talk completion record</h1>' +
      '<table class="facts">' + talkFacts(t).map(function (x) { return '<tr><th>' + esc(x[0]) + '</th><td>' + x[1] + '</td></tr>'; }).join('') + '</table>' +
      '<p class="stmt">A supervisor records the talk once for the crew on the talk page. Crew on the list: ' +
      esc(t.sum.crew.join(', ') || 'none') + '.</p>' +
      '<table class="ppl"><thead><tr><th>Person</th><th>Role</th><th>Status</th><th>Opened</th><th>Recorded</th><th>Crew on their record</th></tr></thead><tbody>' +
      people.map(function (p) {
        return '<tr><td>' + esc(p.name) + '</td><td>' + esc(roleName(p)) + '</td><td>' + esc(H_STATUS[hStatusOf(p)]) + '</td>' +
          '<td>' + esc(full(p.opened_at) || '—') + '</td><td>' + esc(full(p.recorded_at) || '—') + '</td>' +
          '<td>' + esc(p.recorded_at ? (p.attendees || []).join(', ') : '—') + '</td></tr>' +
          (issuesOf(p).length || (p.corrections || []).length
            ? '<tr class="sub"><td colspan="6">' + esc(issuesOf(p).concat((p.corrections || []).map(function (c) {
                return 'Correction (' + (c.by || 'Office') + ', ' + full(c.at) + '): ' + c.note; })).join(' · ')) + '</td></tr>' : '');
      }).join('') + '</tbody></table>' +
      '<p class="foot">Printed ' + esc(full(new Date().toISOString())) + (by ? ' by ' + esc(by) : '') + ' from the Choice office dashboard. Times are Indianapolis time.</p>';
    var old = $('#print-area'); if (old) old.remove();
    var area = document.createElement('div'); area.id = 'print-area'; area.innerHTML = h;
    document.body.appendChild(area); document.body.classList.add('printing');
    var done = function () { document.body.classList.remove('printing'); area.remove(); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    window.print();
  }
  function slug(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'talk'; }
  /* A spreadsheet cell never starts with something a spreadsheet would run. */
  function cell(v) {
    var s = v == null ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  }
  function download(name, rows) {
    var head0 = ['Talk', 'Week of', 'Sent', 'Person', 'Role', 'Status', 'Opened', 'Recorded', 'Read as', 'Crew on their record',
      'Typed in names', 'Reminders sent', 'Delivery problems', 'Corrections'];
    var lines = [head0.map(cell).join(',')];
    rows.forEach(function (x) {
      var t = x.t, p = x.p;
      lines.push([t.title, t.week_start, full(t.sum.sentAt), p.name, roleName(p), H_STATUS[hStatusOf(p)], full(p.opened_at), full(p.recorded_at),
        fmtName(p.format_used), p.recorded_at ? (p.attendees || []).join('; ') : '', (p.typed_in || []).join('; '),
        (p.texts || []).filter(function (m) { return m.kind === 'reminder' && m.status === 'sent'; }).length,
        issuesOf(p).join('; '),
        (p.corrections || []).map(function (c) { return (c.by || 'Office') + ', ' + full(c.at) + ': ' + c.note; }).join(' | ')].map(cell).join(','));
    });
    var blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  /* ================================================================ Training (Peine training.js) */
  var TR = { q: '', status: '', view: 'roster' };
  /* Common trainings, tap to add. "Other" opens a free-text name. */
  var TYPES = ['OSHA 10', 'OSHA 30', 'First Aid / CPR', 'Fall Protection', 'Forklift Operator', 'Aerial / Scissor Lift', 'Confined Space',
    'Hot Work', 'Excavation Competent Person', 'Rigging & Signal Person', 'Silica Awareness', 'Respirator Fit Test'];
  function today() { return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
  function addYears(iso, n) { var d = new Date(iso + 'T12:00:00'); d.setFullYear(d.getFullYear() + n); return d.toISOString().slice(0, 10); }
  /* Every week a person's name was on a supervisor's list, newest first. */
  function attendanceOf(D, name) {
    var key = String(name || '').trim().toLowerCase(), out = [];
    D.weeks.forEach(function (w) {
      var recs = recordersOf(w.people);
      if (!recs.length) return;
      var on = crewOfPeople(w.people).some(function (n) { return n.toLowerCase() === key; });
      if (on) out.push({ week_start: w.week_start, title: w.title, at: recs[0].recorded_at, by: recs.map(function (p) { return p.presenter || p.name; }).join(', ') });
    });
    return out;
  }
  function trData(D) {
    var byEmp = {};
    D.training.forEach(function (r) { (byEmp[r.worker_id] = byEmp[r.worker_id] || []).push(r); });
    return { emp: D.crew, rec: D.training, byEmp: byEmp };
  }
  function roleSub(e) { return !e.active ? 'inactive, off the crew list' : e.texted ? 'gets the talk texts' : e.on_list ? 'on the crew list' : 'not on the crew list'; }
  function tbTraining(D) {
    var X = trData(D), byEmp = X.byEmp;
    var counts = { current: 0, expiring: 0, expired: 0, none: 0 };
    X.rec.forEach(function (r) { counts[certStatus(r.expires_on).k]++; });
    function empStatus(id) {
      var list = byEmp[id] || [];
      if (!list.length) return { k: 'norecords', cls: 'p-grey', label: 'No records', days: 99999 };
      return list.map(function (r) { return certStatus(r.expires_on); }).sort(function (a, b) { return a.days - b.days; })[0];
    }
    function nextExpiry(id) {
      return (byEmp[id] || []).filter(function (r) { return r.expires_on; }).sort(function (a, b) { return new Date(a.expires_on) - new Date(b.expires_on); })[0];
    }
    var html = head('Training', 'Certification records and Toolbox Talk attendance for everyone on the Choice roster. Requirements by role ' +
      'are not configured for Choice, so nothing here is scored as a compliance percentage.',
      '<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" id="tr-add-person">Add employee</button>' +
      '<button class="btn btn-gold" id="tr-add">Add training</button></div>');
    html += '<div class="cards">' +
      kpi(X.rec.length, 'records on file', 'across ' + plural(X.emp.length, 'person', 'people'), 'c-grey') +
      kpi(counts.current, 'current', 'more than 60 days left', 'c-ok') +
      kpi(counts.expiring, 'expiring in 60 days', counts.expiring ? 'renew now' : 'none', counts.expiring ? 'c-warn' : 'c-ok') +
      kpi(counts.expired, 'expired', counts.expired ? 'needs renewal' : 'none', counts.expired ? 'c-bad' : 'c-ok') + '</div>';
    html += subtabs(TR.view, [['roster', 'By employee · ' + X.emp.length], ['records', 'All records · ' + X.rec.length]], 'tv');
    var q = TR.q.trim().toLowerCase();
    if (TR.view === 'roster') {
      var people = X.emp.filter(function (e) {
        if (!has(e.name, q) && !has(e.classification, q)) return false;
        if (TR.status && empStatus(e.id).k !== TR.status) return false;
        return true;
      });
      html += searchBar('tr-q', TR.q, 'Search people by name or role…', '<select id="tr-status">' +
        [['', 'All statuses'], ['expired', 'Has an expired record'], ['expiring', 'Expiring within 60 days'], ['current', 'All current'],
         ['norecords', 'No records yet']].map(function (o) {
          return '<option value="' + o[0] + '"' + (TR.status === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select>' +
        (q || TR.status ? '<span class="small muted">' + people.length + ' of ' + X.emp.length + '</span>' : ''));
      html += '<div class="panel"><div class="panel-bd flush">' + table([{ t: 'Person' }, { t: 'Role' }, { t: 'Records', r: 1 },
          { t: 'Talks attended', r: 1 }, { t: 'Next expiry' }, { t: 'Status', r: 1 }],
        people.map(function (e) {
          var st = empStatus(e.id), nx = nextExpiry(e.id), n = (byEmp[e.id] || []).length, att = attendanceOf(D, e.name);
          return '<tr class="click" data-person="' + esc(e.id) + '">' +
            td('Person', '<span class="t-main">' + esc(e.name) + '</span>' + (e.active ? '' : '<div class="t-sub">Inactive</div>')) +
            td('Role', esc(e.classification || '—') + '<div class="t-sub">' + esc(roleSub(e)) + '</div>') +
            td('Records', String(n), 'r num') + td('Talks attended', String(att.length), 'r num') +
            td('Next expiry', nx ? esc(nx.name) + '<div class="t-sub">' + esc(dateOnly(nx.expires_on)) + '</div>' : '<span class="muted">—</span>') +
            td('Status', pill(st.cls, st.label), 'r') + '</tr>';
        }), q || TR.status ? 'Nobody matches that filter.' : 'No one is on the Choice roster yet.', 'hist') + '</div></div>';
    } else {
      var empOf = function (r) { return X.emp.filter(function (x) { return x.id === r.worker_id; })[0] || {}; };
      var recs = X.rec.filter(function (r) {
        var e = empOf(r);
        if (!has(r.name, q) && !has(e.name, q) && !has(r.provider, q)) return false;
        if (TR.status && certStatus(r.expires_on).k !== TR.status) return false;
        return true;
      });
      html += searchBar('tr-q', TR.q, 'Search by training, person or provider…', '<select id="tr-status">' +
        [['', 'All statuses'], ['expired', 'Expired'], ['expiring', 'Expiring 60 days'], ['current', 'Current'], ['none', 'No expiry']].map(function (o) {
          return '<option value="' + o[0] + '"' + (TR.status === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select>' +
        (q || TR.status ? '<span class="small muted">' + recs.length + ' of ' + X.rec.length + '</span>' : ''));
      html += '<div class="panel"><div class="panel-bd flush">' + table([{ t: 'Person' }, { t: 'Training' }, { t: 'Issued' }, { t: 'Expires' },
          { t: 'Status' }, { t: 'Certificate' }, { t: '', r: 1 }],
        recs.map(function (r) {
          var e = empOf(r), st = certStatus(r.expires_on);
          return '<tr>' + td('Person', '<span class="t-main">' + esc(e.name || '—') + '</span>') +
            td('Training', esc(r.name) + (r.provider ? '<div class="t-sub">' + esc(r.provider) + '</div>' : '')) +
            td('Issued', esc(dateOnly(r.issued_on))) + td('Expires', esc(dateOnly(r.expires_on))) + td('Status', pill(st.cls, st.label)) +
            td('Certificate', r.has_certificate ? '<button class="btn btn-sm" data-open="certificate" data-id="' + esc(r.id) + '">Open</button>'
              : '<span class="muted small">none</span>') +
            td('', '<button class="linklike" data-editrec="' + esc(r.id) + '">Edit</button>', 'r') + '</tr>';
        }), q || TR.status ? 'No record matches that filter.' : 'No training records yet.', 'hist') + '</div></div>';
    }
    paint(html);
    wireSubtabs('tv', function (v) { TR.view = v; tbTraining(D); });
    wireSearch('tr-q', function (v) { TR.q = v; tbTraining(D); });
    var st = $('#tr-status'); if (st) st.onchange = function () { TR.status = st.value; tbTraining(D); };
    $('#tr-add').onclick = function () { openAdd(D, null); };
    $('#tr-add-person').onclick = openAddEmployee;
    wireDownloads();
    $$('[data-person]').forEach(function (tr) {
      tr.onclick = function (e) { if (e.target.closest('button')) return; openProfile(tr.getAttribute('data-person')); };
    });
    $$('[data-editrec]').forEach(function (b) {
      b.onclick = function () { var r = X.rec.filter(function (x) { return x.id === b.getAttribute('data-editrec'); })[0]; if (r) openEdit(r, D); };
    });
  }
  function openAddEmployee() {
    drawer('Add employee', 'Add someone to the Choice crew list',
      '<div class="alert info"><strong>This only adds a name to the Choice crew list</strong> (the names a supervisor ticks on the talk page). ' +
      'It does not send a text, assign a Toolbox Talk, or change who gets the weekly texts.</div>' +
      '<div class="f"><label for="ae-name">Full name</label><input id="ae-name" maxlength="120" autocomplete="off"></div>' +
      '<div class="f"><label>Role</label><div class="small">Field tech, on the Choice crew list</div></div>' +
      '<p class="small muted">Supervisors and the owner contact get the weekly talk texts, so ConfirmSafety adds those. ' +
      'Phone numbers and emails are not kept here.</p>' +
      '<div id="ae-msg" class="small" style="margin-bottom:10px"></div>' +
      '<button class="btn btn-gold" id="ae-save">Add employee</button> <button class="btn" id="ae-cancel">Cancel</button>');
    $('#ae-cancel').onclick = closeDrawer;
    $('#ae-save').onclick = function () {
      var b = $('#ae-save'), m = $('#ae-msg'), name = $('#ae-name').value.trim();
      if (name.length < 2) { m.textContent = 'Enter the employee full name.'; return; }
      b.disabled = true; b.textContent = 'Adding…'; m.textContent = '';
      api('cs_choice_office_worker_add', { p_name: name }).then(function (r) {
        closeDrawer(); toast((r.name || name) + ' added. Nothing was sent.'); refresh();
      }).catch(function (e) { b.disabled = false; b.textContent = 'Add employee'; m.textContent = e.message || 'Could not add employee.'; });
    };
    $('#ae-name').focus();
  }
  function openProfile(empId) {
    var D = T.data; if (!D) return;
    var X = trData(D);
    var e = X.emp.filter(function (x) { return x.id === empId; })[0];
    if (!e) return;
    var list = (X.byEmp[empId] || []).slice().sort(function (a, b) { return certStatus(a.expires_on).days - certStatus(b.expires_on).days; });
    var att = attendanceOf(D, e.name);
    var h = '<div class="sec-h">Employee</div>' + kv('Role', esc(e.classification || '—')) + kv('Crew list', esc(roleSub(e))) +
      kv('Active', e.active ? 'Yes' : 'No') + kv('Records on file', esc(String(list.length))) + kv('Talks attended', esc(String(att.length)));
    h += '<div class="sec-h">Roster</div>' + (e.classification !== 'Field tech'
      ? '<p class="small muted">' + (e.texted ? esc(e.name) + ' gets the weekly talk texts, so ' : 'Only Field techs are changed here; ') +
        'ConfirmSafety changes this row (not this page).</p>'
      : e.active
        ? '<p class="small muted">Deactivating takes them off the crew list a supervisor ticks on the talk page. Their records stay.</p>' +
          '<label class="small" for="pr-why">Why are they being deactivated?</label>' +
          '<input id="pr-why" maxlength="300" placeholder="For example: no longer with Choice" style="width:100%;margin:6px 0 10px">' +
          '<button class="btn btn-sm" id="pr-deact">Deactivate</button>'
        : '<p class="small">Deactivated' + (e.deactivated_at ? ' ' + esc(dayTs(e.deactivated_at)) : '') +
          (e.deactivation_reason ? ': ' + esc(e.deactivation_reason) : '') + '</p>' +
          '<button class="btn btn-sm" id="pr-restore">Restore to the roster</button>');
    h += '<div class="sec-h">Training and certifications</div><div style="margin-bottom:12px"><button class="btn btn-gold btn-sm" id="pr-add">+ Add training</button></div>';
    h += !list.length ? '<div class="empty">No training records on file yet.</div>' : list.map(function (r) {
      var st = certStatus(r.expires_on);
      return '<div class="panel" style="margin-bottom:9px"><div class="panel-bd">' +
        '<div style="display:flex;align-items:flex-start;gap:9px;margin-bottom:7px"><div style="flex:1;min-width:0"><span class="t-main">' + esc(r.name) + '</span>' +
        (r.provider ? '<div class="t-sub">' + esc(r.provider) + '</div>' : '') + '</div>' + pill(st.cls, st.label) + '</div>' +
        kv('Issued', esc(dateOnly(r.issued_on))) + kv('Expires', esc(dateOnly(r.expires_on)), st.k === 'expired') +
        (r.credential_number ? kv('Credential number', esc(r.credential_number)) : '') + (r.notes ? kv('Notes', esc(r.notes)) : '') +
        '<div style="display:flex;gap:8px;margin-top:9px;flex-wrap:wrap">' +
        (r.has_certificate ? '<button class="btn btn-sm" data-open="certificate" data-id="' + esc(r.id) + '">Open certificate</button>'
          : '<span class="small muted" style="align-self:center">No certificate uploaded</span>') +
        '<button class="btn btn-sm" data-editrec="' + esc(r.id) + '">Edit</button>' +
        '<button class="linklike" data-rmrec="' + esc(r.id) + '" style="color:var(--fail);align-self:center">Remove</button></div></div></div>';
    }).join('');
    h += '<div class="sec-h">Toolbox Talks attended</div>' + (att.length ? '<ul class="tl">' + att.map(function (a) {
      return '<li class="on"><div class="w">' + esc(a.title) + '</div><div class="t">Week of ' + esc(dateOnly(a.week_start)) +
        ' · recorded by ' + esc(a.by) + ', ' + esc(pWhen(a.at)) + '</div></li>';
    }).join('') + '</ul>' : '<p class="small muted">Not on any recorded crew list yet.</p>');
    h += '<div class="sec-h">History</div>';
    var ev = [];
    list.forEach(function (r) {
      if (r.issued_on) ev.push({ t: r.issued_on, w: r.name + ' issued', k: 'on' });
      if (r.expires_on) { var past = days(r.expires_on) < 0; ev.push({ t: r.expires_on, w: r.name + (past ? ' expired' : ' expires'), k: past ? 'bad' : 'miss' }); }
    });
    ev.sort(function (a, b) { return String(b.t).localeCompare(String(a.t)); });
    h += ev.length ? '<ul class="tl">' + ev.map(function (x) {
      return '<li class="' + x.k + '"><div class="w">' + esc(x.w) + '</div><div class="t">' + esc(dateOnly(x.t)) + '</div></li>'; }).join('') + '</ul>'
      : '<p class="small muted">Nothing to show yet.</p>';
    h += '<p class="small muted" style="margin-top:14px">Certificates are held in a private bucket. Opening one mints a link that expires in ' +
      SIGNED_URL_TTL + ' seconds.</p>';
    drawer(e.name, 'Training record', h);
    wireDownloads();
    $('#pr-add').onclick = function () { openAdd(D, empId); };
    function setActive(active, reason) {
      api('cs_choice_office_worker_set_active', { p_worker: empId, p_active: active, p_reason: reason || null }).then(function () {
        toast(active ? 'Restored to the roster.' : 'Deactivated. Nothing was sent.');
        refresh(function () { openProfile(empId); });
      }).catch(function (x) { toast(x.message); });
    }
    var deact = $('#pr-deact');
    if (deact) deact.onclick = function () {
      var why = ($('#pr-why').value || '').trim();
      if (!why) { toast('Say why first.'); $('#pr-why').focus(); return; }
      if (!confirm('Deactivate ' + e.name + '? They come off the crew list on the talk page.')) return;
      setActive(false, why);
    };
    var rest = $('#pr-restore'); if (rest) rest.onclick = function () { setActive(true, null); };
    $$('[data-editrec]').forEach(function (b) {
      b.onclick = function () { var r = X.rec.filter(function (x) { return x.id === b.getAttribute('data-editrec'); })[0]; if (r) openEdit(r, D, empId); };
    });
    $$('[data-rmrec]').forEach(function (b) {
      b.onclick = function () { removeRecord(b.getAttribute('data-rmrec'), empId); };
    });
  }
  function removeRecord(id, backToEmp) {
    if (!confirm('Remove this training record? It comes off the list; ConfirmSafety keeps a copy.')) return;
    api('cs_choice_office_training_remove', { p_id: id }).then(function () {
      closeDrawer(); toast('Record removed.');
      refresh(backToEmp ? function () { openProfile(backToEmp); } : null);
    }).catch(function (x) { toast(x.message); });
  }
  /* Tap the trainings earned; each one carries its own dates and details. */
  function openAdd(D, preEmp) {
    var picks = [], empId = preEmp || '', files = {};
    var choices = D.crew.filter(function (e) { return e.active || e.id === preEmp; });
    function render() {
      var h = '<div class="f"><label for="at-emp">Employee</label><select id="at-emp"><option value="">Choose a person…</option>' +
        choices.map(function (e) {
          return '<option value="' + esc(e.id) + '"' + (empId === e.id ? ' selected' : '') + '>' + esc(e.name) + '</option>';
        }).join('') + '</select></div>';
      h += '<div class="sec-h">Training — tap to add, each keeps its own dates</div><div class="chips">' +
        TYPES.map(function (t) { return '<button type="button" class="btn btn-sm" data-addt="' + esc(t) + '">+ ' + esc(t) + '</button>'; }).join('') +
        '<button type="button" class="btn btn-sm" data-addt="__other">+ Other…</button></div>';
      h += '<div id="at-list">' + (picks.length ? picks.map(function (p, i) {
        return '<div class="panel" style="margin-bottom:9px"><div class="panel-bd">' +
          '<div style="display:flex;align-items:center;gap:8px;margin-bottom:10px">' +
          (p.custom ? '<input class="at-name" data-i="' + i + '" value="' + esc(p.name) + '" placeholder="Training name" maxlength="120" ' +
            'style="flex:1;font-weight:600;padding:7px 10px;border:1px solid var(--line-2);border-radius:7px">'
            : '<div style="flex:1;font-weight:600;color:var(--ink)">' + esc(p.name) + '</div>') +
          '<button type="button" class="linklike" data-rmt="' + i + '" style="color:var(--fail);font-size:18px;line-height:1" aria-label="Remove">&times;</button></div>' +
          '<div class="f-row"><div class="f"><label>Issued</label><input type="date" class="at-iss" data-i="' + i + '" value="' + esc(p.issued) + '"></div>' +
          '<div class="f"><label>Expires</label><input type="date" class="at-exp" data-i="' + i + '" value="' + esc(p.expires) + '"></div></div>' +
          '<div class="f-row"><div class="f"><label>Provider / instructor</label><input class="at-prov" data-i="' + i + '" value="' + esc(p.provider) +
          '" placeholder="Who delivered it" maxlength="120"></div>' +
          '<div class="f"><label>Credential number</label><input class="at-cred" data-i="' + i + '" value="' + esc(p.credential) +
          '" placeholder="Card or certificate number" maxlength="80"></div></div>' +
          '<div class="f"><label>Notes</label><textarea class="at-notes" data-i="' + i + '" placeholder="Anything worth recording" maxlength="2000">' + esc(p.notes) + '</textarea></div>' +
          '<div class="f"><label>Certificate file <span class="muted" style="text-transform:none;letter-spacing:0;font-weight:400">· optional, PDF or picture, 15 MB max</span></label>' +
          '<input type="file" class="at-file" data-i="' + i + '" accept="application/pdf,image/*"></div></div></div>';
      }).join('') : '<div class="empty">Tap a training above to add it.</div>') + '</div>';
      h += '<p class="err" id="at-err"></p><div class="prog hide" id="at-prog"><i></i></div>' +
        '<button type="button" class="btn btn-gold" id="at-save" style="width:100%;justify-content:center">Save training</button>';
      drawer('Add training', picks.length ? picks.length + ' training' + (picks.length === 1 ? '' : 's') + ' to save' : 'Log certifications for one person', h);
      wire();
    }
    function wire() {
      var es = $('#at-emp'); if (es) es.onchange = function () { empId = es.value; };
      $$('[data-addt]').forEach(function (b) {
        b.onclick = function () {
          var t = b.getAttribute('data-addt'), base = { provider: '', credential: '', notes: '', issued: today(), expires: addYears(today(), 1) };
          picks.push(Object.assign(base, t === '__other' ? { name: '', custom: true } : { name: t }));
          render();
        };
      });
      var bind = function (cls, key) {
        $$('.' + cls).forEach(function (el) { el.oninput = el.onchange = function () { picks[+el.getAttribute('data-i')][key] = el.value; }; });
      };
      bind('at-name', 'name'); bind('at-iss', 'issued'); bind('at-exp', 'expires'); bind('at-prov', 'provider'); bind('at-cred', 'credential'); bind('at-notes', 'notes');
      $$('.at-file').forEach(function (el) { el.onchange = function () { files[+el.getAttribute('data-i')] = (el.files || [])[0] || null; }; });
      $$('[data-rmt]').forEach(function (b) {
        b.onclick = function () {
          var i = +b.getAttribute('data-rmt'); picks.splice(i, 1);
          var moved = {};
          Object.keys(files).forEach(function (k) { var n = +k; if (n < i) moved[n] = files[k]; else if (n > i) moved[n - 1] = files[k]; });
          files = moved; render();
        };
      });
      $('#at-save').onclick = save;
    }
    function save() {
      var err = $('#at-err'), btn = $('#at-save');
      if (!empId) { err.textContent = 'Choose the person this training belongs to.'; return; }
      if (!picks.length) { err.textContent = 'Add at least one training.'; return; }
      if (picks.some(function (p) { return !String(p.name).trim(); })) { err.textContent = 'Every training needs a name.'; return; }
      var bad = picks.filter(function (p) { return p.issued && p.expires && p.expires <= p.issued; });
      if (bad.length) { err.textContent = 'An expiry date must be after its issue date (' + bad[0].name + ').'; return; }
      var probs = Object.keys(files).map(function (k) { return files[k] ? fileProblem(files[k], 'certificate') : ''; }).filter(Boolean);
      if (probs.length) { err.textContent = probs[0]; return; }
      err.textContent = ''; btn.disabled = true; btn.textContent = 'Saving…';
      var prog = $('#at-prog'); prog.classList.remove('hide');
      var bar = prog.querySelector('i'), total = picks.length, step = 0, chain = Promise.resolve();
      picks.forEach(function (p, i) {
        chain = chain.then(function () {
          var f = files[i];
          return (f ? upload('certificate', f) : Promise.resolve(null)).then(function (path) {
            return api('cs_choice_office_training_save', { p_id: null, p_worker: empId, p_name: String(p.name).trim(),
              p_issued: p.issued || null, p_expires: p.expires || null, p_provider: String(p.provider).trim() || null,
              p_credential: String(p.credential).trim() || null, p_notes: String(p.notes).trim() || null, p_upload: path });
          }).then(function () { step++; bar.style.width = Math.round(step / total * 100) + '%'; });
        });
      });
      chain.then(function () {
        closeDrawer(); toast(total + ' training record' + (total === 1 ? '' : 's') + ' saved.');
        refresh(preEmp ? function () { openProfile(preEmp); } : null);
      }).catch(function (e) {
        btn.disabled = false; btn.textContent = 'Save training'; prog.classList.add('hide');
        err.textContent = 'Could not save — ' + (e.message || 'try again') + (step ? ' (' + step + ' of ' + total + ' saved)' : '');
        if (step) { picks.splice(0, step); var moved = {}; Object.keys(files).forEach(function (k) { if (+k >= step) moved[+k - step] = files[k]; }); files = moved; }
      });
    }
    render();
  }
  function openEdit(r, D, backToEmp) {
    var e = D.crew.filter(function (x) { return x.id === r.worker_id; })[0] || {};
    var h = '<div class="f"><label>Training name</label><input id="ed-name" maxlength="120" value="' + esc(r.name) + '"></div>' +
      '<div class="f-row"><div class="f"><label>Issued</label><input type="date" id="ed-iss" value="' + esc(r.issued_on || '') + '"></div>' +
      '<div class="f"><label>Expires</label><input type="date" id="ed-exp" value="' + esc(r.expires_on || '') + '"></div></div>' +
      '<div class="f-row"><div class="f"><label>Provider / instructor</label><input id="ed-prov" maxlength="120" value="' + esc(r.provider || '') + '"></div>' +
      '<div class="f"><label>Credential number</label><input id="ed-cred" maxlength="80" value="' + esc(r.credential_number || '') + '"></div></div>' +
      '<div class="f"><label>Notes</label><textarea id="ed-notes" maxlength="2000">' + esc(r.notes || '') + '</textarea></div>' +
      '<div class="sec-h">Certificate</div>' +
      (r.has_certificate ? '<div class="filerow"><span class="nm">' + esc(r.certificate_filename || 'certificate') + '</span><span class="sz">' +
        size(r.certificate_size) + '</span><button class="btn btn-sm" data-open="certificate" data-id="' + esc(r.id) + '">Open</button></div>'
        : '<p class="small muted">No certificate uploaded.</p>') +
      '<div class="f" style="margin-top:10px"><label>' + (r.has_certificate ? 'Replace the certificate' : 'Upload a certificate') +
      '</label><input type="file" id="ed-file" accept="application/pdf,image/*"></div>' +
      '<p class="err" id="ed-err"></p><div style="display:flex;gap:8px;flex-wrap:wrap">' +
      '<button class="btn btn-gold" id="ed-save" style="flex:1;justify-content:center">Save changes</button>' +
      '<button class="btn btn-bad" id="ed-rm">Remove record</button></div>';
    drawer('Edit training', e.name || '', h);
    wireDownloads();
    $('#ed-save').onclick = function () {
      var err = $('#ed-err'), btn = $('#ed-save');
      var name = $('#ed-name').value.trim(), iss = $('#ed-iss').value || null, exp = $('#ed-exp').value || null;
      if (!name) { err.textContent = 'A training needs a name.'; return; }
      if (iss && exp && exp <= iss) { err.textContent = 'The expiry must be after the issue date.'; return; }
      var f = ($('#ed-file').files || [])[0];
      if (f && fileProblem(f, 'certificate')) { err.textContent = fileProblem(f, 'certificate'); return; }
      btn.disabled = true; btn.textContent = 'Saving…';
      (f ? upload('certificate', f) : Promise.resolve(null)).then(function (path) {
        return api('cs_choice_office_training_save', { p_id: r.id, p_worker: r.worker_id, p_name: name, p_issued: iss, p_expires: exp,
          p_provider: $('#ed-prov').value.trim() || null, p_credential: $('#ed-cred').value.trim() || null,
          p_notes: $('#ed-notes').value.trim() || null, p_upload: path });
      }).then(function () {
        closeDrawer(); toast('Record updated.');
        refresh(backToEmp ? function () { openProfile(backToEmp); } : null);
      }).catch(function (x) { btn.disabled = false; btn.textContent = 'Save changes'; err.textContent = 'Could not save — ' + (x.message || 'try again'); });
    };
    $('#ed-rm').onclick = function () { removeRecord(r.id, backToEmp); };
  }

  /* ================================================================ Documents (Peine documents.js) */
  var FOLDERS = [['safety_manual', 'Safety Manual'], ['policy', 'Policies'], ['training_material', 'Training Materials'],
    ['toolbox_talk', 'Toolbox Talks'], ['blank_form', 'Blank Forms'], ['reference', 'Reference Materials'], ['other', 'Other']];
  var LABEL = {}; FOLDERS.forEach(function (f) { LABEL[f[0]] = f[1]; });
  var DF = { q: '', open: {}, showArchived: false };
  var CHEV = '<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>';
  var FI = '<svg class="fi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';
  var DOC_ACCEPT = 'application/pdf,image/*,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv';
  function tbDocuments(D) {
    var all = D.documents;
    var current = all.filter(function (d) { return d.is_current && !d.archived_at; });
    var archived = all.filter(function (d) { return !!d.archived_at; });
    var versions = all.filter(function (d) { return !d.is_current && !d.archived_at; });
    var q = DF.q.trim().toLowerCase(), searching = !!q, pool = DF.showArchived ? archived : current;
    var html = head('Documents', 'Choice safety documents, held in private storage and reachable only through a signed link that expires in ' +
      SIGNED_URL_TTL + ' seconds.', '<button class="btn btn-gold" id="doc-new">Upload documents</button>');
    var folders = {};
    current.forEach(function (d) { (folders[d.category] = folders[d.category] || []).push(d); });
    var bytes = current.reduce(function (a, d) { return a + Number(d.size_bytes || 0); }, 0);
    html += '<div class="cards">' + kpi(current.length, 'current documents', 'in private storage', 'c-grey') +
      kpi(Object.keys(folders).length + ' / ' + FOLDERS.length, 'folders in use', 'grouped by category', 'c-grey') +
      kpi(versions.length, 'superseded versions', versions.length ? 'history kept' : 'none yet', 'c-grey') +
      kpi(size(bytes) || '0 B', 'stored', 'across current files', 'c-grey') + '</div>';
    html += searchBar('doc-q', DF.q, 'Search all documents…', '<select id="doc-scope">' +
      '<option value="current"' + (DF.showArchived ? '' : ' selected') + '>Current documents</option>' +
      '<option value="archived"' + (DF.showArchived ? ' selected' : '') + '>Archived · ' + archived.length + '</option></select>' +
      (!searching && !DF.showArchived && Object.keys(folders).length > 1
        ? '<button class="btn btn-sm" id="doc-expand">Expand all</button><button class="btn btn-sm" id="doc-collapse">Collapse all</button>' : ''));
    if (searching) {
      var hits = pool.filter(function (d) {
        return has(d.title, q) || has(d.description, q) || has(LABEL[d.category], q) || has(d.original_filename, q);
      });
      html += '<p class="small muted" style="margin:0 0 8px">' + hits.length + ' of ' + pool.length + ' documents</p>' + docTable(hits, true, 'No document matches your search.');
    } else if (!pool.length) {
      html += DF.showArchived ? '<div class="empty">Nothing has been archived.</div>'
        : '<div class="empty">No documents yet — upload the first one.<br><br><button class="btn btn-gold" id="doc-empty-new">Upload documents</button></div>';
    } else if (DF.showArchived) {
      html += docTable(archived, true, 'Nothing archived.');
    } else {
      FOLDERS.forEach(function (f) {
        var list = folders[f[0]];
        if (!list || !list.length) return;
        var key = 'c:' + f[0], isOpen = !!DF.open[key];
        html += '<div class="dsec"><button type="button" class="dsec-h' + (isOpen ? ' open' : '') + '" data-dtog="' + esc(key) + '">' + CHEV + FI +
          '<span class="nm">' + esc(f[1]) + '</span><span class="ct">' + plural(list.length, 'document') + '</span></button>' +
          (isOpen ? '<div class="dsec-b">' + docTable(list, false, 'This folder is empty.') + '</div>' : '') + '</div>';
      });
      var emptyF = FOLDERS.filter(function (f) { return !folders[f[0]]; });
      if (emptyF.length) html += '<p class="small muted">Empty folders: ' + emptyF.map(function (f) { return esc(f[1]); }).join(', ') + '.</p>';
    }
    if ((D.talk_uploads || []).length && !DF.showArchived) {
      html += panel('Talk files uploaded on the Greiner office page', 'Filed for Choice in the Greiner Talk Library. Open them from that page.',
        table([{ t: 'Title' }, { t: 'For week of' }, { t: 'Uploaded' }, { t: 'File' }, { t: 'Size', r: 1 }], D.talk_uploads.map(function (x) {
          return '<tr>' + td('Title', '<span class="t-main">' + esc(x.title) + '</span>') + td('For week of', esc(day(x.planned_week) || '—')) +
            td('Uploaded', esc(dayTs(x.uploaded_at))) + td('File', esc(x.filename || '')) + td('Size', esc(size(x.size_bytes)), 'r num') + '</tr>';
        }), '', 'hist'), true);
    }
    paint(html);
    wireSearch('doc-q', function (v) { DF.q = v; tbDocuments(D); });
    var sc = $('#doc-scope'); if (sc) sc.onchange = function () { DF.showArchived = sc.value === 'archived'; tbDocuments(D); };
    [$('#doc-new'), $('#doc-empty-new')].forEach(function (b) { if (b) b.onclick = openUpload; });
    $$('[data-dtog]').forEach(function (b) {
      b.onclick = function () { var k = b.getAttribute('data-dtog'); if (DF.open[k]) delete DF.open[k]; else DF.open[k] = true; tbDocuments(D); };
    });
    var xa = $('#doc-expand'); if (xa) xa.onclick = function () { FOLDERS.forEach(function (f) { DF.open['c:' + f[0]] = true; }); tbDocuments(D); };
    var xc = $('#doc-collapse'); if (xc) xc.onclick = function () { DF.open = {}; tbDocuments(D); };
    wireDownloads();
    $$('[data-doc]').forEach(function (tr) {
      tr.onclick = function (e) { if (e.target.closest('button')) return; openDoc(tr.getAttribute('data-doc')); };
    });
  }
  function docTable(list, showWhere, empty) {
    return '<div class="panel"><div class="panel-bd flush">' + table([{ t: 'Document' }, { t: 'Version' }, { t: 'Effective' }, { t: 'Uploaded' },
        { t: 'Size', r: 1 }, { t: '', r: 1 }],
      list.map(function (d) {
        return '<tr class="click" data-doc="' + esc(d.id) + '">' +
          td('Document', '<span class="t-main" style="overflow-wrap:anywhere">' + esc(d.title) + '</span>' +
            (d.description ? '<div class="t-sub">' + esc(d.description) + '</div>' : '') +
            (showWhere ? '<div class="t-sub">' + esc(LABEL[d.category] || d.category) + (d.archived_at ? ' · archived' : '') + '</div>' : '')) +
          td('Version', esc(d.version || ('v' + d.version_no)) + (d.version_no > 1 ? '<div class="t-sub">version ' + d.version_no + '</div>' : '')) +
          td('Effective', esc(dateOnly(d.effective_date))) +
          td('Uploaded', esc(pDate(d.created_at)) + (d.uploaded_by ? '<div class="t-sub">' + esc(d.uploaded_by) + '</div>' : '')) +
          td('Size', size(d.size_bytes), 'r num small') +
          td('', '<button class="btn btn-sm" data-open="document" data-id="' + esc(d.id) + '">Open</button>', 'r') + '</tr>';
      }), empty, 'hist') + '</div></div>';
  }
  function openUpload() {
    var queue = [], cat = FOLDERS[0][0];
    function render() {
      var h = '<div class="f"><label>Folder</label><select id="du-cat">' +
        FOLDERS.map(function (f) { return '<option value="' + f[0] + '"' + (cat === f[0] ? ' selected' : '') + '>' + esc(f[1]) + '</option>'; }).join('') + '</select></div>' +
        '<div class="drop" id="du-drop"><strong>Drop files here</strong>or click to choose. PDF, image, Office or CSV. 15 MB each.</div>' +
        '<input type="file" id="du-file" multiple class="hide" accept="' + DOC_ACCEPT + '">' +
        '<div class="filelist" id="du-list">' + (queue.length ? queue.map(function (f, i) {
          return '<div class="filerow"><span class="nm">' + esc(f.name) + '</span><span class="sz">' + size(f.size) + '</span>' +
            '<button class="linklike" data-rmf="' + i + '" style="color:var(--fail)">Remove</button></div>';
        }).join('') : '<p class="small muted">No file chosen yet.</p>') + '</div>';
      if (queue.length === 1) {
        h += '<div class="sec-h">Details</div>' +
          '<div class="f"><label>Title <span class="muted" style="text-transform:none;letter-spacing:0;font-weight:400">· defaults to the file name</span></label>' +
          '<input id="du-title" maxlength="200" placeholder="' + esc(queue[0].name.replace(/\.[^.]+$/, '')) + '"></div>' +
          '<div class="f"><label>Description</label><textarea id="du-desc" maxlength="2000" placeholder="What this document is for"></textarea></div>' +
          '<div class="f-row"><div class="f"><label>Version</label><input id="du-ver" maxlength="40" placeholder="e.g. 1.0 or 2026-01"></div>' +
          '<div class="f"><label>Effective date</label><input type="date" id="du-eff"></div></div>';
      } else if (queue.length > 1) {
        h += '<div class="alert info"><strong>' + queue.length + ' files.</strong> Each is filed under the chosen folder using its own file name ' +
          'as the title. Open a document afterwards to add a description, version or effective date.</div>';
      }
      h += '<p class="err" id="du-err"></p><div class="prog hide" id="du-prog"><i></i></div>' +
        '<button class="btn btn-gold" id="du-save" style="width:100%;justify-content:center"' + (queue.length ? '' : ' disabled') + '>Upload' +
        (queue.length ? ' ' + queue.length + ' file' + (queue.length === 1 ? '' : 's') : '') + '</button>';
      drawer('Upload documents', 'Stored privately — never on a public URL', h);
      $('#du-cat').onchange = function () { cat = $('#du-cat').value; };
      wireDrop('du-drop', 'du-file', function (files) { Array.prototype.forEach.call(files, function (f) { queue.push(f); }); render(); });
      $$('[data-rmf]').forEach(function (b) { b.onclick = function () { queue.splice(+b.getAttribute('data-rmf'), 1); render(); }; });
      $('#du-save').onclick = save;
    }
    function save() {
      var err = $('#du-err'), btn = $('#du-save');
      var probs = queue.map(function (f) { return fileProblem(f, 'document'); }).filter(Boolean);
      if (probs.length) { err.textContent = probs[0]; return; }
      cat = $('#du-cat').value;
      var single = queue.length === 1;
      var title = single ? ($('#du-title').value || '').trim() : '', desc = single ? ($('#du-desc').value || '').trim() : '';
      var ver = single ? ($('#du-ver').value || '').trim() : '', eff = single ? ($('#du-eff').value || null) : null;
      err.textContent = ''; btn.disabled = true; btn.textContent = 'Uploading…';
      var prog = $('#du-prog'); prog.classList.remove('hide');
      var bar = prog.querySelector('i'), n = 0, chain = Promise.resolve();
      queue.forEach(function (f) {
        chain = chain.then(function () {
          return upload('document', f).then(function (path) {
            return api('cs_choice_office_doc_add', { p_upload: path, p_title: (single && title) || f.name.replace(/\.[^.]+$/, '').slice(0, 200),
              p_description: desc || null, p_category: cat, p_version: ver || null, p_effective: eff });
          }).then(function () { n++; bar.style.width = Math.round(n / queue.length * 100) + '%'; });
        });
      });
      chain.then(function () {
        closeDrawer(); toast(plural(n, 'document') + ' uploaded.'); DF.open['c:' + cat] = true; refresh();
      }).catch(function (e) {
        btn.disabled = false; btn.textContent = 'Upload'; prog.classList.add('hide');
        err.textContent = 'Could not upload — ' + (e.message || 'try again') + (n ? ' (' + n + ' uploaded before this one)' : '');
        if (n) { queue.splice(0, n); refresh(); }
      });
    }
    render();
  }
  function openDoc(id) {
    var all = (T.data || {}).documents || [];
    var d = all.filter(function (x) { return x.id === id; })[0];
    if (!d) return;
    var chain = [], seen = {}, cur = d;
    while (cur && !seen[cur.id]) { seen[cur.id] = 1; chain.push(cur); cur = all.filter(function (x) { return x.id === cur.supersedes_id; })[0]; }
    var newer = all.filter(function (x) { return x.supersedes_id === d.id; });
    var h = '<div class="sec-h">Document</div>' + kv('Folder', esc(LABEL[d.category] || d.category)) +
      kv('Version', esc(d.version || ('v' + d.version_no)) + ' · version ' + d.version_no) + kv('Effective date', esc(dateOnly(d.effective_date))) +
      kv('Uploaded', esc(pWhen(d.created_at))) + kv('Uploaded by', esc(d.uploaded_by || '—')) + kv('File', esc(d.original_filename || '—')) +
      kv('Size', size(d.size_bytes)) +
      kv('Status', d.archived_at ? pill('p-grey', 'Archived') : d.is_current ? pill('p-ok', 'Current') : pill('p-warn', 'Superseded')) +
      (d.description ? '<div class="sec-h">Description</div><p class="small">' + esc(d.description) + '</p>' : '');
    h += '<div class="sec-h">File</div><div style="display:flex;gap:8px;flex-wrap:wrap">' +
      '<button class="btn btn-gold" data-open="document" data-id="' + esc(d.id) + '">Open document</button>' +
      '<button class="btn" data-open="document" data-download data-id="' + esc(d.id) + '">Download</button>' +
      (d.is_current ? '<button class="btn" id="dv-edit">Edit details</button>' : '') +
      (d.is_current && !d.archived_at ? '<button class="btn" id="dv-replace">Replace with a new version</button>' : '') + '</div>' +
      '<p class="small muted" style="margin-top:8px">The link expires in ' + SIGNED_URL_TTL + ' seconds and is minted when you click, not when this page loads.</p>';
    if (newer.length) h += '<div class="alert warn"><strong>A newer version exists.</strong> This row is kept so the history stays intact.</div>';
    h += '<div class="sec-h">Version history</div>' + (chain.length > 1 || newer.length ? '<ul class="tl">' + chain.map(function (v, i) {
      return '<li class="' + (i === 0 ? 'on' : '') + '"><div class="w">Version ' + v.version_no + (v.version ? ' · ' + esc(v.version) : '') +
        (v.id === d.id ? ' (this one)' : '') + '</div><div class="t">' + esc(pWhen(v.created_at)) + (v.uploaded_by ? ' · ' + esc(v.uploaded_by) : '') + '</div></li>';
    }).join('') + '</ul>' : '<p class="small muted">This is the only version.</p>');
    h += '<div class="sec-h">Archive</div><p class="small muted">Documents are archived, not deleted, so a record of what was in force is never lost.</p>' +
      '<button class="btn ' + (d.archived_at ? '' : 'btn-bad') + '" id="dv-arch">' + (d.archived_at ? 'Restore from archive' : 'Archive this document') + '</button>';
    drawer(d.title, LABEL[d.category] || d.category, h);
    wireDownloads();
    $('#dv-arch').onclick = function () {
      var to = !d.archived_at;
      if (to && !confirm('Archive this document? It stays on file and can be restored.')) return;
      api('cs_choice_office_doc_set_archived', { p_id: d.id, p_archived: to }).then(function () {
        closeDrawer(); toast(to ? 'Document archived.' : 'Document restored.'); refresh();
      }).catch(function (x) { toast(x.message); });
    };
    var ed = $('#dv-edit'); if (ed) ed.onclick = function () { openEditMeta(d); };
    var rp = $('#dv-replace'); if (rp) rp.onclick = function () { openReplace(d); };
  }
  function openEditMeta(d) {
    drawer('Edit details', d.title,
      '<div class="f"><label>Title</label><input id="dm-title" maxlength="200" value="' + esc(d.title) + '"></div>' +
      '<div class="f"><label>Description</label><textarea id="dm-desc" maxlength="2000">' + esc(d.description || '') + '</textarea></div>' +
      '<div class="f"><label>Folder</label><select id="dm-cat">' + FOLDERS.map(function (f) {
        return '<option value="' + f[0] + '"' + (d.category === f[0] ? ' selected' : '') + '>' + esc(f[1]) + '</option>'; }).join('') + '</select></div>' +
      '<div class="f-row"><div class="f"><label>Version</label><input id="dm-ver" maxlength="40" value="' + esc(d.version || '') + '"></div>' +
      '<div class="f"><label>Effective date</label><input type="date" id="dm-eff" value="' + esc(d.effective_date || '') + '"></div></div>' +
      '<p class="err" id="dm-err"></p><button class="btn btn-gold" id="dm-save" style="width:100%;justify-content:center">Save details</button>' +
      '<p class="small muted" style="margin-top:10px">Editing details never touches the stored file. To change the file itself, use Replace with a new version.</p>');
    $('#dm-save').onclick = function () {
      var t = $('#dm-title').value.trim();
      if (!t) { $('#dm-err').textContent = 'A document needs a title.'; return; }
      var btn = $('#dm-save'); btn.disabled = true; btn.textContent = 'Saving…';
      api('cs_choice_office_doc_edit', { p_id: d.id, p_title: t, p_description: $('#dm-desc').value.trim() || null, p_category: $('#dm-cat').value,
        p_version: $('#dm-ver').value.trim() || null, p_effective: $('#dm-eff').value || null }).then(function () {
        closeDrawer(); toast('Details saved.'); refresh();
      }).catch(function (x) { btn.disabled = false; btn.textContent = 'Save details'; $('#dm-err').textContent = 'Could not save — ' + x.message; });
    };
  }
  function openReplace(d) {
    var picked = null;
    drawer('Replace with a new version', d.title,
      '<div class="alert info"><strong>Nothing is deleted.</strong> The current file stays on record as version ' + d.version_no +
      '. The new file becomes version ' + (d.version_no + 1) + '.</div>' +
      '<div class="drop" id="dr-drop"><strong>Drop the new file here</strong>or click to choose</div>' +
      '<input type="file" id="dr-file" class="hide" accept="' + DOC_ACCEPT + '"><div class="filelist" id="dr-list"></div>' +
      '<div class="f-row" style="margin-top:12px"><div class="f"><label>Version label</label><input id="dr-ver" maxlength="40" placeholder="e.g. ' +
      esc(String(d.version_no + 1)) + '.0"></div><div class="f"><label>Effective date</label><input type="date" id="dr-eff"></div></div>' +
      '<p class="err" id="dr-err"></p><div class="prog hide" id="dr-prog"><i></i></div>' +
      '<button class="btn btn-gold" id="dr-save" style="width:100%;justify-content:center" disabled>Save new version</button>');
    wireDrop('dr-drop', 'dr-file', function (files) {
      picked = files[0];
      $('#dr-list').innerHTML = '<div class="filerow"><span class="nm">' + esc(picked.name) + '</span><span class="sz">' + size(picked.size) + '</span></div>';
      $('#dr-save').disabled = false;
    });
    $('#dr-save').onclick = function () {
      var err = $('#dr-err'), btn = $('#dr-save');
      if (!picked) { err.textContent = 'Choose the replacement file.'; return; }
      if (fileProblem(picked, 'document')) { err.textContent = fileProblem(picked, 'document'); return; }
      btn.disabled = true; btn.textContent = 'Uploading…';
      var prog = $('#dr-prog'); prog.classList.remove('hide');
      var bar = prog.querySelector('i');
      upload('document', picked, function (p) { bar.style.width = p + '%'; }).then(function (path) {
        return api('cs_choice_office_doc_new_version', { p_id: d.id, p_upload: path, p_version: $('#dr-ver').value.trim() || null, p_effective: $('#dr-eff').value || null });
      }).then(function () {
        closeDrawer(); toast('New version saved. The previous version is still on record.'); refresh();
      }).catch(function (e) {
        btn.disabled = false; btn.textContent = 'Save new version'; prog.classList.add('hide');
        err.textContent = 'Could not save — ' + (e.message || 'try again');
      });
    };
  }

  var TABS = { talks: tbTalks, history: tbHistory, training: tbTraining, documents: tbDocuments };

  /* ---------------------------------------------------------------- routing */
  function currentTab() {
    var t = (location.hash || '').replace('#', '').split('/')[0] || 'overview';
    return t === 'overview' || TABS[t] ? t : 'overview';
  }
  function route() {
    var t = currentTab();
    $$('#nav a').forEach(function (a) { a.className = a.getAttribute('data-tab') === t ? 'on' : ''; });
    closeDrawer();
    var fresh = function (at) { return !at || Date.now() - at > 120000; };
    var job;
    if (t === 'overview') {
      if (!S.data) paint('<p class="muted" style="padding:30px 0">Loading…</p>');
      job = load(fresh(S.loadedAt)).then(function (d) { if (currentTab() === t) pgOverview(d); });
    } else {
      if (!T.data) paint('<p class="muted" style="padding:30px 0">Loading…</p>');
      job = loadTabs(fresh(T.at)).then(function (d) { if (currentTab() === t) TABS[t](d); });
    }
    job.catch(function (e) {
      if (e.refused) { signedOut('ended'); return; }
      paint('<div class="alert"><strong>Could not load this section.</strong><br>' + esc(e.message) +
        '<br><button class="btn btn-sm" id="retry" style="margin-top:8px">Try again</button></div>');
      var b = $('#retry'); if (b) b.onclick = function () { S.data = null; T.data = null; route(); };
    });
  }
  function enter(s) {
    $('#gate').classList.add('hide');
    $('#app').classList.remove('hide');
    var u = typeof s.user === 'string' ? s.user : (s.user && s.user.name) || '';
    $('#who').textContent = s.name || u || 'Office';
    $('#whorole').textContent = 'Greiner office sign in';
    $('#nav').innerHTML = SECTIONS.map(function (x) {
      return '<a data-tab="' + x[0] + '" href="#' + x[0] + '">' + esc(x[1]) + '</a>';
    }).join('');
    route();
  }
  function msg(t, cls) { var m = $('#gmsg'); m.textContent = t; m.className = 'msg ' + (cls || ''); }
  function signedOut(why) {
    try { sessionStorage.removeItem(SKEY); } catch (e) {}
    S.data = null; T.data = null; closeDrawer(); $('#main').innerHTML = '';
    $('#app').classList.add('hide'); $('#gate').classList.remove('hide');
    msg(why === 'ended' ? 'Your session ended, or this code does not open the Choice dashboard. Sign in with your office code.'
      : why === 'bye' ? 'You are signed out.' : 'Enter your office code.', why === 'ended' ? 'err' : why === 'bye' ? 'ok' : '');
  }

  function signIn() {
    var f = $('#gcode'), b = $('#gsend');
    var code = (f.value || '').trim();
    if (!code) { msg('Enter your office code.', 'err'); return; }
    f.disabled = b.disabled = true; msg('Checking…');
    rpc('cs_portal_login', { p_slug: CFG.slug || 'greiner', p_pin: code }).then(function (res) {
      f.value = '';
      if (!res || !res.ok || !res.session) { msg((res && res.error) || 'That code did not work.', 'err'); return; }
      var full = res.session;
      /* Swap the Greiner sign in for a Choice ticket. The server ends the Greiner sign in during the swap; the page
         also signs it out in every case, so it never outlives this moment. */
      var end = function () { return rpc('cs_portal_logout', { p_token: full }).catch(function () {}); };
      return rpc('cs_choice_office_ticket', { p_token: full }).then(function (t) {
        end();
        if (!t || !t.ok || !t.ticket) throw new Error('unavailable');
        var keep = { ticket: t.ticket, expires_at: t.expires_at, name: t.name || (typeof res.user === 'string' ? res.user : '') };
        try { sessionStorage.setItem(SKEY, JSON.stringify(keep)); } catch (e) {}
        S.data = null;
        return load(true).then(function () { enter(keep); }, function () { msg('Signed in, but the dashboard could not load. Try again.', 'err'); });
      }, function (e) {
        end();
        msg(e.refused ? 'This code does not open the Choice dashboard.' : 'Sign in is not available right now. Try again shortly.', 'err');
      });
    }).catch(function () { msg('Sign in is not available right now. Try again shortly.', 'err'); })
      .then(function () { f.disabled = b.disabled = false; });
  }
  function signOut() {
    var s = getSession(), b = $('#gout'); b.disabled = true;
    var done = function () { b.disabled = false; signedOut('bye'); };
    if (!s) { done(); return; }
    rpc('cs_choice_office_signout', { p_ticket: s.ticket }).then(done, done);
  }

  $('#gform').onsubmit = function (e) { e.preventDefault(); signIn(); };
  $('#gout').onclick = signOut;
  window.addEventListener('hashchange', function () { if (getSession() && !$('#app').classList.contains('hide')) route(); });
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(CFG.url || '') && !CFG.allowLocal) {
    msg('This page is not set up yet.', 'err'); $('#gcode').disabled = $('#gsend').disabled = true;
  } else {
    var s0 = getSession();
    if (s0) enter(s0);
  }
})();
