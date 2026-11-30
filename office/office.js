/* Choice Safety office dashboard. Same look and sections as Peine's office page.
 * Sign in: the Greiner office code (cs_portal_login, slug greiner), swapped at once for a 12 hour Choice ticket
 * (cs_choice_office_ticket). The swap ends the Greiner sign in on the server, and only the ticket is kept, in this
 * tab only (sessionStorage). The ticket opens nothing but cs_choice_office, which returns Choice rows only and checks
 * the person again on every call. Nothing on this page changes any record. No phone numbers, emails, codes or links
 * are ever shown. */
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
        if (!r.ok) { var e = new Error((j && j.message) || 'Request failed'); e.refused = /invalid token|invalid ticket|insufficient scope|not allowed/.test(e.message); throw e; }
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

  /* ---------------------------------------------------------------- Toolbox Talks */
  function pgTalks(d) {
    var tw = thisWeek(d);
    var html = head('Toolbox Talks', 'This week’s talk and every text that goes with it.');
    if (!tw) { paint(html + panel('This week', '', '<div class="empty">No talk is set for the week of ' + esc(day(d.current_week)) + ' yet.</div>')); return; }
    html += '<div class="cards">' +
      kpi(tw.title, 'talk', 'Format: ' + fmtName(tw.format), 'c-grey', true) +
      kpi(day(tw.week_start), 'week of', 'Monday', 'c-grey') + '</div>';
    var rows = (tw.links || []).map(function (l) {
      return '<tr>' + td('Who', '<span class="t-main">' + esc(l.name) + '</span>') + td('Role', esc(roleName(l))) +
        td('Talk text', textStatus(firstText(l, 'talk'))) +
        td('Reminder', l.role === 'observer' ? pill('p-grey', 'None') : textStatus(firstText(l, 'reminder'))) +
        td('Opened', l.opened_at ? esc(when(l.opened_at)) : pill('p-grey', 'Not yet')) +
        td('Recorded', l.role === 'observer' ? pill('p-grey', 'Views only') : l.recorded_at ? pill('p-ok', when(l.recorded_at)) : pill('p-grey', 'Not yet')) + '</tr>';
    });
    html += panel('Who gets it', 'Supervisors record the talk for their crew. A 10:00 AM reminder goes only if nobody has recorded it.',
      table([{ t: 'Who' }, { t: 'Role' }, { t: 'Talk text' }, { t: 'Reminder' }, { t: 'Opened' }, { t: 'Recorded' }], rows, 'Nobody gets this talk yet.', 'hist'), true);
    var r = recordOf(tw);
    if (r) html += panel('Crew on the list', 'Recorded by ' + recordedBy(tw) + ', ' + when(r.recorded_at), attendeeList(crewOf(tw)));
    paint(html);
  }
  function attendeeList(a) {
    a = a || [];
    if (!a.length) return '<div class="empty">No names on this record.</div>';
    return '<div class="att">' + a.map(function (n) { return '<span class="pill p-grey">' + esc(n) + '</span>'; }).join(' ') + '</div>';
  }

  /* ---------------------------------------------------------------- History */
  function pgHistory(d) {
    var list = weeks(d);
    var rows = list.map(function (w, i) {
      var r = recordOf(w);
      return '<tr class="click" data-w="' + i + '">' + td('Week of', '<span class="t-main">' + esc(day(w.week_start)) + '</span>') +
        td('Talk', esc(w.title)) + td('Format', esc(fmtName(w.format))) +
        td('Status', weekPill(d, w, r)) +
        td('Recorded by', r ? esc(recordedBy(w)) : '') + td('When', r ? esc(when(r.recorded_at)) : '') +
        td('Crew', r ? String(crewCount(w)) : '', 'r num') + '</tr>';
    });
    paint(head('History', 'Every week Choice got a Toolbox Talk, newest first. Tap a week to see the crew list.') +
      panel('All weeks', plural(list.length, 'week'), table([{ t: 'Week of' }, { t: 'Talk' }, { t: 'Format' }, { t: 'Status' },
        { t: 'Recorded by' }, { t: 'When' }, { t: 'Crew', r: 1 }], rows, 'No Toolbox Talk has been sent to Choice yet.', 'hist'), true));
    $$('tr[data-w]').forEach(function (tr) {
      tr.onclick = function () { openWeek(list[Number(tr.getAttribute('data-w'))]); };
    });
  }
  function openWeek(w) {
    var rs = records(w);
    var body = '<div class="sec-h">Recorded</div>' +
      (rs.length ? rs.map(function (r) { return '<div class="small">' + esc((r.presenter || r.name) + ', ' + when(r.recorded_at)) + '</div>'; }).join('')
         : '<div class="small muted">Nobody recorded this week.</div>') +
      '<div class="sec-h">Crew on the list (' + crewCount(w) + ')</div>' + (rs.length ? attendeeList(crewOf(w)) : '<div class="small muted">None.</div>') +
      '<div class="sec-h">Who got the talk</div>' +
      table([{ t: 'Who' }, { t: 'Role' }, { t: 'Opened' }, { t: 'Recorded' }], (w.links || []).map(function (l) {
        return '<tr><td>' + esc(l.name) + '</td><td>' + esc(roleName(l)) + '</td><td>' + (l.opened_at ? esc(when(l.opened_at)) : 'Not opened') +
          '</td><td>' + (l.role === 'observer' ? 'Views only' : l.recorded_at ? esc(when(l.recorded_at)) : 'No') + '</td></tr>';
      }), 'Nobody.');
    drawer(w.title, 'Week of ' + day(w.week_start), body);
  }

  /* ---------------------------------------------------------------- Training */
  function pgTraining(d) {
    /* One count per week a person was on any supervisor's list that week. */
    var wks = weeks(d).filter(function (w) { return records(w).length; }).map(function (w) {
      var names = {}; crewOf(w).forEach(function (n) { names[n.toLowerCase()] = 1; });
      return { names: names, at: recordOf(w).recorded_at };
    });
    var crew = d.crew || [];
    var rows = crew.map(function (c) {
      var key = String(c.name || '').trim().toLowerCase(), n = 0, last = null;
      wks.forEach(function (x) {
        if (x.names[key]) { n++; if (!last || new Date(x.at) > new Date(last)) last = x.at; }
      });
      return '<tr>' + td('Name', '<span class="t-main">' + esc(c.name) + '</span>') + td('Role', esc(c.classification || '')) +
        td('Talks attended', String(n), 'r num') + td('Last talk', last ? esc(dayTs(last)) : pill('p-grey', 'None yet')) + '</tr>';
    });
    var certs = (d.training || []).map(function (t) {
      return '<tr>' + td('Name', esc(t.worker)) + td('Training', esc(t.cert_type)) + td('Issued', esc(day(t.issued))) + td('Expires', esc(day(t.expires))) + '</tr>';
    });
    paint(head('Training', 'The Choice crew list and the Toolbox Talks each person was on.') +
      panel('Crew', plural(crew.length, 'person', 'people') + ' on the Choice crew list',
        table([{ t: 'Name' }, { t: 'Role' }, { t: 'Talks attended', r: 1 }, { t: 'Last talk' }], rows, 'No crew list on file for Choice yet.', 'hist'), true) +
      panel('Training records', 'Certifications and cards', table([{ t: 'Name' }, { t: 'Training' }, { t: 'Issued' }, { t: 'Expires' }], certs,
        'No training records on file for Choice yet.', 'hist'), true));
  }

  /* ---------------------------------------------------------------- Documents */
  function pgDocuments(d) {
    var rows = (d.documents || []).map(function (x) {
      return '<tr>' + td('Title', '<span class="t-main">' + esc(x.title) + '</span>') + td('Type', esc(x.category || '')) +
        td('For week of', esc(day(x.planned_week))) + td('Uploaded', esc(dayTs(x.uploaded_at))) +
        td('File', esc(x.filename || '')) + td('Size', esc(size(x.size_bytes)), 'r num') + '</tr>';
    });
    paint(head('Documents', 'Toolbox Talk files uploaded for Choice on the Greiner office page.') +
      panel('Uploads', plural(rows.length, 'document'), table([{ t: 'Title' }, { t: 'Type' }, { t: 'For week of' }, { t: 'Uploaded' },
        { t: 'File' }, { t: 'Size', r: 1 }], rows, 'No documents uploaded for Choice yet.', 'hist'), true));
  }

  var PAGES = { overview: pgOverview, talks: pgTalks, history: pgHistory, training: pgTraining, documents: pgDocuments };

  /* ---------------------------------------------------------------- routing */
  function route() {
    var t = (location.hash || '').replace('#', '') || 'overview';
    if (!PAGES[t]) t = 'overview';
    $$('#nav a').forEach(function (a) { a.className = a.getAttribute('data-tab') === t ? 'on' : ''; });
    closeDrawer();
    if (!S.data) paint('<p class="muted" style="padding:30px 0">Loading…</p>');
    load(!S.loadedAt || Date.now() - S.loadedAt > 120000).then(function (d) { PAGES[t](d); }).catch(function (e) {
      if (e.refused) { signedOut('ended'); return; }
      paint('<div class="alert"><strong>Could not load this section.</strong><br>' + esc(e.message) +
        '<br><button class="btn btn-sm" id="retry" style="margin-top:8px">Try again</button></div>');
      var b = $('#retry'); if (b) b.onclick = function () { S.data = null; route(); };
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
    S.data = null; closeDrawer(); $('#main').innerHTML = '';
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
