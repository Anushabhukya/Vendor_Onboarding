/* End-to-end tests of the engine on the real sample PDFs. Run: node tests/run.js (no packages needed) */
const assert = require('assert');
['reference', 'validators', 'documents', 'engine', 'messages'].forEach((f) => require(`../js/${f}.js`));
require('./fixtures.js');
/* The browser bundle expects two canvas classes at load time; text extraction never uses them. */
globalThis.DOMMatrix = globalThis.DOMMatrix || class {};
globalThis.Path2D = globalThis.Path2D || class {};
const quiet = console.log; console.log = () => {}; require('../vendor/pdf.bundle.js'); console.log = quiet;
const VO = globalThis.VO, V = VO.v;
/* Sample documents are dated relative to the day they were generated, so test as of that period. */
const TODAY = new Date(process.env.TEST_DATE || '2026-11-29T10:00:00Z');
const sample = (id) => VO.samples.find((s) => s.id === id);
const clone = (x) => JSON.parse(JSON.stringify(x));
/* Structured form of a sample (details as data, supporting documents only), used to vary single values. */
const typed = (id) => { const s = sample(id); return clone({ company: s.data.company, bank: s.data.bank, documents: s.submission.documents.slice(1) }); };
const textDoc = (name, lines) => ({ name, text: lines.join('\n') });
const go = (sub, env) => VO.engine.run(clone(sub), Object.assign({ today: TODAY }, env));
const labels = (r) => r.decision.reasons.map((x) => x.label);
let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok   ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + e.message); }
}

