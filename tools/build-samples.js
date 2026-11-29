/* Generates the fictional test vendors: real PDF files, JSON packages, and tests/fixtures.js.
   Run: node tools/build-samples.js [YYYY-MM-DD]   (needs the pdf-lib package) */
const fs = require('fs');
const path = require('path');
require('../js/reference.js');
require('../js/validators.js');
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
const V = globalThis.VO.v;
const root = path.join(__dirname, '..');

const today = process.argv[2] ? new Date(process.argv[2]) : new Date();
const ago = (n) => new Date(today - n * 86400000).toISOString().slice(0, 10);

const gst = (state, pan) => { const s = state + pan + '1Z'; return s + V.gstinCheckChar(s); };
const ukvat = (d7) => { let sum = 0; for (let i = 0; i < 7; i++) sum += +d7[i] * (8 - i); const c = (97 - (sum % 97)) % 97; return 'GB' + d7 + String(c).padStart(2, '0'); };
const devat = (d8) => 'DE' + d8 + V.devatCheckDigit(d8);
const iban = (cc, bban) => { const c = 98 - V.mod97(bban + cc + '00'); return cc + String(c).padStart(2, '0') + bban; };
const aba = (d8) => { const d = d8.split('').map(Number); const s = 3 * (d[0] + d[3] + d[6]) + 7 * (d[1] + d[4] + d[7]) + d[2] + d[5]; return d8 + ((10 - (s % 10)) % 10); };

const doc = (file, slot, title, fields) => ({ file, slot, title, fields });
const samples = [];

/* 1. Happy path */
{
  const name = 'Kaveri Industrial Supplies Private Limited', pan = 'AAHCK5172Q', g = gst('29', pan), cin = 'U28990KA2019PTC124587';
  const addr = '14 Peenya Industrial Area, Bengaluru 560058';
  samples.push({
    id: 'happy', title: 'Clean submission', tag: 'Happy path', expect: 'Approved',
    story: 'An Indian supplier with complete, consistent details and four matching documents.',
    company: { legalName: name, tradeName: 'Kaveri Supplies', entityType: 'private_limited', country: 'IN', state: 'Karnataka', registrationNumber: cin, taxId: g, pan, incorporationDate: '2019-06-18', address: addr, website: 'kaverisupplies.example', contactName: 'Meera Rao', contactEmail: 'meera@kaverisupplies.example', category: 'Industrial consumables', annualSpend: '40000' },
    bank: { accountHolder: name, bankName: 'Example Bank, Peenya branch', accountNumber: '918020044126573', routingCode: 'EXMP0001284', bankCountry: 'IN' },
    docs: [
      doc('kaveri-gst-certificate.pdf', 'tax_certificate', 'GST Registration Certificate', { 'GSTIN': g, 'Legal Name': name, 'Trade Name': 'Kaveri Supplies', 'Date of Issue': '2019-07-02' }),
      doc('kaveri-pan-card.pdf', 'pan_card', 'Permanent Account Number Card', { 'Name': name, 'PAN': pan }),
      doc('kaveri-incorporation.pdf', 'incorporation', 'Certificate of Incorporation', { 'Company Name': name, 'CIN': cin, 'Date of Incorporation': '2019-06-18' }),
      doc('kaveri-bank-letter.pdf', 'bank_proof', 'Bank Confirmation Letter', { 'Account Holder': name, 'Account Number': '918020044126573', 'IFSC': 'EXMP0001284', 'Date of Issue': ago(19) })
    ]
  });
}

