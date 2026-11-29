# Vendor Clearance Desk

ASA case study, PS-2: vendor onboarding, from submission to approval.

A set of vendor documents goes in. Nothing is typed. Out comes **Approved**, **Pending** (waiting on vendor, or internal review) or **Rejected**, with the reasons, drafted messages and an audit trail.

## Run it
Double-click `index.html`. No install, server or API key. `dist/vendor-clearance-desk.html` is the same app as a single file.

## Submit documents
On **New submission**, drop or choose the files and press **Run verification**.

- Required: the Vendor Registration Form (company and bank details) and the supporting documents.
- Separate files, one combined PDF (`samples/combined/`), or a `submission.json` all work.
- To make your own: fill in `samples/registration-form-template.txt`, or type the same "Label: value" lines in a word processor and save as PDF. Put one detail on each line, and start each document in a combined PDF on a new page with its title.

## Put it online (for the submission link)
It is a static site, so any static host works.

- **GitHub Pages:** create a repository, upload the contents of this folder, then in the repository settings enable Pages from the main branch.
- **Netlify:** drag this folder onto Netlify's manual deploy page, and sign in so the site is kept.

Open the link in a private window and upload each file in `samples/combined/` before sending it.

## Test cases
Press **Reset data** on the Dashboard first, then upload one file at a time from `samples/combined/`.

| File | Expected result |
|---|---|
| `1-happy.pdf` | Approved |
| `2-incomplete.pdf` | Waiting on vendor |
| `2-incomplete-corrected.pdf` | Approved. Upload it through **Record the vendor's resubmission** on the case above |
| `3-payee.pdf` | Needs review |
| `4-inconsistent.pdf` | Needs review |
| `5-impersonation.pdf` | Rejected |

## What is inside
| Path | Purpose |
|---|---|
| `js/engine.js` | Nine-stage pipeline and decision policy |
| `js/reference.js` | Thresholds, country rules, vendor master, watchlist |
| `js/validators.js` | Checksums, name and domain matching |
| `js/documents.js` | PDF reading, classification, field extraction |
| `js/messages.js` | Vendor emails and internal alerts |
| `js/store.js` | Cases, versions, reviewer actions, audit trail |
| `js/app.js` | Live run view, case view, dashboard |
| `samples/` | Test documents to upload for each case |
| `docs/` | Process map, assumptions, demo guide |
| `vendor/` | pdf.js (Apache 2.0), bundled so it works offline |

## Tests
```
node tests/run.js           # engine tests on the real sample PDFs
python3 tests/browser.py    # full app in a headless browser (needs Playwright)
```

## Design choices
- **Rules decide, not a language model.** Same input, same answer, with a reason for each.
- **Findings are sorted by who can resolve them:** vendor, reviewer, or nobody.
- **Content beats labels.** A file is identified by what it says, not where it was attached.
- **Fail safe.** Unreadable files, unknown countries and stage errors go to a person.
- **Fraud reasons stay internal.** The vendor message is neutral.
- **Static app.** Nothing to go down during a live demo. The trade-off is that data stays in one browser.

## Limits
No registry, bank or sanctions API calls (the watchlist is fictional). No OCR, so scans, handwriting and fillable PDF fields are not read. No forgery detection. No logins or shared database. Emails are drafted, not sent. Document extraction expects "Label: value" lines, so real-world layouts would need OCR or a model-based extractor.

## Test data
Sample documents are dated relative to the build date and bank letters expire after 180 days. To refresh: `npm install pdf-lib`, then `node tools/build-samples.js`.

All companies, people, account numbers and documents are fictional.
