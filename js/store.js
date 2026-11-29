/* Case storage and audit trail. Uses the browser's localStorage, falling back to memory. */
(function () {
  var VO = (globalThis.VO = globalThis.VO || {});
  var KEY = 'vendor-clearance.v1';
  var memory = null;
  var persistent = true;

  function blank() { return { cases: {}, order: [], vendors: [], seq: 1, vendorSeq: 1004, reviewer: '', pace: true }; }
  function load() {
    if (memory) return memory;
    try { memory = Object.assign(blank(), JSON.parse(localStorage.getItem(KEY) || '{}')); }
    catch (e) { persistent = false; memory = blank(); }
    return memory;
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(memory)); persistent = true; }
    catch (e) { persistent = false; }
  }
  function reset() { var s = load(); var pace = s.pace; memory = blank(); memory.pace = pace; save(); }

  function master() {
    var byId = {};
    VO.ref.VENDOR_MASTER.concat(load().vendors).forEach(function (v) { byId[v.id] = v; });
    return Object.keys(byId).map(function (k) { return byId[k]; });
  }
  function latest(c) { return c.versions[c.versions.length - 1]; }
  function cases() { var s = load(); return s.order.map(function (id) { return s.cases[id]; }); }
  function status(run) {
    var d = run.review || run.decision;
    if (d.status === 'approved') return 'approved';
    if (d.status === 'rejected') return 'rejected';
    return d.owner === 'vendor' ? 'vendor' : 'internal';
  }
  function log(c, actor, action, note, version) {
    c.audit.push({ at: new Date().toISOString(), actor: actor, action: action, note: note || '', version: version || latest(c).version });
  }

  function register(run, vendorId, replaceId) {
    var s = load(), sub = run.submission, c = sub.company;
    var email = VO.v.emailDomain(c.contactEmail);
    var domain = VO.ref.FREE_EMAIL.indexOf(email) >= 0 ? VO.v.siteDomain(c.website) : email;
    var id = replaceId || vendorId;
    s.vendors = s.vendors.filter(function (v) { return v.id !== id; });
    s.vendors.push({ id: id, legalName: c.legalName, country: c.country, taxId: c.taxId, account: sub.bank.accountNumber, domain: domain, contact: c.contactName + ', ' + c.contactEmail });
    if (!replaceId) s.vendorSeq++;
    return id;
  }

  /* Runs the pipeline for a new case, or a new version of an existing one, and saves the result. */
  async function process(submission, opts) {
    var s = load();
    var existing = opts.caseId ? s.cases[opts.caseId] : null;
    var caseId = existing ? existing.caseId : 'CASE-' + String(s.seq).padStart(4, '0');
    if (!existing) s.seq++;
    var previous = existing ? latest(existing) : null;
    var run = await VO.engine.run(submission, {
      caseId: caseId, previous: previous, version: previous ? previous.version + 1 : 1,
      master: master(), nextVendorId: 'VEN-' + s.vendorSeq,
      otherCases: cases().filter(function (c) { return c.caseId !== caseId; }).map(latest),
      onStage: opts.onStage
    });
    s = load();
    var record = existing || { caseId: caseId, versions: [], audit: [] };
    record.versions.push(run);
    if (!existing) { s.cases[caseId] = record; s.order.unshift(caseId); }
    else { s.order = [caseId].concat(s.order.filter(function (x) { return x !== caseId; })); }
    log(record, 'Vendor', previous ? 'Resubmitted' : 'Submitted', run.submission.documents.length + ' document(s)');
    log(record, 'Pipeline', 'Decision: ' + LABEL[status(run)], run.decision.rule);
    if (run.decision.status === 'approved') { register(run, run.decision.vendorId); log(record, 'Pipeline', 'Added to vendor master', run.decision.vendorId); }
    run.messages.forEach(function (m) { log(record, 'Pipeline', 'Drafted ' + (m.audience === 'vendor' ? 'vendor email' : 'internal alert'), m.subject); });
    save();
    return record;
  }

  /* Human decision on a case that is waiting for internal review. action: approve | return | reject */
  function review(caseId, action, who, note) {
    var s = load(), c = s.cases[caseId], run = latest(c), d = run.decision;
    if (status(run) !== 'internal') throw new Error('This case is not waiting for review.');
    if (!who.trim() || !note.trim()) throw new Error('Enter your name and a reason. Both go into the audit trail.');
    if (action === 'approve' && d.counts.fix > 0) throw new Error('The vendor still has ' + d.counts.fix + ' item(s) to correct. Send it back first.');
    var v = run.submission.company, to = v.contactEmail || '(no contact email given)', ref = '\n\nReference: ' + caseId + ' (version ' + run.version + ')\n\nRegards,\nProcurement Operations';
    var msg;
    if (action === 'approve') {
      var change = d.reasons.filter(function (r) { return r.signal === 'account_change' && r.matched; })[0];
      var id = register(run, 'VEN-' + s.vendorSeq, change ? change.matched.id : null);
      run.review = { status: 'approved', owner: null, vendorId: id };
      msg = { subject: v.legalName + ' is approved as a vendor', body: 'Hello ' + (v.contactName || 'there') + ',\n\nOur review is complete. ' + v.legalName + ' is registered as vendor ' + id + '. Please quote this ID on every invoice.' + ref };
    } else if (action === 'reject') {
      run.review = { status: 'rejected', owner: null };
      msg = { subject: 'Update on your vendor application', body: 'Hello ' + (v.contactName || 'there') + ',\n\nWe are not able to approve this application. If you believe this is a mistake, contact the person at our company who asked you to register.' + ref };
    } else {
      run.review = { status: 'pending', owner: 'vendor' };
      var asks = d.reasons.filter(function (r) { return r.ask && VO.messages.PRIVATE.indexOf(r.signal) < 0; }).map(function (r) { return r.ask; });
      asks.push(note.trim());
      msg = { subject: 'Action needed to finish onboarding ' + v.legalName, body: 'Hello ' + (v.contactName || 'there') + ',\n\nWe need the following before we can continue:\n\n' + asks.map(function (a, i) { return (i + 1) + '. ' + a; }).join('\n') + ref };
    }
    msg.audience = 'vendor'; msg.to = to;
    run.messages = [msg].concat(run.messages.filter(function (m) { return m.audience !== 'vendor'; }));
    var verb = { approve: 'Approved after review', reject: 'Rejected after review', return: 'Sent back to vendor' }[action];
    run.review.by = who.trim(); run.review.note = note.trim(); run.review.action = verb;
    s.reviewer = who.trim();
    log(c, who.trim(), verb, note.trim() + (action === 'return' ? ' (this note was included in the vendor email)' : ''));
    save();
    return c;
  }

  var LABEL = { approved: 'Approved', vendor: 'Waiting on vendor', internal: 'Needs review', rejected: 'Rejected' };
  VO.store = { load: load, save: save, reset: reset, master: master, cases: cases, latest: latest, status: status, process: process, review: review, log: log, LABEL: LABEL, isPersistent: function () { return persistent; } };
})();