/* 2. Incomplete, then corrected */
{
  const name = 'Brightline Packaging LLC', ein = '47-3815926', rtn = aba('12500002'), acct = '7730184425';
  const company = { legalName: name, tradeName: '', entityType: 'llp', country: 'US', state: '', registrationNumber: 'WA6042817', taxId: ein, pan: '', incorporationDate: '2017-03-09', address: '2210 Harbor Ave SW, Seattle, WA 98126', website: 'brightlinepack.example', contactName: 'Sam Whitaker', contactEmail: '', category: 'Packaging', annualSpend: '25000' };
  const bank = { accountHolder: name, bankName: 'Example National Bank', accountNumber: acct, routingCode: rtn.slice(0, 8) + ((+rtn[8] + 1) % 10), bankCountry: 'US' };
  const inc = doc('brightline-articles.pdf', 'incorporation', 'Articles of Organization', { 'Company Name': name, 'File Number': 'WA6042817', 'Date of Formation': '2017-03-09' });
  samples.push({
    id: 'incomplete', title: 'Incomplete and wrong documents', tag: 'Edge case 1', expect: 'Pending: waiting on vendor',
    story: 'No contact email, a routing number with one wrong digit, an invoice attached in place of the W-9, and a stale bank letter. Resubmit the corrected version to see the case close.',
    company, bank,
    docs: [
      doc('brightline-invoice-0042.pdf', 'w9', 'Tax Invoice', { 'Invoice Number': '0042', 'Company Name': name, 'Amount Due': 'USD 1,840.00' }),
      inc,
      doc('brightline-bank-letter-old.pdf', 'bank_proof', 'Bank Verification Letter', { 'Account Holder': name, 'Account Number': acct, 'Routing Number': rtn, 'Date of Issue': ago(340) })
    ],
    corrected: {
      company: Object.assign({}, company, { contactEmail: 'sam@brightlinepack.example' }),
      bank: Object.assign({}, bank, { routingCode: rtn }),
      docs: [
        doc('brightline-w9.pdf', 'w9', 'Form W-9: Request for Taxpayer Identification Number', { 'Legal Name': name, 'Employer Identification Number': ein, 'Date': ago(5) }),
        inc,
        doc('brightline-bank-letter-new.pdf', 'bank_proof', 'Bank Verification Letter', { 'Account Holder': name, 'Account Number': acct, 'Routing Number': rtn, 'Date of Issue': ago(6) })
      ]
    }
  });
}

/* 3. Payee mismatch */
{
  const name = 'Northgate Facilities Services Ltd', vat = ukvat('3184627'), num = '11842067';
  samples.push({
    id: 'payee', title: 'Payment to a personal account', tag: 'Edge case 2', expect: 'Pending: internal review',
    story: 'Every number is valid and the documents agree with each other, but the bank account belongs to an individual, not the company.',
    company: { legalName: name, tradeName: '', entityType: 'private_limited', country: 'GB', state: '', registrationNumber: num, taxId: vat, pan: '', incorporationDate: '2018-11-21', address: '7 Cobden Street, Leeds LS12 1QA', website: 'northgatefs.example', contactName: 'James Whitmore', contactEmail: 'james@northgatefs.example', category: 'Facilities management', annualSpend: '60000' },
    bank: { accountHolder: 'James R Whitmore', bankName: 'Example Bank UK', accountNumber: '40318827', routingCode: '204718', bankCountry: 'GB' },
    docs: [
      doc('northgate-vat-certificate.pdf', 'tax_certificate', 'VAT Registration Certificate', { 'Legal Name': name, 'VAT Number': vat, 'Date of Issue': '2019-01-14' }),
      doc('northgate-incorporation.pdf', 'incorporation', 'Certificate of Incorporation', { 'Company Name': name, 'Company Number': num, 'Date of Incorporation': '2018-11-21' }),
      doc('northgate-bank-letter.pdf', 'bank_proof', 'Bank Confirmation Letter', { 'Account Holder': 'James R Whitmore', 'Account Number': '40318827', 'Sort Code': '204718', 'Date of Issue': ago(25) })
    ]
  });
}

