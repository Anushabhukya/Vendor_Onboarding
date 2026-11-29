/* The onboarding pipeline. Each stage adds checks; the decision stage reads only those checks.
   A check: { label, status: pass|warn|fail|info, detail, severity: null|fix|review|reject, ask, signal } */
(function () {
  var VO = (globalThis.VO = globalThis.VO || {});
  var R = function () { return VO.ref; };
  var V = function () { return VO.v; };

  var HIGH_RISK = {
    account_change: 'New bank account for a vendor we already pay',
    shared_account: 'Bank account already used by a different company',
    lookalike_domain: 'Email domain imitates a known vendor',
    bank_changed: 'Bank details changed between versions of this case'
  };

  function pass(label, detail) { return { label: label, status: 'pass', detail: detail }; }
  function info(label, detail) { return { label: label, status: 'info', detail: detail }; }
  function warn(label, detail) { return { label: label, status: 'warn', detail: detail }; }
  function fix(label, detail, ask) { return { label: label, status: 'fail', detail: detail, severity: 'fix', ask: ask }; }
  function review(label, detail, extra) { return Object.assign({ label: label, status: 'warn', detail: detail, severity: 'review' }, extra || {}); }
  function reject(label, detail, extra) { return Object.assign({ label: label, status: 'fail', detail: detail, severity: 'reject' }, extra || {}); }

  function str(v) { return v == null ? '' : String(v).trim(); }
  function days(a, b) { return Math.floor((a - b) / 86400000); }
  function mask(a) { a = str(a); return a.length > 4 ? '••••' + a.slice(-4) : a; }

  function normalise(sub) {
    var c = Object.assign({}, sub.company), b = Object.assign({}, sub.bank);
    Object.keys(c).forEach(function (k) { c[k] = str(c[k]); });
    Object.keys(b).forEach(function (k) { b[k] = str(b[k]); });
    c.country = (c.country || '').toUpperCase();
    c.taxId = (c.taxId || '').toUpperCase();
    c.pan = V().compact(c.pan);
    c.registrationNumber = (c.registrationNumber || '').toUpperCase();
    c.contactEmail = (c.contactEmail || '').toLowerCase();
    b.accountNumber = V().compact(b.accountNumber);
    b.routingCode = V().compact(b.routingCode);
    b.bankCountry = (b.bankCountry || '').toUpperCase();
    return { company: c, bank: b, documents: (sub.documents || []).slice(), fromDocuments: !!sub.fromDocuments };
  }

  /* ---------- stages ---------- */
  async function sIntake(ctx) {
    var out = [];
    for (var i = 0; i < ctx.sub.documents.length; i++) {
      var parts = await VO.docs.read(ctx.sub.documents[i]);
      parts.forEach(function (d) {
        d.readable = !d.readError && d.text.replace(/\s/g, '').length >= 30;
        d.type = d.readable ? VO.docs.classify(d.text).type : 'unknown';
        d.fields = d.readable ? VO.docs.extract(d.text) : {};
        ctx.docs.push(d);
      });
    }
    if (ctx.sub.fromDocuments) {
      var forms = ctx.docs.filter(function (d) { return d.type === 'registration_form'; });
      if (!forms.length) {
        out.push(fix('Vendor registration form is missing', 'No attached file is a registration form, so there are no vendor details to verify.', 'Attach the completed Vendor Registration Form.'));
      } else {
        var form = VO.docs.parseForm(forms[0].text);
        ctx.form = form; forms[0].fields = Object.assign({}, form.company, form.bank);
        var typed = normalise({ company: form.company, bank: form.bank });
        ctx.sub.company = typed.company; ctx.sub.bank = typed.bank;
        out.push(pass('Vendor details read from the registration form', form.found + ' field(s) taken from "' + forms[0].name + '". Nothing was typed by hand.'));
        form.unrecognised.forEach(function (u) { out.push(warn('Value not recognised', u + ' is not one of the accepted choices.')); });
        if (forms.length > 1) out.push(review('More than one registration form', 'Used "' + forms[0].name + '". Also received: ' + forms.slice(1).map(function (d) { return '"' + d.name + '"'; }).join(', ') + '.'));
      }
    }
    var c = ctx.sub.company, cfg = R().COUNTRIES[c.country];
    out.unshift(pass('Submission received', (c.legalName || 'Unnamed vendor') + ', ' + ctx.sub.documents.length + ' file(s) containing ' + ctx.docs.length + ' document(s).'));
    if (ctx.previous) out.push(info('Resubmission', 'Version ' + ctx.version + ' of case ' + ctx.caseId + '. Results will be compared with version ' + ctx.previous.version + '.'));
    if (cfg) out.push(pass('Country rules selected', cfg.name + ': ' + cfg.taxLabel + ', ' + cfg.routingLabel + ', ' + cfg.docs.length + '+ required documents.'));
    else if (c.country) out.push(review('No automated rules for this country', 'Tax and bank formats for "' + c.country + '" are not configured, so a person must verify them.'));
    return out;
  }

  function requiredFields(c) {
    var cfg = R().COUNTRIES[c.country] || { taxLabel: 'Tax ID', regLabel: 'Registration number', routingLabel: 'Bank routing code', accountLabel: 'Account number' };
    var registered = R().REGISTERED_ENTITIES.indexOf(c.entityType) >= 0;
    var f = [
      ['company', 'legalName', 'Legal name'], ['company', 'entityType', 'Entity type'], ['company', 'country', 'Country'],
      ['company', 'address', 'Registered address'], ['company', 'taxId', cfg.taxLabel],
      ['company', 'contactName', 'Contact name'], ['company', 'contactEmail', 'Contact email'],
      ['bank', 'accountHolder', 'Account holder name'], ['bank', 'accountNumber', cfg.accountLabel],
      ['bank', 'routingCode', cfg.routingLabel], ['bank', 'bankCountry', 'Bank country']
    ];
    if (c.country === 'IN') f.push(['company', 'pan', 'PAN'], ['company', 'state', 'State']);
    if (registered) f.push(['company', 'registrationNumber', cfg.regLabel], ['company', 'incorporationDate', 'Incorporation date']);
    return f;
  }

  function sCompleteness(ctx) {
    var s = ctx.sub, out = [], need = requiredFields(s.company);
    if (s.fromDocuments && !ctx.form) return [info('Field check skipped', 'There is no registration form to read fields from.')];
    var missing = need.filter(function (f) { return !s[f[0]][f[1]]; });
    missing.forEach(function (f) { out.push(fix(f[2] + ' is missing', 'Required for this country and entity type.', s.fromDocuments ? 'Add the ' + f[2] + ' to your registration form.' : 'Provide the ' + f[2] + '.')); });
    if (!missing.length) out.push(pass('All required fields present', need.length + ' of ' + need.length + ' filled in.'));
    else out.unshift(info('Required fields', (need.length - missing.length) + ' of ' + need.length + ' filled in.'));
    return out;
  }

  async function sDocuments(ctx) {
    var c = ctx.sub.company, out = [], P = R().POLICY, T = R().DOC_TYPES;
    ctx.docs.forEach(function (d) {
      if (!d.readable) {
        out.push(review('Cannot read "' + d.name + '"', d.readError || 'No machine-readable text. It is probably a scan or photo, so a person needs to look at it.', { ask: 'Send a text-based PDF of "' + d.name + '" if you have one.' }));
        return;
      }
      var found = Object.keys(d.fields).filter(function (k) { return d.fields[k]; }).length;
      if (d.slot && d.slot !== d.type) out.push(warn('"' + d.name + '" is not what it was filed as', 'Filed as ' + T[d.slot] + ', but the content reads as: ' + T[d.type] + '.'));
      else out.push(pass('Read "' + d.name + '"', 'Identified as ' + T[d.type] + '; extracted ' + found + ' field(s).'));
    });
    var cfg = R().COUNTRIES[c.country];
    var required = cfg ? cfg.docs.slice() : ['tax_certificate', 'bank_proof'];
    if (R().REGISTERED_ENTITIES.indexOf(c.entityType) >= 0) required.push('incorporation');
    required.forEach(function (type) {
      var have = ctx.docs.filter(function (d) { return d.type === type; })[0];
      if (have) { out.push(pass(T[type] + ' on file', 'Satisfied by "' + have.name + '".')); return; }
      var wrong = ctx.docs.filter(function (d) { return d.slot === type; })[0];
      if (wrong && wrong.type === 'unknown' && !wrong.text) { out.push(review(T[type] + ' needs a manual look', '"' + wrong.name + '" was filed here but could not be read.')); return; }
      out.push(fix(T[type] + ' is missing',
        wrong ? '"' + wrong.name + '" was attached in its place and reads as: ' + T[wrong.type] + '.' : 'No attached file contains it.',
        'Attach the ' + T[type] + (wrong ? '. The file "' + wrong.name + '" is not that document.' : '.')));
    });
    ctx.docs.forEach(function (d) {
      var until = VO.docs.parseDate(d.fields.validUntil, c.country);
      if (until && until < ctx.today) out.push(fix(T[d.type] + ' has expired', 'Valid until ' + d.fields.validUntil + '.', 'Send a current ' + T[d.type] + '; the one provided expired on ' + d.fields.validUntil + '.'));
      if (d.type === 'bank_proof') {
        var issued = VO.docs.parseDate(d.fields.issueDate, c.country);
        if (!issued) out.push(review('Bank proof has no readable date', 'Cannot confirm "' + d.name + '" is recent.'));
        else if (days(ctx.today, issued) > P.bankProofMaxAgeDays) out.push(fix('Bank proof is too old', 'Issued ' + d.fields.issueDate + ', ' + days(ctx.today, issued) + ' days ago. Limit is ' + P.bankProofMaxAgeDays + '.', 'Send a bank letter or cancelled cheque dated within the last ' + P.bankProofMaxAgeDays + ' days.'));
        else if (issued - ctx.today > 86400000) out.push(review('Bank proof is dated in the future', 'Issue date ' + d.fields.issueDate + '.'));
        else out.push(pass('Bank proof is recent', 'Issued ' + d.fields.issueDate + '.'));
      }
    });
    return out;
  }

  function sFormats(ctx) {
    var c = ctx.sub.company, b = ctx.sub.bank, cfg = R().COUNTRIES[c.country], out = [];
    function run(label, value, fn, extra) {
      if (!value) return;
      var r = fn(value, extra);
      out.push(r.ok ? pass(label, value + '. ' + r.message) : fix(label + ' is invalid', '"' + value + '". ' + r.message, 'Check and correct the ' + label + '. ' + r.message));
    }
    if (c.contactEmail) run('Contact email', c.contactEmail, function (e) { return { ok: /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(e), message: 'Expected name@company.domain.' }; });
    if (c.incorporationDate) {
      var inc = VO.docs.parseDate(c.incorporationDate, c.country);
      out.push(inc && inc <= ctx.today ? pass('Incorporation date', c.incorporationDate) : fix('Incorporation date is invalid', '"' + c.incorporationDate + '" is not a real past date.', 'Give the incorporation date as YYYY-MM-DD.'));
    }
    if (!cfg) { out.push(info('Country-specific formats skipped', 'No rules configured.')); return out; }
    var f = V().byCountry[c.country];
    run(cfg.taxLabel, c.taxId, f.taxId);
    if (c.country === 'IN') run('PAN', c.pan, V().pan);
    if (R().REGISTERED_ENTITIES.indexOf(c.entityType) >= 0) run(cfg.regLabel, c.registrationNumber, f.reg, c.entityType);
    run(cfg.accountLabel, b.accountNumber, f.account);
    run(cfg.routingLabel, b.routingCode, f.routing);
    return out;
  }

  function sCross(ctx) {
    var c = ctx.sub.company, b = ctx.sub.bank, docs = ctx.docs, out = [], T = R().DOC_TYPES, P = R().POLICY;
    var compact = V().compact;
    if (ctx.sub.fromDocuments && !ctx.form) return [info('Cross-reference skipped', 'There is no registration form to compare the documents with.')];

    if (c.country === 'IN' && V().gstin(c.taxId).ok) {
      var g = compact(c.taxId), embedded = g.slice(2, 12), code = g.slice(0, 2);
      if (c.pan) out.push(embedded === c.pan ? pass('GSTIN contains the declared PAN', embedded) : review('GSTIN belongs to a different PAN', 'GSTIN embeds PAN ' + embedded + ' but the declared PAN is ' + c.pan + '. The tax registration may belong to another entity.', { ask: 'Confirm which PAN your GST registration is issued under and send matching documents.' }));
      var st = R().IN_STATES[code];
      if (c.state && st) out.push(st.toLowerCase() === c.state.toLowerCase() ? pass('GSTIN state matches address', st + ' (code ' + code + ')') : fix('GSTIN state does not match address', 'GSTIN is registered in ' + st + ' (code ' + code + '), address says ' + c.state + '.', 'Provide the GST registration for ' + c.state + ', or correct the registered address.'));
    }
    if (c.country === 'IN' && V().pan(c.pan).ok) {
      var expect = { private_limited: 'C', public_limited: 'C', llp: 'F', partnership: 'F', sole_proprietor: 'P' }[c.entityType];
      if (expect) out.push(c.pan[3] === expect ? pass('PAN holder type matches entity type', '4th letter "' + c.pan[3] + '"') : review('PAN type contradicts entity type', 'PAN 4th letter is "' + c.pan[3] + '"; a ' + R().ENTITY_TYPES[c.entityType].toLowerCase() + ' should have "' + expect + '".', { ask: 'Confirm your legal entity type and the PAN issued to it.' }));
    }
    var cinM = c.country === 'IN' && c.entityType !== 'llp' && compact(c.registrationNumber).match(/^[LU]\d{5}[A-Z]{2}(\d{4})/);
    if (cinM && c.incorporationDate) {
      var parsed = VO.docs.parseDate(c.incorporationDate, c.country), y = parsed ? String(parsed.getUTCFullYear()) : '';
      if (y) out.push(cinM[1] === y ? pass('CIN year matches incorporation date', y) : fix('CIN year contradicts incorporation date', 'CIN says ' + cinM[1] + ', form says ' + y + '.', 'Check the CIN and incorporation date against your certificate; they show different years.'));
    }

    var tradeProven = false;
    docs.forEach(function (d) {
      var f = d.fields, label = T[d.type];
      /* The registration form is the claim being tested, so it never counts as evidence. */
      if (d.type === 'unknown' || d.type === 'commercial' || d.type === 'registration_form') return;
      if (d.type === 'tax_certificate' && c.tradeName && f.tradeName && V().compareNames(f.tradeName, c.tradeName).kind === 'match') tradeProven = true;
      if (f.name && c.legalName && d.type !== 'bank_proof') {
        var n = V().compareNames(f.name, c.legalName);
        if (n.kind === 'match') out.push(pass('Name on ' + label + ' matches', f.name));
        else if (n.kind === 'close') out.push(fix('Name on ' + label + ' is spelled differently', 'Document: "' + f.name + '". Form: "' + c.legalName + '".', 'Make the legal name on the form match your documents exactly. The ' + label + ' reads "' + f.name + '".'));
        else out.push(review(label + ' is in another name', 'Document: "' + f.name + '". Form: "' + c.legalName + '"' + (n.kind === 'entity' ? ' (different legal entity type).' : '.'), { ask: 'The ' + label + ' is issued to "' + f.name + '". Send the document for "' + c.legalName + '".' }));
      }
      [['taxId', c.taxId, 'tax ID'], ['pan', c.pan, 'PAN'], ['reg', c.registrationNumber, 'registration number']].forEach(function (k) {
        if (!f[k[0]] || !k[1]) return;
        var a = compact(f[k[0]]), e = compact(k[1]);
        if (a === e) out.push(pass(cap(k[2]) + ' matches ' + label, f[k[0]]));
        else if (V().distance(a, e) <= 2) out.push(fix(cap(k[2]) + ' differs slightly from ' + label, 'Form ' + k[1] + ', document ' + f[k[0]] + '. Looks like a typo.', 'Correct the ' + k[2] + ': the form says ' + k[1] + ' but your ' + label + ' says ' + f[k[0]] + '.'));
        else out.push(review(cap(k[2]) + ' does not match ' + label, 'Form ' + k[1] + ', document ' + f[k[0]] + '.', { ask: 'Send documents showing the ' + k[2] + ' you entered, or correct it.' }));
      });
      if (d.type === 'incorporation' && f.incDate && c.incorporationDate) {
        var x = VO.docs.parseDate(f.incDate, c.country), z = VO.docs.parseDate(c.incorporationDate, c.country);
        if (x && z) out.push(+x === +z ? pass('Incorporation date matches certificate', c.incorporationDate) : fix('Incorporation date differs from certificate', 'Form ' + c.incorporationDate + ', certificate ' + f.incDate + '.', 'Correct the incorporation date to match your certificate.'));
      }
      if (d.type === 'bank_proof') {
        if (!f.account || !f.holder) out.push(review('Bank proof is missing key details', 'Could not find both the account holder and account number in "' + d.name + '".'));
        if (f.account && b.accountNumber) out.push(compact(f.account) === b.accountNumber ? pass('Account number matches bank proof', mask(b.accountNumber)) : review('Account number does not match bank proof', 'Form ' + mask(b.accountNumber) + ', bank proof ' + mask(compact(f.account)) + '.', { signal: 'proof_mismatch', ask: 'Confirm your account number and send bank proof for that account.' }));
        var rules = V().byCountry[c.country];
        if (f.routing && b.routingCode && rules && compact(f.routing) !== b.routingCode && !rules.routing(b.routingCode).ok) out.push(warn('Bank proof shows a different bank code', 'Form ' + b.routingCode + ' fails its format check; bank proof shows ' + f.routing + '. Likely a typo, already raised by the format check.'));
        else if (f.routing && b.routingCode) out.push(compact(f.routing) === b.routingCode ? pass('Bank code matches bank proof', b.routingCode) : review('Bank code does not match bank proof', 'Form ' + b.routingCode + ', bank proof ' + f.routing + '.', { ask: 'Confirm your bank code and send matching bank proof.' }));
        if (f.holder && b.accountHolder) {
          var h = V().compareNames(f.holder, b.accountHolder);
          if (h.kind !== 'match') out.push(review('Holder name on bank proof differs from form', 'Bank proof: "' + f.holder + '". Form: "' + b.accountHolder + '".', { signal: 'proof_mismatch' }));
        }
      }
    });

    /* The check that matters most: are we paying the company we verified? */
    if (b.accountHolder && c.legalName) {
      var m = V().compareNames(b.accountHolder, c.legalName);
      var trade = c.tradeName && V().compareNames(b.accountHolder, c.tradeName).kind === 'match';
      var letter = docs.some(function (d) { return d.type === 'authorisation'; });
      var askLetter = 'Provide a bank account in the name "' + c.legalName + '", or a signed letter explaining why payments should go to "' + b.accountHolder + '".';
      if (m.kind === 'match') out.push(pass('Bank account is in the vendor’s name', b.accountHolder));
      else if (trade && tradeProven) out.push(pass('Bank account is in the registered trade name', '"' + b.accountHolder + '" is shown as the trade name on the tax certificate.'));
      else if (m.kind === 'close') out.push(review('Bank account name is nearly, but not exactly, the vendor’s', '"' + b.accountHolder + '" vs "' + c.legalName + '" (' + Math.round(m.score * 100) + '% similar). Could be a typo or an imitation account.', { signal: 'payee_mismatch', ask: askLetter }));
      else out.push(review(m.kind === 'entity' ? 'Bank account belongs to a different legal entity' : 'Bank account is in someone else’s name', 'Account holder "' + b.accountHolder + '", vendor "' + c.legalName + '".' + (trade ? ' It matches the trade name, but no document proves that trade name.' : '') + (letter ? ' An authorisation letter is attached and must be verified by a person.' : ''), { signal: 'payee_mismatch', ask: letter ? null : askLetter }));
    }

    if (b.bankCountry && c.country && b.bankCountry !== c.country) out.push(review('Bank is in a different country', 'Vendor in ' + c.country + ', bank in ' + b.bankCountry + '.', { signal: 'bank_geo', ask: 'Explain why your bank account is outside your country of registration.' }));
    if (R().COUNTRIES[c.country] && c.country === 'DE' && b.accountNumber && b.bankCountry && b.accountNumber.slice(0, 2) !== b.bankCountry) out.push(review('IBAN country differs from bank country', 'IBAN starts ' + b.accountNumber.slice(0, 2) + ', bank country ' + b.bankCountry + '.'));

    var ed = V().emailDomain(c.contactEmail), wd = V().siteDomain(c.website);
    if (ed) {
      if (R().FREE_EMAIL.indexOf(ed) >= 0) out.push(warn('Contact uses a free email service', ed + '. Noted, not blocking: many small vendors do this.'));
      else if (wd) out.push(ed === wd || ed.endsWith('.' + wd) ? pass('Email domain matches website', ed) : review('Email domain differs from website', ed + ' vs ' + wd + '.', { signal: 'contact_domain' }));
    }
    var born = VO.docs.parseDate(c.incorporationDate, c.country);
    if (born && born <= ctx.today && days(ctx.today, born) < P.newCompanyDays) {
      var spend = Number(String(c.annualSpend || '').replace(/[^\d.]/g, ''));
      var msg = 'Incorporated ' + days(ctx.today, born) + ' days ago.';
      out.push(spend >= P.newCompanyHighSpendUSD ? review('New company with high expected spend', msg + ' Expected annual spend USD ' + spend.toLocaleString('en-US') + '.') : warn('Recently incorporated company', msg));
    }
    if (!out.length) out.push(info('Nothing to cross-reference', 'Not enough information was provided.'));
    return out;
  }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  function sFraud(ctx) {
    var c = ctx.sub.company, b = ctx.sub.bank, out = [], compact = V().compact;
    var tax = compact(c.taxId), acct = b.accountNumber;
    var ed = V().emailDomain(c.contactEmail), wd = V().siteDomain(c.website);

    ctx.master.forEach(function (m) {
      var sameTax = tax && compact(m.taxId) === tax;
      var sameName = c.legalName && V().compareNames(m.legalName, c.legalName).kind === 'match' && m.country === c.country;
      var sameAcct = acct && compact(m.account) === acct;
      var known = m.legalName + ' (' + m.id + ')';
      if ((sameTax || sameName) && sameAcct) {
        out.push(reject('Duplicate of an existing vendor', known + ' is already registered with the same ' + (sameTax ? 'tax ID' : 'name') + ' and bank account.', { signal: 'duplicate', matched: m }));
      } else if (sameTax || sameName) {
        out.push(review('New bank account for an existing vendor', 'Matches ' + known + ' on ' + (sameTax ? 'tax ID' : 'name') + ', but the account is ' + mask(acct) + ' instead of ' + mask(m.account) + ' on file. This is the classic payment-redirection pattern.', { signal: 'account_change', matched: m }));
      } else if (sameAcct) {
        out.push(review('Bank account belongs to another vendor', 'Account ' + mask(acct) + ' is on file for ' + known + '.', { signal: 'shared_account', matched: m }));
      }
      [ed, wd].filter(function (x, i, a) { return x && a.indexOf(x) === i; }).forEach(function (dom) {
        if (V().isLookalike(dom, m.domain) && !out.some(function (o) { return o.signal === 'lookalike_domain'; })) out.push(review('Domain imitates a known vendor', '"' + dom + '" looks like "' + m.domain + '", the domain on file for ' + known + '.', { signal: 'lookalike_domain', matched: m }));
      });
    });

    ctx.otherCases.forEach(function (o) {
      var oc = o.submission.company, ob = o.submission.bank, otax = compact(oc.taxId);
      if (acct && compact(ob.accountNumber) === acct && otax && tax && otax !== tax && !out.some(function (x) { return x.signal === 'shared_account'; })) out.push(review('Bank account used in another application', 'Case ' + o.caseId + ' (' + oc.legalName + ') gave the same account with a different tax ID.', { signal: 'shared_account' }));
      else if (tax && otax === tax && o.decision.status === 'pending') out.push(warn('An application with this tax ID is already open', 'Case ' + o.caseId + '. Consider resubmitting on that case.'));
    });

    if (ctx.previous) {
      var pb = ctx.previous.submission.bank;
      var was = compact(pb.accountNumber);
      if (was && acct && was !== acct) {
        var v = V().byCountry[ctx.previous.submission.company.country];
        var wasValid = v ? v.account(was).ok : true;
        if (wasValid) out.push(review('Bank account changed since the last version', 'Was ' + mask(was) + ', now ' + mask(acct) + '. The earlier number was valid, so this is not a simple format correction.', { signal: 'bank_changed' }));
        else out.push(warn('Bank account corrected since the last version', 'The earlier number was invalid, so a change is expected.'));
      }
    }
    if (!out.some(function (x) { return x.severity; })) out.unshift(pass('No duplicate or payment-fraud pattern', 'Checked against ' + ctx.master.length + ' vendors on file and ' + ctx.otherCases.length + ' other application(s).'));
    return out;
  }

  function sSanctions(ctx) {
    var c = ctx.sub.company, b = ctx.sub.bank, out = [];
    [['Vendor', c.legalName], ['Trade name', c.tradeName], ['Account holder', b.accountHolder]].forEach(function (p) {
      if (!p[1]) return;
      R().WATCHLIST.forEach(function (w) {
        var m = V().compareNames(p[1], w.name);
        if (m.kind === 'different' || out.some(function (o) { return o.watch === w.name; })) return;
        if (m.kind === 'match' && c.country === w.country) out.push(reject('Watchlist match', p[0] + ' "' + p[1] + '" matches "' + w.name + '" (' + w.country + ') on the ' + w.list + '.', { signal: 'sanctions', watch: w.name }));
        else out.push(review('Possible watchlist match', p[0] + ' "' + p[1] + '" resembles "' + w.name + '" (' + w.country + ') on the ' + w.list + '. A person must confirm or clear it.', { signal: 'sanctions_possible', watch: w.name }));
      });
    });
    if (!out.length) out.push(pass('No watchlist match', 'Screened vendor, trade and account holder names against ' + R().WATCHLIST.length + ' demo entries.'));
    return out;
  }

  function decide(checks) {
    var by = function (s) { return checks.filter(function (x) { return x.severity === s; }); };
    var rejects = by('reject'), reviews = by('review'), fixes = by('fix');
    var high = checks.map(function (x) { return x.signal; }).filter(function (s, i, a) { return HIGH_RISK[s] && a.indexOf(s) === i; });
    var d = { highRisk: high, counts: { reject: rejects.length, review: reviews.length, fix: fixes.length } };
    if (rejects.length) {
      d.status = 'rejected'; d.owner = null;
      d.rule = 'Hard stop: ' + rejects[0].label.toLowerCase() + '.';
      d.headline = rejects[0].label;
      d.reasons = rejects.concat(reviews, fixes);
    } else if (high.length >= R().POLICY.rejectAtHighRiskSignals) {
      d.status = 'rejected'; d.owner = null;
      d.rule = high.length + ' independent fraud signals (limit is ' + R().POLICY.rejectAtHighRiskSignals + ').';
      d.headline = 'Likely impersonation or payment fraud';
      d.reasons = reviews.concat(fixes);
    } else if (reviews.length) {
      d.status = 'pending'; d.owner = 'internal';
      d.rule = reviews.length + ' finding(s) need human judgement.' + (fixes.length ? ' ' + fixes.length + ' item(s) also need the vendor.' : '');
      d.headline = reviews[0].label;
      d.reasons = reviews.concat(fixes);
    } else if (fixes.length) {
      d.status = 'pending'; d.owner = 'vendor';
      d.rule = fixes.length + ' item(s) the vendor can correct. No risk findings.';
      d.headline = fixes.length === 1 ? fixes[0].label : fixes.length + ' items needed from the vendor';
      d.reasons = fixes;
    } else {
      d.status = 'approved'; d.owner = null;
      d.rule = 'All required checks passed with nothing to fix or review.';
      d.headline = 'Verified and ready to pay';
      d.reasons = [];
    }
    return d;
  }

  function sDecision(ctx) {
    ctx.decision = decide(ctx.checks);
    var d = ctx.decision;
    if (d.status === 'approved') ctx.decision.vendorId = ctx.nextVendorId;
    if (ctx.previous) {
      var now = ctx.checks.filter(function (x) { return x.severity; }).map(function (x) { return x.label; });
      var before = ctx.previous.decision.reasons.map(function (x) { return x.label; });
      d.diff = {
        resolved: before.filter(function (l) { return now.indexOf(l) < 0; }),
        open: before.filter(function (l) { return now.indexOf(l) >= 0; }),
        added: now.filter(function (l) { return before.indexOf(l) < 0; })
      };
    }
    var label = d.status === 'approved' ? 'Approved' : d.status === 'rejected' ? 'Rejected' : d.owner === 'vendor' ? 'Pending: waiting on vendor' : 'Pending: internal review';
    return [{ label: label, status: d.status === 'approved' ? 'pass' : d.status === 'rejected' ? 'fail' : 'warn', detail: d.rule }];
  }

  function sComms(ctx) {
    ctx.messages = VO.messages.draft(ctx);
    return ctx.messages.map(function (m) { return pass(m.audience === 'vendor' ? 'Vendor email drafted' : 'Internal alert drafted', 'To ' + m.to + ': ' + m.subject); });
  }

  var STAGES = [
    { id: 'intake', name: 'Intake', blurb: 'Open the files and read the registration form', run: sIntake },
    { id: 'complete', name: 'Completeness', blurb: 'Are the required fields filled in?', run: sCompleteness },
    { id: 'documents', name: 'Document reading', blurb: 'Identify each document and check what is missing', run: sDocuments },
    { id: 'formats', name: 'Format and checksum', blurb: 'Could these numbers be real?', run: sFormats },
    { id: 'cross', name: 'Cross-reference', blurb: 'Do the fields and documents agree?', run: sCross },
    { id: 'fraud', name: 'Duplicate and fraud', blurb: 'Compare with vendors and applications on file', run: sFraud },
    { id: 'sanctions', name: 'Watchlist screening', blurb: 'Screen names against restricted parties', run: sSanctions },
    { id: 'decision', name: 'Decision', blurb: 'Apply the policy to all findings', run: sDecision },
    { id: 'comms', name: 'Communication', blurb: 'Draft what to say, and to whom', run: sComms }
  ];

  /* env: { caseId, version, previous, master, otherCases, nextVendorId, today, onStage(index, phase, stageResult) } */
  async function run(submission, env) {
    var started = Date.now();
    var ctx = Object.assign({ today: new Date(), master: R().VENDOR_MASTER, otherCases: [], version: 1, caseId: 'CASE-0001', nextVendorId: 'VEN-1004' }, env || {});
    ctx.sub = normalise(submission); ctx.checks = []; ctx.docs = [];
    var stages = [];
    for (var i = 0; i < STAGES.length; i++) {
      var s = STAGES[i];
      if (ctx.onStage) await ctx.onStage(i, 'start', { id: s.id, name: s.name });
      var t0 = Date.now(), checks;
      try { checks = await s.run(ctx); }
      catch (e) { checks = [review('The "' + s.name + '" stage failed', 'It hit an error (' + e.message + '). A person must complete this step. Nothing is auto-approved after a failure.')]; }
      var result = { id: s.id, name: s.name, ms: Date.now() - t0, checks: checks };
      stages.push(result);
      if (s.id === 'intake') result.vendor = ctx.sub.company.legalName;
      if (s.id !== 'decision' && s.id !== 'comms') ctx.checks = ctx.checks.concat(checks);
      if (ctx.onStage) await ctx.onStage(i, 'end', result);
    }
    return {
      caseId: ctx.caseId, version: ctx.version, at: ctx.today.toISOString(), durationMs: Date.now() - started,
      submission: { fromDocuments: ctx.sub.fromDocuments, company: ctx.sub.company, bank: ctx.sub.bank, documents: ctx.docs.map(function (d) { var o = { name: d.name, slot: d.slot, type: d.type, fields: d.fields, text: d.text }; if (d.readError) o.readError = d.readError; return o; }) },
      stages: stages, decision: ctx.decision, messages: ctx.messages
    };
  }

  VO.engine = { STAGES: STAGES, HIGH_RISK: HIGH_RISK, run: run, decide: decide, requiredFields: requiredFields };
})();
