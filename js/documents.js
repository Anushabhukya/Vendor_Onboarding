/* Document reading: PDF/text -> lines, classification by content, field extraction by label. */
(function () {
  var VO = (globalThis.VO = globalThis.VO || {});

  var SIGNATURES = {
    registration_form: [['vendor registration form', 20]],
    w9: [['form w-9', 6], ['request for taxpayer identification', 6]],
    tax_certificate: [['gst registration certificate', 6], ['vat registration certificate', 6], ['vat identification', 4], ['certificate of registration', 2], ['goods and services tax', 3], ['gstin', 1], ['umsatzsteuer', 3]],
    pan_card: [['permanent account number card', 8], ['pan card', 6], ['income tax department', 3], ['permanent account number', 2]],
    incorporation: [['certificate of incorporation', 8], ['commercial register extract', 8], ['handelsregister', 4], ['articles of organization', 6]],
    authorisation: [['authorisation letter', 7], ['authorization letter', 7], ['authorise payments', 4], ['authorize payments', 4]],
    bank_proof: [['bank confirmation', 7], ['bank verification letter', 7], ['cancelled cheque', 7], ['voided check', 7], ['bank statement', 5], ['account holder', 2], ['ifsc', 1], ['iban', 1]],
    commercial: [['tax invoice', 5], ['invoice number', 5], ['invoice no', 4], ['quotation', 4], ['amount due', 4], ['brochure', 4]]
  };

  function classify(text) {
    var t = String(text || '').toLowerCase();
    var head = t.slice(0, 220);
    var best = { type: 'unknown', score: 0 };
    Object.keys(SIGNATURES).forEach(function (type) {
      var score = 0;
      SIGNATURES[type].forEach(function (sig) {
        if (t.indexOf(sig[0]) >= 0) score += sig[1] * (head.indexOf(sig[0]) >= 0 ? 2 : 1);
      });
      if (score > best.score) best = { type: type, score: score };
    });
    return best.score >= 4 ? best : { type: 'unknown', score: best.score };
  }

  var LABELS = {
    holder: ['account holder name', 'account holder', 'account name', 'beneficiary name'],
    name: ['legal name of business', 'legal name', 'name of company', 'company name', 'business name', 'name of entity', 'name'],
    tradeName: ['trade name', 'doing business as', 'business name / disregarded entity name'],
    taxId: ['gstin', 'vat registration number', 'vat number', 'vat id', 'ust-idnr', 'employer identification number', 'taxpayer identification number', 'ein'],
    pan: ['permanent account number', 'pan'],
    reg: ['corporate identity number', 'cin', 'llpin', 'company number', 'file number', 'register number', 'registration number'],
    incDate: ['date of incorporation', 'incorporation date', 'date of formation'],
    account: ['account number', 'account no', 'iban'],
    routing: ['ifsc code', 'ifsc', 'aba routing number', 'routing number', 'sort code', 'bic', 'swift'],
    issueDate: ['date of issue', 'issue date', 'dated', 'date'],
    validUntil: ['valid until', 'valid upto', 'expiry date', 'expires on']
  };

  function extract(text) {
    var out = {};
    var lines = String(text || '').split(/\r?\n/);
    Object.keys(LABELS).forEach(function (field) {
      for (var i = 0; i < LABELS[field].length && !out[field]; i++) {
        var label = LABELS[field][i].replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&');
        var re = new RegExp('^\\s*' + label + '\\.?\\s*[:\\-–]\\s*(.+?)\\s*$', 'i');
        for (var j = 0; j < lines.length; j++) {
          var m = lines[j].match(re);
          if (m) { out[field] = m[1]; break; }
        }
      }
    });
    return out;
  }

  /* The registration form is the vendor's own claim about itself: one "Label: value" per line. */
  var FORM_LABELS = {
    company: {
      legalName: ['legal name', 'company name'], tradeName: ['trade name'], country: ['country'], entityType: ['entity type'], state: ['state'],
      taxId: ['tax id', 'gstin', 'ein', 'vat number', 'vat id'], pan: ['pan'],
      registrationNumber: ['registration number', 'cin', 'llpin', 'company number', 'file number', 'register number'],
      incorporationDate: ['incorporation date', 'date of incorporation'], address: ['registered address', 'address'], website: ['website'],
      contactName: ['contact name', 'contact person'], contactEmail: ['contact email', 'email'], category: ['supply category', 'category'],
      annualSpend: ['expected annual spend (usd)', 'expected annual spend', 'annual spend']
    },
    bank: {
      accountHolder: ['account holder name', 'account holder'], bankName: ['bank name'], accountNumber: ['account number', 'iban'],
      routingCode: ['bank code', 'ifsc code', 'ifsc', 'aba routing number', 'routing number', 'sort code', 'bic', 'swift'], bankCountry: ['bank country']
    }
  };
  function countryCode(v) {
    var t = String(v || '').trim().toLowerCase(), names = {};
    [VO.ref.COUNTRIES, VO.ref.OTHER_COUNTRIES].forEach(function (set) {
      Object.keys(set).forEach(function (k) { names[k.toLowerCase()] = k; names[(set[k].name || set[k]).toLowerCase()] = k; });
    });
    Object.assign(names, { usa: 'US', 'united states of america': 'US', uk: 'GB' });
    return names[t] || t.toUpperCase();
  }
  function entityKey(v) {
    var t = String(v || '').trim().toLowerCase();
    if (VO.ref.ENTITY_TYPES[t]) return t;
    if (/\bsole\b|proprietor/.test(t)) return 'sole_proprietor';
    if (/\bllp\b|\bllc\b|limited liability/.test(t)) return 'llp';
    if (/partnership/.test(t)) return 'partnership';
    if (/public/.test(t)) return 'public_limited';
    if (/private|\bpvt\b|corporation|\binc\b|gmbh|\blimited\b|\bltd\b/.test(t)) return 'private_limited';
    return '';
  }
  function parseForm(text) {
    var lines = String(text || '').split(/\r?\n/), out = { company: {}, bank: {}, found: 0, unrecognised: [] };
    Object.keys(FORM_LABELS).forEach(function (group) {
      Object.keys(FORM_LABELS[group]).forEach(function (field) {
        var value = '';
        FORM_LABELS[group][field].some(function (label) {
          var re = new RegExp('^\\s*' + label.replace(/[()]/g, '\\$&') + '\\s*:(.*)$', 'i');
          return lines.some(function (line) { var m = line.match(re); if (m) value = m[1].trim(); return !!value; });
        });
        out[group][field] = value;
        if (value) out.found++;
      });
    });
    var c = out.company, b = out.bank;
    if (c.country) c.country = countryCode(c.country);
    if (b.bankCountry) b.bankCountry = countryCode(b.bankCountry);
    if (c.entityType) { var key = entityKey(c.entityType); if (!key) out.unrecognised.push('Entity type "' + c.entityType + '"'); c.entityType = key; }
    var inc = c.incorporationDate && parseDate(c.incorporationDate, c.country);
    if (inc) c.incorporationDate = inc.toISOString().slice(0, 10);
    return out;
  }

  var MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  function parseDate(s, country) {
    var t = String(s || '').trim(), m, y, mo, d;
    if ((m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) { y = +m[1]; mo = +m[2]; d = +m[3]; }
    else if ((m = t.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})/))) { y = +m[3]; if (country === 'US') { mo = +m[1]; d = +m[2]; } else { d = +m[1]; mo = +m[2]; } }
    else if ((m = t.match(/^(\d{1,2})\s+([A-Za-z]{3})[A-Za-z]*\.?,?\s+(\d{4})/))) { d = +m[1]; mo = MONTHS.indexOf(m[2].toLowerCase()) + 1; y = +m[3]; }
    else return null;
    var dt = new Date(Date.UTC(y, mo - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d ? dt : null;
  }

  function base64ToBytes(b64) {
    var bin = atob(b64), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  /* Reads a PDF with pdf.js and rebuilds visual lines from text positions. */
  async function pdfToText(bytes) {
    var lib = globalThis.pdfjsLib;
    if (!lib) throw new Error('PDF reader is not loaded');
    var task = lib.getDocument({ data: bytes.slice(), isEvalSupported: false, verbosity: 0 });
    var pdf = await task.promise;
    var pages = [];
    for (var p = 1; p <= Math.min(pdf.numPages, 10); p++) {
      var content = await (await pdf.getPage(p)).getTextContent();
      var rows = [], lines = [];
      content.items.forEach(function (it) {
        if (!it.str) return;
        var y = it.transform[5], x = it.transform[4];
        var row = rows.find(function (r) { return Math.abs(r.y - y) < 3; });
        if (!row) rows.push((row = { y: y, parts: [] }));
        row.parts.push({ x: x, s: it.str });
      });
      rows.sort(function (a, b) { return b.y - a.y; }).forEach(function (r) {
        lines.push(r.parts.sort(function (a, b) { return a.x - b.x; }).map(function (q) { return q.s; }).join(' ').replace(/\s+/g, ' ').trim());
      });
      pages.push(lines.join('\n'));
    }
    await task.destroy();
    return pages;
  }

  /* One PDF may hold several documents. A new one starts on a page that carries a clear title.
     A page with no readable text stays separate, so a scanned page is never silently absorbed. */
  function splitPages(name, pages) {
    var parts = [];
    pages.forEach(function (text, i) {
      var readable = text.replace(/\s/g, '').length >= 30;
      var c = classify(text), titled = c.score >= 8 ? c.type : null;
      var last = parts[parts.length - 1];
      if (!last || !readable || !last.readable || (titled && titled !== last.type)) parts.push({ type: titled, text: text, from: i + 1, to: i + 1, readable: readable });
      else { last.text += '\n' + text; last.to = i + 1; }
    });
    return parts.map(function (p) {
      var label = parts.length === 1 ? name : name + (p.from === p.to ? ' (page ' + p.from + ')' : ' (pages ' + p.from + '-' + p.to + ')');
      return { name: label, text: p.text };
    });
  }

  /* doc: { name, slot, text?, base64? } -> list of readable parts, each with text or readError */
  async function read(doc) {
    var one = function (text, readError) { var o = { name: doc.name, slot: doc.slot, text: text }; if (readError) o.readError = readError; return [o]; };
    if (typeof doc.text === 'string') return one(doc.text);
    try {
      var bytes = base64ToBytes(doc.base64 || '');
      var isPdf = bytes.length > 4 && String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) === '%PDF';
      if (isPdf) return splitPages(doc.name, await pdfToText(bytes)).map(function (p) { return { name: p.name, slot: doc.slot, text: p.text }; });
      if (/\.(txt|md|csv)$/i.test(doc.name)) return one(new TextDecoder().decode(bytes));
      return one('', 'Not a PDF or text file, so it cannot be read automatically.');
    } catch (e) {
      return one('', 'The file could not be opened (' + (e && e.message ? e.message : 'unknown error') + ').');
    }
  }

  VO.docs = { classify: classify, extract: extract, parseDate: parseDate, read: read, pdfToText: pdfToText, splitPages: splitPages, parseForm: parseForm };
})();