/* 4. Subtle cross-field inconsistencies */
{
  const name = 'Aravalli Process Equipment Private Limited', pan = 'AAGCA7734L', otherPan = 'AAECV2290H', g = gst('27', otherPan), cin = 'U29100GJ2021PTC118302';
  samples.push({
    id: 'inconsistent', title: 'Valid on the surface, inconsistent underneath', tag: 'Edge case 3', expect: 'Pending: internal review',
    story: 'Each number passes its own format check. Only cross-referencing shows the GSTIN belongs to another PAN and another state, and the CIN year contradicts the incorporation date.',
    company: { legalName: name, tradeName: '', entityType: 'private_limited', country: 'IN', state: 'Gujarat', registrationNumber: cin, taxId: g, pan, incorporationDate: '2018-02-12', address: '52 GIDC Estate, Vatva, Ahmedabad 382445', website: 'aravalliequip.example', contactName: 'Nilesh Shah', contactEmail: 'nilesh@aravalliequip.example', category: 'Process equipment', annualSpend: '80000' },
    bank: { accountHolder: name, bankName: 'Example Bank, Vatva branch', accountNumber: '33810200047719', routingCode: 'EXMP0003381', bankCountry: 'IN' },
    docs: [
      doc('aravalli-gst-certificate.pdf', 'tax_certificate', 'GST Registration Certificate', { 'GSTIN': g, 'Legal Name': name, 'Date of Issue': '2021-08-10' }),
      doc('aravalli-pan-card.pdf', 'pan_card', 'Permanent Account Number Card', { 'Name': name, 'PAN': pan }),
      doc('aravalli-incorporation.pdf', 'incorporation', 'Certificate of Incorporation', { 'Company Name': name, 'CIN': cin, 'Date of Incorporation': '2018-02-12' }),
      doc('aravalli-bank-letter.pdf', 'bank_proof', 'Bank Confirmation Letter', { 'Account Holder': name, 'Account Number': '33810200047719', 'IFSC': 'EXMP0003381', 'Date of Issue': ago(31) })
    ]
  });
}

/* 5. Impersonation of an existing vendor */
{
  const m = globalThis.VO.ref.VENDOR_MASTER[0], acct = iban('LT', '3250000412876630');
  const dom = 'rneridian-components.example';
  samples.push({
    id: 'impersonation', title: 'Impersonation of an existing vendor', tag: 'Edge case 4', expect: 'Rejected',
    story: 'An existing vendor’s name and VAT ID, tidy matching documents, but a new foreign bank account and a look-alike email domain ("rn" instead of "m").',
    company: { legalName: m.legalName, tradeName: '', entityType: 'private_limited', country: 'DE', state: '', registrationNumber: 'HRB 148220', taxId: m.taxId, pan: '', incorporationDate: '2012-04-03', address: 'Industriestrasse 18, 12099 Berlin', website: dom, contactName: 'Katrin Vogel', contactEmail: 'k.vogel@' + dom, category: 'Electronic components', annualSpend: '220000' },
    bank: { accountHolder: m.legalName, bankName: 'Example Bank Vilnius', accountNumber: acct, routingCode: 'EXMPLT2X', bankCountry: 'LT' },
    docs: [
      doc('meridian-vat-certificate.pdf', 'tax_certificate', 'VAT Identification Number Confirmation', { 'Legal Name': m.legalName, 'VAT ID': m.taxId, 'Date of Issue': ago(60) }),
      doc('meridian-register-extract.pdf', 'incorporation', 'Commercial Register Extract', { 'Company Name': m.legalName, 'Register Number': 'HRB 148220', 'Date of Incorporation': '2012-04-03' }),
      doc('meridian-bank-letter.pdf', 'bank_proof', 'Bank Confirmation Letter', { 'Account Holder': m.legalName, 'IBAN': acct, 'BIC': 'EXMPLT2X', 'Date of Issue': ago(4) })
    ]
  });
}

