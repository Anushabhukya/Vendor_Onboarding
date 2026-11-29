/* User interface: new submission, live run / case view, dashboard, rules. */
(function () {
  var VO = globalThis.VO, S = VO.store, R = VO.ref;
  var main = document.getElementById('main');
  var live = null;          // the run in progress, if any
  var draft = emptyDraft(); // form state
  var ui = { filter: 'all', query: '', open: {}, version: {}, confirmReset: false, error: '' };

  function emptyDraft() { return { documents: [], data: null, caseId: null }; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function copy(o) { return JSON.parse(JSON.stringify(o)); }
  function when(iso) { return new Date(iso).toLocaleString(undefined, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }); }
  function countryName(c) { return (R.COUNTRIES[c] && R.COUNTRIES[c].name) || R.OTHER_COUNTRIES[c] || c || 'Not given'; }
  function chip(st) { return '<span class="chip chip-' + st + '">' + S.LABEL[st] + '</span>'; }
  var MARK = { pass: ['✓', 'Passed'], warn: ['!', 'Attention'], fail: ['✕', 'Failed'], info: ['i', 'Note'] };
  var SEV = { fix: 'Vendor to fix', review: 'Needs a person', reject: 'Hard stop' };
  function toast(t) { var el = document.getElementById('toast'); el.textContent = t; el.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(function () { el.classList.remove('show'); }, 2600); }

  /* ---------- routing ---------- */
  function route() {
    var h = location.hash.slice(1) || 'new';
    ui.confirmReset = false; ui.error = '';
    document.querySelectorAll('nav a').forEach(function (a) { var on = a.getAttribute('href') === '#' + (h.indexOf('case-') === 0 || h === 'run' ? 'dashboard' : h); a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    render(); window.scrollTo(0, 0);
  }
  function render() {
    var h = location.hash.slice(1) || 'new';
    if (h === 'run') main.innerHTML = live ? liveView() : empty('No run in progress.');
    else if (h.indexOf('case-') === 0) main.innerHTML = caseView(h.slice(5));
    else if (h === 'dashboard') main.innerHTML = dashboard();
    else if (h === 'rules') main.innerHTML = rules();
    else main.innerHTML = newView();
    if (!S.isPersistent()) main.insertAdjacentHTML('afterbegin', '<p class="notice">This browser is blocking storage, so history will be lost when you close the tab.</p>');
  }
  function go(h) { if (location.hash === '#' + h) route(); else location.hash = h; }
  function empty(t) { return '<div class="empty"><p>' + esc(t) + '</p><a class="btn primary" href="#new">Start a submission</a></div>'; }

  /* ---------- new submission ---------- */
  function newView() {
    var d = draft, busy = live && !live.done ? ' disabled' : '';
    var docs = d.documents.map(function (doc, i) {
      return '<li><span class="file">' + esc(doc.name) + '</span><button type="button" class="btn small" data-act="remove-doc" data-id="' + i + '">Remove</button></li>';
    }).join('');

    var upload = '<section id="upload"><div class="head"><h1>' + (d.caseId ? 'Upload the corrected documents' : 'Upload vendor documents') + '</h1><p>No typing. Company and bank details are read from the registration form, then checked against the other documents.</p></div>' +
      (d.caseId ? '<div class="notice strong"><strong>Resubmitting ' + d.caseId + '.</strong> Upload the full corrected set. <button class="btn small" data-act="clear">Cancel resubmission</button></div>' : '') +
      (ui.error ? '<p class="error" role="alert">' + esc(ui.error) + '</p>' : '') +
      '<div class="drop" id="drop"><p><strong>Drop files here</strong> or</p><label class="btn primary" for="doc-files">Choose files</label><input class="vh" type="file" id="doc-files" multiple accept=".pdf,.txt,.json,.png,.jpg,.jpeg">' +
      '<p class="hint">Include the Vendor Registration Form, bank proof, tax certificate or W-9, and, where they apply, the PAN card and certificate of incorporation. Send separate files or one combined PDF. Text-based PDF or .txt, up to 5 MB each.</p></div>' +
      '<ul class="docs">' + (docs || '<li class="none">No files selected.</li>') + '</ul>' +
      (d.data ? '<p class="hint">Vendor details were also loaded from the JSON file.</p>' : '') +
      '<div class="submit"><button type="button" class="btn primary large" data-act="run-upload"' + (busy || (d.documents.length || d.data ? '' : ' disabled')) + '>Run verification</button>' + (d.documents.length || d.data ? '<button class="btn" data-act="clear">Clear files</button>' : '') + '<label class="toggle"><input type="checkbox" id="pace"' + (S.load().pace ? ' checked' : '') + '> Pause between stages so each one can be followed</label></div></section>';

    return upload;
  }

  /* ---------- pipeline rendering ---------- */
  function checkList(checks) {
    return '<ul class="checks">' + checks.map(function (k) {
      return '<li class="check ' + k.status + '"><span class="mark" role="img" aria-label="' + MARK[k.status][1] + '">' + MARK[k.status][0] + '</span><div><strong>' + esc(k.label) + '</strong>' + (k.severity ? '<span class="sev sev-' + k.severity + '">' + SEV[k.severity] + '</span>' : '') + '<p>' + esc(k.detail) + '</p></div></li>';
    }).join('') + '</ul>';
  }
  function worst(checks) {
    if (checks.some(function (k) { return k.status === 'fail'; })) return 'fail';
    if (checks.some(function (k) { return k.status === 'warn'; })) return 'warn';
    return 'pass';
  }
  function stageRow(i, def, result, state, open) {
    var n = result ? result.checks.length : 0;
    var issues = result ? result.checks.filter(function (k) { return k.status === 'warn' || k.status === 'fail'; }).length : 0;
    var cls = result ? worst(result.checks) : state;
    var summary = result ? (issues ? issues + ' of ' + n + ' need attention' : n + ' check' + (n === 1 ? '' : 's') + ' OK') : state === 'running' ? 'Running…' : 'Waiting';
    if (result && def.id === 'decision') summary = esc(result.checks[0].label);
    if (result && def.id === 'comms') summary = n + ' drafted';
    return '<li class="stage ' + cls + '"><button type="button" class="stage-head" data-act="toggle" data-id="' + i + '" aria-expanded="' + !!open + '"' + (result ? '' : ' disabled') + '><span class="num">' + (state === 'running' && !result ? '<span class="spin"></span>' : i + 1) + '</span><span class="stage-name"><strong>' + esc(def.name) + '</strong><small>' + esc(def.blurb) + '</small></span><span class="stage-sum">' + summary + (result ? '<small>' + result.ms + ' ms</small>' : '') + '</span></button>' + (result && open ? checkList(result.checks) : '') + '</li>';
  }
  function liveView() {
    var done = live.results.filter(Boolean).length, total = VO.engine.STAGES.length;
    return '<div class="case-head"><div><p class="crumb">Live run</p><h1>' + esc(live.name) + '</h1></div><span class="chip chip-run">Stage ' + Math.min(done + 1, total) + ' of ' + total + '</span></div>' +
      '<div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="' + total + '" aria-valuenow="' + done + '"><i style="width:' + (done / total * 100) + '%"></i></div>' +
      '<ol class="stages">' + VO.engine.STAGES.map(function (s, i) { /* Keep the newest stage and any problem stage open, so the running step stays on screen. */
        var r = live.results[i], open = live.opened[i];
        if (r && open === undefined) open = i === done - 1 || r.checks.some(function (k) { return k.severity; }) && r.id !== 'decision';
        return stageRow(i, s, r, live.current === i ? 'running' : 'waiting', r && open); }).join('') + '</ol>';
  }

  function caseView(id) {
    var c = S.load().cases[id];
    if (!c) return empty('That case is not in this browser’s history.');
    var vn = ui.version[id] || c.versions.length, run = c.versions[vn - 1], isLatest = vn === c.versions.length;
    var d = run.decision, st = S.status(run), co = run.submission.company, eff = run.review;

    var head = '<div class="case-head"><div><p class="crumb"><a href="#dashboard">Dashboard</a> / ' + id + '</p><h1>' + esc(co.legalName || 'Unnamed vendor') + '</h1><p class="meta">' + esc(countryName(co.country)) + ' · ' + when(run.at) + '</p></div>' + chip(st) + '</div>';
    var tabs = c.versions.length > 1 ? '<div class="tabs">' + c.versions.map(function (v, i) { return '<button class="btn small' + (i + 1 === vn ? ' on' : '') + '" data-act="version" data-case="' + id + '" data-id="' + (i + 1) + '">Version ' + (i + 1) + ' · ' + S.LABEL[S.status(v)] + '</button>'; }).join('') + '</div>' : '';

    var reasons = d.reasons.map(function (r) {
      var sev = r.severity || 'review', text = SEV[sev];
      if (d.status === 'rejected' && sev === 'review') { sev = 'reject'; text = VO.engine.HIGH_RISK[r.signal] ? 'Fraud signal' : 'Also found'; }
      return '<li><span class="sev sev-' + sev + '">' + text + '</span><div><strong>' + esc(r.label) + '</strong><p>' + esc(r.detail) + '</p></div></li>';
    }).join('');
    var diff = d.diff ? '<div class="diff"><p><strong>Since version ' + (vn - 1) + ':</strong> ' + d.diff.resolved.length + ' resolved, ' + d.diff.open.length + ' still open, ' + d.diff.added.length + ' new.</p>' + (d.diff.resolved.length ? '<ul>' + d.diff.resolved.map(function (x) { return '<li>Resolved: ' + esc(x) + '</li>'; }).join('') + '</ul>' : '') + '</div>' : '';
    var verdict = '<section class="verdict v-' + st + '"><h2>' + esc(eff ? eff.action + ' by ' + eff.by : d.headline) + '</h2><p class="rule">' + (eff ? '“' + esc(eff.note) + '” The pipeline had said: ' : 'Why: ') + esc(d.rule) + '</p>' +
      (st === 'approved' ? '<p>Vendor ID <code>' + esc((eff || d).vendorId) + '</code> added to the vendor master.</p>' : '') + (reasons ? '<ul class="reasons">' + reasons + '</ul>' : '') + diff +
      (isLatest && st === 'vendor' ? '<div class="row"><button class="btn primary" data-act="resubmit" data-id="' + id + '">Record the vendor’s resubmission</button></div>' : '') + '</section>';

    var reviewBox = isLatest && st === 'internal' ? '<section class="panel review"><h2>Your decision</h2><label class="field" for="rv-name"><span>Your name</span><input id="rv-name" value="' + esc(S.load().reviewer) + '"></label><label class="field" for="rv-note"><span>Reason (saved to the audit trail)</span><textarea id="rv-note" rows="3"></textarea></label>' +
      (ui.error ? '<p class="error" role="alert">' + esc(ui.error) + '</p>' : '') + '<div class="row"><button class="btn primary" data-act="review" data-kind="approve" data-id="' + id + '"' + (d.counts.fix ? ' disabled' : '') + '>Approve</button><button class="btn" data-act="review" data-kind="return" data-id="' + id + '">Send back to vendor</button><button class="btn danger" data-act="review" data-kind="reject" data-id="' + id + '">Reject</button></div>' + (d.counts.fix ? '<p class="hint">Approve is locked while the vendor has ' + d.counts.fix + ' item(s) to correct. Sending back includes your reason in the email.</p>' : '<p class="hint">Sending back includes your reason in the vendor email.</p>') + '</section>' : '';

    var msgs = '<section class="panel"><h2>Messages</h2>' + run.messages.map(function (m, i) {
      return '<article class="msg ' + m.audience + '"><p class="to">' + (m.audience === 'vendor' ? 'Email to vendor' : 'Internal only') + ' · ' + esc(m.to) + '</p><h3>' + esc(m.subject) + '</h3><pre>' + esc(m.body) + '</pre><div class="row"><button class="btn small" data-act="copy-msg" data-case="' + id + '" data-id="' + i + '">Copy</button>' + (m.audience === 'vendor' && m.to.indexOf('@') > 0 && !window.VO_EMBED ? '<a class="btn small" href="mailto:' + encodeURIComponent(m.to) + '?subject=' + encodeURIComponent(m.subject) + '&body=' + encodeURIComponent(m.body) + '">Open in mail app</a>' : '') + (m.sentAt ? '<span class="sent">Marked sent ' + when(m.sentAt) + '</span>' : isLatest ? '<button class="btn small" data-act="sent" data-case="' + id + '" data-id="' + i + '">Mark as sent</button>' : '') + '</div></article>';
    }).join('') + '<p class="hint">Messages are drafted, not sent automatically.</p></section>';

    var key = id + ':' + vn;
    var stages = '<section><h2>How the decision was reached</h2><ol class="stages">' + run.stages.map(function (r, i) {
      var o = ui.open[key + ':' + i]; if (o === undefined) o = r.checks.some(function (k) { return k.severity; }) && r.id !== 'decision';
      return stageRow(i, VO.engine.STAGES[i], r, 'done', o);
    }).join('') + '</ol></section>';

    var sub = run.submission;
    function rows(o) { return Object.keys(o).filter(function (k) { return o[k]; }).map(function (k) { return '<div><dt>' + esc(k.replace(/([A-Z])/g, ' $1').toLowerCase()) + '</dt><dd>' + esc(o[k]) + '</dd></div>'; }).join(''); }
    var data = '<section class="panel"><h2>Submitted data</h2><details><summary>Company and bank fields</summary><dl>' + rows(sub.company) + rows(sub.bank) + '</dl></details>' + sub.documents.map(function (x) { return '<details><summary>' + esc(x.name) + ' <small>' + esc(R.DOC_TYPES[x.type]) + '</small></summary>' + (x.readError ? '<p class="error">' + esc(x.readError) + '</p>' : '<pre>' + esc(x.text || '(no text)') + '</pre>') + '</details>'; }).join('') + '</section>';
    var audit = '<section class="panel"><h2>Audit trail</h2><ol class="audit">' + c.audit.map(function (a) { return '<li><time>' + when(a.at) + '</time><div><strong>' + esc(a.action) + '</strong><span>' + esc(a.actor) + ' · v' + a.version + '</span>' + (a.note ? '<p>' + esc(a.note) + '</p>' : '') + '</div></li>'; }).join('') + '</ol></section>';

    return head + tabs + verdict + '<div class="cols"><div>' + stages + '</div><div class="side">' + reviewBox + msgs + data + audit + '</div></div>';
  }

  /* ---------- dashboard ---------- */
  function filtered() {
    var q = ui.query.toLowerCase();
    return S.cases().filter(function (c) {
      var r = S.latest(c);
      if (ui.filter !== 'all' && S.status(r) !== ui.filter) return false;
      return !q || (c.caseId + ' ' + r.submission.company.legalName + ' ' + r.decision.headline).toLowerCase().indexOf(q) >= 0;
    });
  }
  function tableRows() {
    return filtered().map(function (c) {
      var r = S.latest(c), co = r.submission.company, st = S.status(r);
      return '<tr><td><a href="#case-' + c.caseId + '">' + c.caseId + '</a></td><td>' + esc(co.legalName || 'Unnamed vendor') + '<small>' + esc(countryName(co.country)) + '</small></td><td>' + chip(st) + '</td><td>' + esc(r.review ? r.review.action + ': ' + r.review.note : r.decision.headline) + '</td><td class="n">' + r.decision.reasons.length + '</td><td class="n">' + c.versions.length + '</td><td>' + when(c.audit[c.audit.length - 1].at) + '</td></tr>';
    }).join('') || '<tr><td colspan="7" class="none">No cases match.</td></tr>';
  }
  function dashboard() {
    var all = S.cases(), counts = { approved: 0, vendor: 0, internal: 0, rejected: 0 }, auto = 0, why = {};
    all.forEach(function (c) {
      var r = S.latest(c), st = S.status(r); counts[st]++;
      if (c.versions.length === 1 && r.decision.status === 'approved') auto++;
      if (st !== 'approved') r.decision.reasons.forEach(function (x) { why[x.label] = (why[x.label] || 0) + 1; });
    });
    var tools = all.length ? '<div class="row">' + (window.VO_EMBED ? '' : '<button class="btn" data-act="csv">Download CSV</button><button class="btn" data-act="json">Download audit JSON</button>') + '<button class="btn" data-act="copy-csv">Copy CSV</button>' + (ui.confirmReset ? '<button class="btn danger" data-act="reset-yes">Yes, erase all cases</button><button class="btn" data-act="reset-no">Keep them</button>' : '<button class="btn" data-act="reset">Reset data</button>') + '</div>' : '';
    if (!all.length) return '<div class="head"><h1>Dashboard</h1>' + tools + '</div>' + empty('No applications yet. Upload vendor documents to see history here.');
    var tiles = [['all', 'Applications', all.length], ['approved', 'Approved', counts.approved], ['vendor', 'Waiting on vendor', counts.vendor], ['internal', 'Needs review', counts.internal], ['rejected', 'Rejected', counts.rejected]];
    var top = Object.keys(why).sort(function (a, b) { return why[b] - why[a]; }).slice(0, 6);
    return '<div class="head"><h1>Dashboard</h1>' + tools + '</div><div class="tiles">' + tiles.map(function (t) { return '<button class="tile t-' + t[0] + (ui.filter === t[0] ? ' on' : '') + '" data-act="filter" data-id="' + t[0] + '" aria-pressed="' + (ui.filter === t[0]) + '"><b>' + t[2] + '</b><span>' + t[1] + '</span></button>'; }).join('') + '<div class="tile still"><b>' + Math.round(auto / all.length * 100) + '%</b><span>Approved with no human touch</span></div></div>' +
      '<div class="mix" role="img" aria-label="Outcome mix: ' + Object.keys(counts).map(function (k) { return S.LABEL[k] + ' ' + counts[k]; }).join(', ') + '">' + Object.keys(counts).map(function (k) { return counts[k] ? '<i class="m-' + k + '" style="flex:' + counts[k] + '"></i>' : ''; }).join('') + '</div>' +
      '<section><div class="head"><h2>Applications</h2><input id="search" type="search" placeholder="Search case, vendor or reason" value="' + esc(ui.query) + '" aria-label="Search applications"></div><div class="scroll"><table><thead><tr><th>Case</th><th>Vendor</th><th>Status</th><th>Main reason</th><th class="n">Findings</th><th class="n">Versions</th><th>Updated</th></tr></thead><tbody id="rows">' + tableRows() + '</tbody></table></div></section>' +
      (top.length ? '<section><h2>What is holding applications up</h2><ul class="bars">' + top.map(function (k) { return '<li><span>' + esc(k) + '</span><i><b style="width:' + (why[k] / why[top[0]] * 100) + '%"></b></i><em>' + why[k] + '</em></li>'; }).join('') + '</ul></section>' : '');
  }

  /* ---------- rules ---------- */
  function rules() {
    var P = R.POLICY;
    function table(head, rows) { return '<div class="scroll"><table><thead><tr>' + head.map(function (h) { return '<th>' + h + '</th>'; }).join('') + '</tr></thead><tbody>' + rows.map(function (r) { return '<tr>' + r.map(function (x) { return '<td>' + esc(x) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>'; }
    return '<div class="head"><h1>Rules and reference data</h1><p>The decision is made by these rules, in this order. No language model decides who gets paid.</p></div>' +
      '<section><h2>How findings become a status</h2>' + table(['Order', 'If', 'Status', 'Who acts'], [['1', 'Any hard stop: exact watchlist match, or exact duplicate vendor', 'Rejected', 'Nobody'], ['2', P.rejectAtHighRiskSignals + ' or more independent fraud signals', 'Rejected', 'Reviewer gets a call-back alert'], ['3', 'Any finding that needs judgement', 'Pending: internal review', 'Procurement'], ['4', 'Only items the vendor can correct', 'Pending: waiting on vendor', 'Vendor gets an itemised email'], ['5', 'Nothing found', 'Approved', 'Added to vendor master']]) + '<p class="hint">Fraud signals: ' + Object.keys(VO.engine.HIGH_RISK).map(function (k) { return VO.engine.HIGH_RISK[k]; }).join('; ') + '. Vendor emails never mention these.</p></section>' +
      '<section><h2>Input</h2><ul class="plain"><li>Vendor details come from a Vendor Registration Form: one “Label: value” per line, such as “Legal Name: …”. Nothing is typed into the app.</li><li>The form is what the vendor claims. Only the other documents count as proof.</li><li>Files can be separate or combined into one PDF, where each document starts on a new page with its title.</li></ul></section>' +
      '<section><h2>Pipeline stages</h2>' + table(['Stage', 'Question it answers'], VO.engine.STAGES.map(function (s) { return [s.name, s.blurb]; })) + '</section>' +
      '<section><h2>Country rules</h2>' + table(['Country', 'Tax ID check', 'Bank check', 'Documents'], [['India', 'GSTIN check character, PAN, CIN/LLPIN', 'IFSC format, account length', 'GST certificate, PAN card, bank proof'], ['United States', 'EIN format and prefix', 'ABA routing checksum', 'W-9, bank proof'], ['United Kingdom', 'VAT mod-97, company number', 'Sort code, 8-digit account', 'VAT certificate, bank proof'], ['Germany', 'VAT ID check digit, register number', 'IBAN mod-97, BIC', 'VAT confirmation, bank proof']]) + '<p class="hint">Companies and LLP/LLCs also need a certificate of incorporation. Bank proof must be under ' + P.bankProofMaxAgeDays + ' days old. Other countries always go to a person.</p></section>' +
      '<section><h2>Vendors on file</h2>' + table(['ID', 'Name', 'Country', 'Tax ID', 'Email domain'], S.master().map(function (v) { return [v.id, v.legalName, countryName(v.country), v.taxId, v.domain]; })) + '</section>' +
      '<section><h2>Watchlist (fictional)</h2>' + table(['Name', 'Country', 'List'], R.WATCHLIST.map(function (w) { return [w.name, countryName(w.country), w.list]; })) + '</section>' +
      '<section><h2>What this demo does not do</h2><ul class="plain"><li>It does not call government registries or banks, so a well-formed but invented ID can pass the checksum stage.</li><li>It reads text PDFs only. Scans, handwriting and fillable form fields are not read.</li><li>It checks what a document says, not whether the document is forged.</li><li>History is stored in this browser, not in a shared database.</li></ul></section>';
  }

  /* ---------- actions ---------- */
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  async function start(submission, opts) {
    if (live && !live.done) { toast('A run is already in progress.'); return null; }
    var pace = S.load().pace ? 700 : 0;
    live = { name: (submission.company && submission.company.legalName) || 'Reading documents…', results: [], opened: {}, current: 0, done: false };
    go('run');
    var show = function () { if (location.hash === '#run') render(); };
    try {
      var rec = await S.process(copy(submission), { caseId: opts.caseId, onStage: async function (i, phase, result) {
        if (phase === 'start') { live.current = i; show(); if (pace) await sleep(pace * 0.6); }
        else { live.results[i] = result; if (i === 0) live.name = result.vendor || 'Unnamed vendor'; show(); if (pace) await sleep(pace * 0.4); }
      } });
      live.done = true;
      delete ui.version[rec.caseId];
      if (location.hash === '#run') go('case-' + rec.caseId);
      else toast(rec.caseId + ' finished.');
      return rec;
    } catch (e) { live.done = true; ui.error = 'The run could not finish: ' + e.message; go('new'); main.insertAdjacentHTML('afterbegin', '<p class="error" role="alert">' + esc(ui.error) + '</p>'); return null; }
  }
  function loadDraft(sub, extra) {
    draft = Object.assign(emptyDraft(), { documents: copy(sub.documents), data: sub.fromDocuments || !sub.company ? null : copy({ company: sub.company, bank: sub.bank }) }, extra || {});
  }
  function readFile(f) {
    return new Promise(function (res) {
      if (f.size > 5 * 1024 * 1024) { toast(f.name + ' is over 5 MB and was skipped.'); return res(null); }
      var r = new FileReader(); r.onload = function () { res({ name: f.name, base64: String(r.result).split(',')[1] || '' }); }; r.onerror = function () { toast('Could not read ' + f.name); res(null); }; r.readAsDataURL(f);
    });
  }
  /* PDFs and text files are added to the list. A submission.json file brings its documents with it. */
  async function addFiles(list) {
    ui.error = '';
    var files = Array.prototype.slice.call(list);
    for (var i = 0; i < files.length; i++) {
      var f = files[i];
      if (!/\.json$/i.test(f.name)) { var doc = await readFile(f); if (doc) draft.documents.push(doc); continue; }
      try {
        var j = JSON.parse(await f.text());
        if (!j || !Array.isArray(j.documents)) throw new Error('it needs a "documents" list');
        draft.documents = draft.documents.concat(j.documents.filter(function (d) { return d && d.name; }));
        if (!j.fromDocuments && j.company && j.bank) draft.data = { company: j.company, bank: j.bank };
      } catch (err) { ui.error = 'Could not import ' + f.name + ': ' + err.message + '.'; }
    }
    render();
  }
  function csv() {
    var q = function (v) { v = String(v == null ? '' : v); if (/^[=+\-@]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
    return [['case', 'vendor', 'country', 'status', 'vendor_id', 'main_reason', 'findings', 'versions', 'reviewer', 'updated']].concat(S.cases().map(function (c) {
      var r = S.latest(c);
      return [c.caseId, r.submission.company.legalName, r.submission.company.country, S.LABEL[S.status(r)], (r.review || r.decision).vendorId || '', r.decision.headline, r.decision.reasons.map(function (x) { return x.label; }).join('; '), c.versions.length, r.review ? r.review.by : '', c.audit[c.audit.length - 1].at];
    })).map(function (row) { return row.map(q).join(','); }).join('\n');
  }
  function download(name, text, type) { var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: type })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000); }
  function clipboard(text) {
    var fail = function () { toast('Copy is blocked here. Select the text and copy it manually.'); };
    if (!navigator.clipboard) return fail();
    navigator.clipboard.writeText(text).then(function () { toast('Copied.'); }, fail);
  }

  document.addEventListener('click', async function (e) {
    var b = e.target.closest('[data-act]'); if (!b) return;
    var act = b.dataset.act, id = b.dataset.id;
    if (act === 'clear') { draft = emptyDraft(); ui.error = ''; render(); }
    else if (act === 'remove-doc') { draft.documents.splice(+id, 1); render(); }
    else if (act === 'run-upload') {
      if (!draft.documents.length && !draft.data) return;
      var opts = { caseId: draft.caseId }, input = draft.data
        ? { company: draft.data.company, bank: draft.data.bank, documents: draft.documents }
        : { fromDocuments: true, company: {}, bank: {}, documents: draft.documents };
      if (live && !live.done) return toast('A run is already in progress.');
      draft = emptyDraft(); start(input, opts);
    }
    else if (act === 'toggle') {
      if (location.hash === '#run' && live) { live.opened[id] = b.getAttribute('aria-expanded') !== 'true'; render(); }
      else { var cid = location.hash.slice(6), k = cid + ':' + (ui.version[cid] || S.load().cases[cid].versions.length) + ':' + id; ui.open[k] = b.getAttribute('aria-expanded') !== 'true'; var y = window.scrollY; render(); window.scrollTo(0, y); }
    }
    else if (act === 'version') { ui.version[b.dataset.case] = +id; render(); }
    else if (act === 'resubmit') { draft = Object.assign(emptyDraft(), { caseId: id }); go('new'); }
    else if (act === 'review') {
      var who = document.getElementById('rv-name').value, note = document.getElementById('rv-note').value;
      try { S.review(id, b.dataset.kind, who, note); ui.error = ''; render(); window.scrollTo(0, 0); toast('Decision recorded.'); }
      catch (err) { ui.error = err.message; render(); document.getElementById('rv-name').value = who; document.getElementById('rv-note').value = note; }
    }
    else if (act === 'copy-msg' || act === 'sent') {
      var cs = S.load().cases[b.dataset.case], vn = ui.version[cs.caseId] || cs.versions.length, m = cs.versions[vn - 1].messages[+id];
      if (act === 'copy-msg') clipboard('To: ' + m.to + '\nSubject: ' + m.subject + '\n\n' + m.body);
      else { m.sentAt = new Date().toISOString(); S.log(cs, S.load().reviewer || 'Procurement user', 'Marked message as sent', m.subject); S.save(); var yy = window.scrollY; render(); window.scrollTo(0, yy); }
    }
    else if (act === 'filter') { ui.filter = id; render(); }
    else if (act === 'csv') download('vendor-onboarding.csv', csv(), 'text/csv');
    else if (act === 'json') download('vendor-onboarding-audit.json', JSON.stringify(S.cases(), null, 2), 'application/json');
    else if (act === 'copy-csv') clipboard(csv());
    else if (act === 'reset') { ui.confirmReset = true; render(); }
    else if (act === 'reset-no') { ui.confirmReset = false; render(); }
    else if (act === 'reset-yes') { if (live && !live.done) return toast('Wait for the run to finish.'); S.reset(); ui = { filter: 'all', query: '', open: {}, version: {}, confirmReset: false, error: '' }; draft = emptyDraft(); live = null; render(); toast('All cases erased.'); }
  });

  document.addEventListener('input', function (e) {
    var t = e.target;
    if (t.id === 'search') { ui.query = t.value; document.getElementById('rows').innerHTML = tableRows(); }
  });

  document.addEventListener('change', function (e) {
    var t = e.target;
    if (t.id === 'pace') { S.load().pace = t.checked; S.save(); }
    else if (t.id === 'doc-files') addFiles(t.files);
  });

  /* Drag and drop. Without preventDefault the browser would open the file and leave the app. */
  document.addEventListener('dragover', function (e) { e.preventDefault(); });
  document.addEventListener('drop', function (e) {
    e.preventDefault();
    if (document.getElementById('drop') && e.dataTransfer && e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
  });

  window.addEventListener('hashchange', route);
  route();
})();