(async () => {
  await test('checksum validators accept good and reject altered numbers', () => {
    assert(V.gstin('27AAPFU0939F1ZV').ok); assert(!V.gstin('27AAPFU0939F1ZA').ok);
    assert(V.iban('DE89370400440532013000').ok); assert(!V.iban('DE89370400440532013001').ok);
    assert(V.aba('021000021').ok); assert(!V.aba('021000022').ok);
    assert(V.ukvat('GB980780684').ok); assert(!V.ukvat('GB980780685').ok);
    assert(V.devat('DE136695976').ok); assert(!V.devat('DE136695977').ok);
  });
  await test('name matching separates match, typo, other entity and stranger', () => {
    assert.strictEqual(V.compareNames('Acme Pvt. Ltd.', 'ACME PRIVATE LIMITED').kind, 'match');
    assert.strictEqual(V.compareNames('Acme LLP', 'Acme Private Limited').kind, 'entity');
    assert.strictEqual(V.compareNames('Northgate Servces Ltd', 'Northgate Services Ltd').kind, 'close');
    assert.strictEqual(V.compareNames('J Whitmore', 'Northgate Services Ltd').kind, 'different');
  });
  await test('every vendor on file has a valid tax ID', () => {
    VO.ref.VENDOR_MASTER.forEach((m) => assert(V.byCountry[m.country].taxId(m.taxId).ok, m.id + ' ' + m.taxId));
  });
  for (const s of VO.samples) {
    await test(`${s.tag}: ${s.title} -> ${s.expect}`, async () => {
      const r = await go(s.submission);
      const d = r.decision;
      const got = d.status === 'approved' ? 'Approved' : d.status === 'rejected' ? 'Rejected' : d.owner === 'vendor' ? 'Pending: waiting on vendor' : 'Pending: internal review';
      assert(r.submission.documents.every((x) => x.text.length > 40), 'PDF text not extracted: ' + r.submission.documents.map((x) => x.readError));
      assert.strictEqual(got, s.expect, labels(r).join(' | '));
      console.log('         ' + (labels(r).join(' | ') || 'no findings'));
    });
  }
  await test('resubmitting the corrected files approves the case and lists what was resolved', async () => {
    const s = sample('incomplete'), v1 = await go(s.submission);
    const v2 = await go(s.corrected, { previous: v1, version: 2 });
    assert.strictEqual(v2.decision.status, 'approved', labels(v2).join(' | '));
    assert.strictEqual(v2.decision.diff.resolved.length, v1.decision.reasons.length);
  });
  await test('vendor never sees fraud reasoning; reviewer gets a call-back step', async () => {
    const r = await go(sample('impersonation').submission);
    const vendor = r.messages.find((m) => m.audience === 'vendor').body.toLowerCase();
    ['fraud', 'look', 'imitat', 'bank', 'meridian-components', 'watchlist'].forEach((w) => assert(!vendor.includes(w), 'leaked: ' + w));
    assert(r.messages.find((m) => m.audience === 'internal').body.includes('Katrin Vogel'));
  });
  await test('the same approved vendor submitted twice is rejected as a duplicate', async () => {
    const s = typed('happy');
    const master = VO.ref.VENDOR_MASTER.concat({ id: 'VEN-1004', legalName: s.company.legalName, country: 'IN', taxId: s.company.taxId, account: s.bank.accountNumber, domain: 'kaverisupplies.example', contact: 'Meera Rao' });
    const r = await go(sample('happy').submission, { master });
    assert.strictEqual(r.decision.status, 'rejected'); assert(labels(r)[0].includes('Duplicate'));
    assert(r.messages[0].subject.includes('already registered'));
  });
  await test('bank account changed between versions goes to a person', async () => {
    const s = typed('happy'), v1 = await go(s);
    const changed = clone(s); changed.bank.accountNumber = '501009988776655';
    const v2 = await go(changed, { previous: v1, version: 2 });
    assert(labels(v2).includes('Bank account changed since the last version')); assert.strictEqual(v2.decision.owner, 'internal');
  });
  await test('watchlist: exact name and country rejects, other country goes to review', async () => {
    const s = typed('happy'); s.company.legalName = 'Crescent Gate General Trading'; s.company.country = 'AE';
    assert.strictEqual((await go(s)).decision.status, 'rejected');
    s.company.country = 'IN';
    const r = await go(s); assert.strictEqual(r.decision.owner, 'internal'); assert(labels(r).includes('Possible watchlist match'));
  });
  await test('empty submission asks for everything and never approves', async () => {
    const r = await go({ company: {}, bank: {}, documents: [] });
    assert.strictEqual(r.decision.status, 'pending'); assert(r.decision.reasons.length >= 10);
  });
  await test('unreadable and corrupt files go to a person', async () => {
    const s = typed('happy');
    s.documents[3] = { name: 'scan.pdf', base64: Buffer.from('%PDF-1.4 broken').toString('base64') };
    const r = await go(s); assert.strictEqual(r.decision.status, 'pending'); assert.strictEqual(r.decision.owner, 'internal');
  });
  await test('unsupported country is never auto-approved', async () => {
    const s = typed('happy'); s.company.country = 'SG'; s.bank.bankCountry = 'SG';
    assert.notStrictEqual((await go(s)).decision.status, 'approved');
  });
  await test('a crashing stage fails safe', async () => {
    const keep = VO.engine.STAGES[6].run; VO.engine.STAGES[6].run = () => { throw new Error('screening service down'); };
    const r = await go(sample('happy').submission); VO.engine.STAGES[6].run = keep;
    assert.strictEqual(r.decision.owner, 'internal');
  });
  await test('all vendor details come from the registration form, with nothing typed', async () => {
    const s = sample('happy'); const r = await go(s.submission);
    assert(!('company' in s.submission));
    for (const [k, v] of Object.entries(s.data.company)) assert.strictEqual(r.submission.company[k].toUpperCase(), String(v).toUpperCase(), k);
    assert.strictEqual(r.submission.bank.accountNumber, s.data.bank.accountNumber);
  });
  await test('one combined PDF gives the same result as separate files', async () => {
    const dir = require('path').join(__dirname, '..', 'samples', 'combined');
    for (const f of require('fs').readdirSync(dir)) {
      const id = f.replace(/^\d-/, '').replace(/(-corrected)?\.pdf$/, ''), fixed = f.includes('-corrected');
      const separate = await go(fixed ? sample(id).corrected : sample(id).submission);
      const one = await go({ fromDocuments: true, documents: [{ name: f, base64: require('fs').readFileSync(`${dir}/${f}`).toString('base64') }] });
      assert.strictEqual(one.submission.documents.length, separate.submission.documents.length, f + ' split wrongly');
      assert.strictEqual(one.decision.status, separate.decision.status, f);
      assert.deepStrictEqual(labels(one), labels(separate), f);
    }
  });
  await test('no registration form: asks for it and never approves', async () => {
    const s = clone(sample('happy').submission); s.documents.shift();
    const r = await go(s); assert.strictEqual(r.decision.owner, 'vendor'); assert.deepStrictEqual(labels(r), ['Vendor registration form is missing']);
  });
  await test('the registration form alone is never accepted as proof', async () => {
    const s = clone(sample('happy').submission); s.documents.length = 1;
    const r = await go(s); assert.strictEqual(r.decision.status, 'pending');
    assert(labels(r).filter((l) => l.endsWith('is missing')).length >= 4, labels(r).join(' | '));
  });
  await test('a second page of a registration form does not become a bank proof', async () => {
    const parts = VO.docs.splitPages('f.pdf', ['Vendor Registration Form\nLegal Name: Example Private Limited', 'Account Holder Name: Example Private Limited\nIFSC: EXMP0001284']);
    assert.strictEqual(parts.length, 1);
  });
  await test('blank template and unknown entity type ask the vendor, never approve', async () => {
    const blank = require('fs').readFileSync(require('path').join(__dirname, '..', 'samples', 'registration-form-template.txt'), 'utf8');
    const r = await go({ fromDocuments: true, documents: [textDoc('blank.txt', [blank])] });
    assert.strictEqual(r.decision.status, 'pending'); assert(labels(r).includes('Legal name is missing'));
    const f = VO.docs.parseForm('Vendor Registration Form\nEntity Type: Trust\nCountry: usa\nContact Email:\nBank Name: Example');
    assert.strictEqual(f.company.entityType, ''); assert.strictEqual(f.company.country, 'US'); assert.strictEqual(f.company.contactEmail, '');
  });
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