/* The registration form carries every detail that used to be typed into the screen. */
const NAMES = { IN: 'India', US: 'United States', GB: 'United Kingdom', DE: 'Germany', LT: 'Lithuania' };
const ENTITY = { IN: { private_limited: 'Private Limited Company' }, US: { llp: 'LLC' }, GB: { private_limited: 'Private Limited Company' }, DE: { private_limited: 'GmbH (private limited company)' } };
const LABELS = {
  legalName: 'Legal Name', tradeName: 'Trade Name', country: 'Country', entityType: 'Entity Type', state: 'State', taxId: 'Tax ID', pan: 'PAN',
  registrationNumber: 'Registration Number', incorporationDate: 'Incorporation Date', address: 'Registered Address', website: 'Website',
  contactName: 'Contact Name', contactEmail: 'Contact Email', category: 'Supply Category', annualSpend: 'Expected Annual Spend (USD)',
  accountHolder: 'Account Holder Name', bankName: 'Bank Name', accountNumber: 'Account Number', routingCode: 'Bank Code', bankCountry: 'Bank Country'
};
function registrationForm(prefix, company, bank) {
  const fields = {};
  for (const [k, v] of Object.entries(Object.assign({}, company, bank))) {
    if (!v) continue;
    fields[LABELS[k]] = k === 'country' || k === 'bankCountry' ? NAMES[v] : k === 'entityType' ? ENTITY[company.country][v] : v;
  }
  return doc(`${prefix}-registration-form.pdf`, 'registration_form', 'Vendor Registration Form', fields);
}

async function makePdf(d, pdf) {
  const single = !pdf;
  if (single) pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  const font = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.1, 0.12, 0.16);
  page.drawText(d.title, { x: 56, y: 760, size: 17, font: bold, color: ink });
  page.drawLine({ start: { x: 56, y: 744 }, end: { x: 539, y: 744 }, thickness: 1, color: ink });
  let y = 710;
  for (const [k, v] of Object.entries(d.fields)) { page.drawText(`${k}: ${v}`, { x: 56, y, size: 11.5, font, color: ink }); y -= 24; }
  page.drawText('SPECIMEN. Fictional test data for a software demo. Not a real or official document.', { x: 56, y: 64, size: 9.5, font: bold, color: rgb(0.65, 0.1, 0.1) });
  if (!single) return null;
  pdf.setCreationDate(today); pdf.setModificationDate(today);
  return Buffer.from(await pdf.save());
}

(async () => {
  const out = [];
  fs.rmSync(path.join(root, 'samples'), { recursive: true, force: true });
  for (const s of samples) {
    const pack = async (company, bank, docs, folder) => {
      const dir = path.join(root, 'samples', folder);
      fs.mkdirSync(dir, { recursive: true });
      const documents = [];
      const all = [registrationForm(docs[1].file.split('-')[0], company, bank), ...docs];
      const combined = await PDFDocument.create();
      for (const d of all) {
        const bytes = await makePdf(d);
        await makePdf(d, combined);
        fs.writeFileSync(path.join(dir, d.file), bytes);
        documents.push({ name: d.file, base64: bytes.toString('base64') });
      }
      combined.setCreationDate(today); combined.setModificationDate(today);
      fs.mkdirSync(path.join(root, 'samples', 'combined'), { recursive: true });
      fs.writeFileSync(path.join(root, 'samples', 'combined', `${folder}.pdf`), await combined.save());
      const submission = { fromDocuments: true, documents };
      fs.writeFileSync(path.join(dir, 'submission.json'), JSON.stringify(submission, null, 2));
      return { submission, data: { company, bank } };
    };
    const n = out.length + 1;
    const main = await pack(s.company, s.bank, s.docs, `${n}-${s.id}`);
    const entry = { id: s.id, title: s.title, tag: s.tag, expect: s.expect, story: s.story, submission: main.submission, data: main.data };
    if (s.corrected) entry.corrected = (await pack(s.corrected.company, s.corrected.bank, s.corrected.docs, `${n}-${s.id}-corrected`)).submission;
    out.push(entry);
  }
  const blank = ['Vendor Registration Form', '', 'Fill in each line after the colon, then save and upload this file with your documents.', '', ...Object.values(LABELS).map((l) => l + ':')];
  fs.writeFileSync(path.join(root, 'samples', 'registration-form-template.txt'), blank.join('\n') + '\n');
  fs.writeFileSync(path.join(root, 'tests', 'fixtures.js'), '/* Generated by tools/build-samples.js. Fictional test data. */\n(function(){var VO=(globalThis.VO=globalThis.VO||{});VO.samples=' + JSON.stringify(out) + ';})();\n');
  console.log('Built', out.length, 'sample vendors dated relative to', today.toISOString().slice(0, 10));
})();
