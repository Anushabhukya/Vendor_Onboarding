/* Format and checksum validators, plus name and domain matching. Pure functions. */
(function () {
  var VO = (globalThis.VO = globalThis.VO || {});
  var B36 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

  function compact(s) { return String(s || '').replace(/[\s.\-\/]/g, '').toUpperCase(); }

  /* India GSTIN: state(2) + PAN(10) + entity(1) + 'Z' + check(1) */
  function gstinCheckChar(first14) {
    var sum = 0;
    for (var i = 0; i < 14; i++) {
      var p = B36.indexOf(first14[i]) * (i % 2 === 0 ? 1 : 2);
      sum += Math.floor(p / 36) + (p % 36);
    }
    return B36[(36 - (sum % 36)) % 36];
  }
  function gstin(v) {
    var s = compact(v);
    if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(s)) return bad('GSTIN must be 15 characters: 2-digit state code, 10-character PAN, entity digit, "Z", check character.');
    if (gstinCheckChar(s.slice(0, 14)) !== s[14]) return bad('GSTIN check character is wrong, so the number was mistyped or does not exist.');
    return ok('Format and check character are valid.');
  }
  function pan(v) {
    return /^[A-Z]{3}[ABCFGHJLPT][A-Z]\d{4}[A-Z]$/.test(compact(v)) ? ok('PAN format is valid.') : bad('PAN must be 5 letters, 4 digits, 1 letter, with a valid holder-type 4th letter.');
  }
  function cin(v, entity) {
    var s = String(v || '').replace(/\s/g, '').toUpperCase();
    if (entity === 'llp') return /^[A-Z]{3}-?\d{4}$/.test(s) ? ok('LLPIN format is valid.') : bad('LLPIN must look like ABC-1234.');
    return /^[LU]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6}$/.test(s) ? ok('CIN format is valid.') : bad('CIN must be 21 characters, for example U12345KA2019PTC123456.');
  }
  function ifsc(v) { return /^[A-Z]{4}0[A-Z0-9]{6}$/.test(compact(v)) ? ok('IFSC format is valid.') : bad('IFSC must be 4 letters, a zero, then 6 characters.'); }

  /* US */
  var BAD_EIN_PREFIX = ['00', '07', '08', '09', '17', '18', '19', '28', '29', '49', '69', '70', '78', '79', '89', '96', '97'];
  function ein(v) {
    var s = String(v || '').trim();
    if (!/^\d{2}-?\d{7}$/.test(s)) return bad('EIN must be 9 digits, written NN-NNNNNNN.');
    return BAD_EIN_PREFIX.indexOf(s.slice(0, 2)) >= 0 ? bad('EIN prefix ' + s.slice(0, 2) + ' is not one the IRS issues.') : ok('EIN format and prefix are valid.');
  }
  function aba(v) {
    var s = compact(v);
    if (!/^\d{9}$/.test(s)) return bad('Routing number must be exactly 9 digits.');
    var d = s.split('').map(Number);
    var sum = 3 * (d[0] + d[3] + d[6]) + 7 * (d[1] + d[4] + d[7]) + (d[2] + d[5] + d[8]);
    return sum % 10 === 0 && sum > 0 ? ok('Routing number checksum is valid.') : bad('Routing number fails its checksum, so a digit is wrong.');
  }

  /* UK VAT: mod-97, both the original and the 9755 scheme */
  function ukvat(v) {
    var s = compact(v);
    if (!/^GB\d{9}$/.test(s)) return bad('UK VAT number must be GB followed by 9 digits.');
    var d = s.slice(2), sum = 0;
    for (var i = 0; i < 7; i++) sum += Number(d[i]) * (8 - i);
    sum += Number(d.slice(7));
    return sum % 97 === 0 || (sum + 55) % 97 === 0 ? ok('VAT number passes the mod-97 check.') : bad('VAT number fails the mod-97 check.');
  }
  function ukcompany(v) { return /^(\d{8}|[A-Z]{2}\d{6})$/.test(compact(v)) ? ok('Company number format is valid.') : bad('Company number must be 8 digits, or 2 letters and 6 digits.'); }
  function sortcode(v) { return /^\d{6}$/.test(compact(v)) ? ok('Sort code format is valid.') : bad('Sort code must be 6 digits.'); }

  /* Germany USt-IdNr: ISO 7064 MOD 11,10 */
  function devatCheckDigit(first8) {
    var p = 10;
    for (var i = 0; i < 8; i++) {
      var s = (Number(first8[i]) + p) % 10;
      if (s === 0) s = 10;
      p = (2 * s) % 11;
    }
    return (11 - p) % 10;
  }
  function devat(v) {
    var s = compact(v);
    if (!/^DE\d{9}$/.test(s)) return bad('German VAT ID must be DE followed by 9 digits.');
    return devatCheckDigit(s.slice(2, 10)) === Number(s[10]) ? ok('VAT ID check digit is valid.') : bad('VAT ID check digit is wrong.');
  }
  function mod97(str) {
    var r = 0;
    for (var i = 0; i < str.length; i++) {
      var n = B36.indexOf(str[i]);
      r = (r * (n > 9 ? 100 : 10) + n) % 97;
    }
    return r;
  }
  var IBAN_LEN = { DE: 22, GB: 22, LT: 20, AE: 23, FR: 27, NL: 18 };
  function iban(v) {
    var s = compact(v);
    if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s)) return bad('IBAN must start with a country code and 2 check digits.');
    if (IBAN_LEN[s.slice(0, 2)] && IBAN_LEN[s.slice(0, 2)] !== s.length) return bad('IBAN for ' + s.slice(0, 2) + ' must be ' + IBAN_LEN[s.slice(0, 2)] + ' characters, this one is ' + s.length + '.');
    return mod97(s.slice(4) + s.slice(0, 4)) === 1 ? ok('IBAN checksum is valid.') : bad('IBAN fails its checksum, so a character is wrong.');
  }
  function bic(v) { return /^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(compact(v)) ? ok('BIC format is valid.') : bad('BIC must be 8 or 11 characters.'); }

  function ok(m) { return { ok: true, message: m }; }
  function bad(m) { return { ok: false, message: m }; }

  var BY_COUNTRY = {
    IN: { taxId: gstin, reg: cin, routing: ifsc, account: function (v) { return /^\d{9,18}$/.test(compact(v)) ? ok('Account number length is valid.') : bad('Indian account numbers are 9 to 18 digits.'); } },
    US: { taxId: ein, reg: function (v) { return /^[A-Z0-9]{4,15}$/.test(compact(v)) ? ok('File number format is plausible.') : bad('State file number must be 4 to 15 letters or digits.'); }, routing: aba, account: function (v) { return /^\d{4,17}$/.test(compact(v)) ? ok('Account number length is valid.') : bad('US account numbers are 4 to 17 digits.'); } },
    GB: { taxId: ukvat, reg: ukcompany, routing: sortcode, account: function (v) { return /^\d{8}$/.test(compact(v)) ? ok('Account number length is valid.') : bad('UK account numbers are 8 digits.'); } },
    DE: { taxId: devat, reg: function (v) { return /^HR[AB]\d{1,6}[A-Z]?$/.test(compact(v)) ? ok('Register number format is valid.') : bad('Register number must look like HRB 12345.'); }, routing: bic, account: iban }
  };

  /* ---------- name matching ---------- */
  var SUFFIXES = [
    ['PRIVATE LIMITED', 'pvt'], ['PVT LTD', 'pvt'], ['PVT LIMITED', 'pvt'], ['PRIVATE LTD', 'pvt'],
    ['LIMITED LIABILITY PARTNERSHIP', 'llp'], ['LLP', 'llp'], ['LLC', 'llc'], ['GMBH', 'gmbh'], ['PLC', 'plc'],
    ['INCORPORATED', 'inc'], ['INC', 'inc'], ['CORPORATION', 'inc'], ['CORP', 'inc'],
    ['LIMITED', 'ltd'], ['LTD', 'ltd'], ['AG', 'ag']
  ];
  function splitName(name) {
    var s = ' ' + String(name || '').toUpperCase().replace(/&/g, ' AND ').replace(/\bM\/S\b/g, ' ').replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
    var family = null;
    for (var i = 0; i < SUFFIXES.length; i++) {
      var suf = ' ' + SUFFIXES[i][0] + ' ';
      if (s.slice(-suf.length) === suf) { s = s.slice(0, -suf.length) + ' '; family = SUFFIXES[i][1]; break; }
    }
    return { core: s.trim(), family: family };
  }
  function distance(a, b) {
    var prev = [], i, j;
    for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) {
      var cur = [i];
      for (j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[b.length];
  }
  function similarity(a, b) {
    if (!a || !b) return 0;
    var edit = 1 - distance(a, b) / Math.max(a.length, b.length);
    var sa = a.split(' ').sort().join(' '), sb = b.split(' ').sort().join(' ');
    var sorted = 1 - distance(sa, sb) / Math.max(sa.length, sb.length);
    return Math.max(edit, sorted);
  }
  /* returns { kind: 'match' | 'entity' | 'close' | 'different', score } */
  function compareNames(a, b) {
    var x = splitName(a), y = splitName(b);
    if (!x.core || !y.core) return { kind: 'different', score: 0 };
    var score = similarity(x.core, y.core);
    if (x.core === y.core) return { kind: x.family && y.family && x.family !== y.family ? 'entity' : 'match', score: 1 };
    return { kind: score >= VO.ref.POLICY.nameCloseThreshold ? 'close' : 'different', score: score };
  }

  /* ---------- domains ---------- */
  function emailDomain(email) { var m = String(email || '').toLowerCase().match(/@([a-z0-9.\-]+)$/); return m ? m[1] : ''; }
  function siteDomain(url) { return String(url || '').toLowerCase().trim().replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[\/?#]/)[0]; }
  function skeleton(d) { return d.replace(/rn/g, 'm').replace(/vv/g, 'w').replace(/0/g, 'o').replace(/1/g, 'l').replace(/[\-_]/g, ''); }
  function isLookalike(candidate, known) {
    if (!candidate || !known || candidate === known) return false;
    var a = candidate.split('.')[0], b = known.split('.')[0];
    if (skeleton(a) === skeleton(b)) return true;
    if (b.length >= 6 && distance(a, b) <= 2) return true;
    var extra = skeleton(a).replace(skeleton(b), '');
    return skeleton(a).indexOf(skeleton(b)) >= 0 && /^(pay|payments|accounts|finance|billing|inc|group|global)$/.test(extra);
  }

  VO.v = { compact: compact, gstin: gstin, gstinCheckChar: gstinCheckChar, pan: pan, cin: cin, ifsc: ifsc, ein: ein, aba: aba, ukvat: ukvat, devat: devat, devatCheckDigit: devatCheckDigit, iban: iban, bic: bic, mod97: mod97, byCountry: BY_COUNTRY, splitName: splitName, compareNames: compareNames, distance: distance, emailDomain: emailDomain, siteDomain: siteDomain, isLookalike: isLookalike };
})();
