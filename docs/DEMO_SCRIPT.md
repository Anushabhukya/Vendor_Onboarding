# Demo guide

## Before you record or join the call
1. Open the live link in a fresh window. Go to **Dashboard** and press **Reset data** (re-running an approved vendor is correctly rejected as a duplicate).
2. Keep "Pause between stages" ticked.
3. Zoom the browser so text is readable on video.
4. Keep the `samples/` folder open. For a live upload, `samples/combined/1-happy.pdf` is one file holding every document.
5. Rehearse twice with a timer.

## 5-minute video script (say it in your own words)

**0:00 – 0:35 · Problem**
"Before a company pays a vendor, someone has to check they are real. Today that is manual, follow-up sits in inboxes, and one bad approval can send money to a fraudster. I built a process that returns approved, pending or rejected, shows why, and drafts the reply."

**0:35 – 1:40 · Happy path** (New submission → Choose files → `samples/combined/1-happy.pdf` → Run verification)
While stages run: "I type nothing. It splits one PDF into five documents, reads the vendor's details from the registration form, verifies check digits on the tax ID, then compares the form against the other documents. Nothing is found, so it approves, issues a vendor ID and drafts the welcome email." Open **Document reading** and one extracted PDF text.

**1:40 – 2:45 · Impersonation** (upload `samples/combined/5-impersonation.pdf`)
"These documents agree with each other, and a quick human check could pass it. But it reuses an existing vendor's tax ID with a new Lithuanian account, and the domain is spelled r-n instead of m." Show the two fraud signals, then both messages: "The sender learns nothing about why. The reviewer is told to call the contact we already have."

**2:45 – 3:50 · Incomplete, then fixed** (upload `samples/combined/2-incomplete.pdf`)
Run it. Show the itemised email. Press **Record the vendor's resubmission** → **Choose files** → `samples/combined/2-incomplete-corrected.pdf` → **Run verification**. "Same case, version 2, four items resolved, approved."

**3:50 – 4:30 · Human in the loop** (upload `samples/combined/3-payee.pdf`)
"Valid numbers, but the money would go to a person. There can be honest reasons, so the machine does not decide." Enter your name and a reason, send back. Point at the audit trail.

**4:30 – 5:00 · Dashboard and close**
"Every run, status and reason in one place. The decisions are rules, so each can be explained and tuned. It does not yet call government registries or read scans; those are my next steps."

## Live interview order
Reset → upload `1-happy` → `2-incomplete`, then its resubmission → `3-payee` → `4-inconsistent` → `5-impersonation` → Dashboard → Rules.

If asked to "try something": press **Reset data**, upload the files in `samples/1-happy/` but leave out the bank letter, and run. To change a value, edit `samples/registration-form-template.txt` and upload it with the supporting PDFs.

**Why a registration form plus documents?** The form is the vendor's claim and the documents are the evidence. Comparing them is how inconsistencies are found.

## Questions to prepare for

**Why rules and not an AI model for the decision?**
Money and compliance decisions must give the same answer every time and be explainable. Rules do that. A model would help with messy inputs: reading scans and unusual layouts, with its output still checked by the rules.

**So where did you use AI?**
Say what you actually did. For example: AI helped build the code, test data and documentation, and you reviewed and tested it. Do not claim a model runs inside the process; none does.

**What happens if document extraction fails?**
A missing document or unreadable file never passes silently. It becomes a request to the vendor or a review item.

**Why reject on two fraud signals but review on one?**
One signal often has an innocent explanation, such as a company changing banks. Two independent ones together are rarely innocent. The threshold is one line in `js/reference.js`.

**Isn't a false rejection costly?**
Yes. The reviewer is alerted on every rejection with the evidence. In production I would first run it in shadow mode and might route all fraud cases to review instead of auto-rejecting.

**How is a GSTIN verified?**
Format, embedded PAN and state code, and a base-36 check character. This proves it is well formed, not that it is registered. A registry lookup is the next step.

**What would break at scale?**
History lives in one browser. Production needs a database, logins, roles, a server-side pipeline, an email service and an append-only audit log. The audit trail here can be edited by anyone with browser access.

**How would you measure success?**
Time from submission to decision, share approved with no human touch, vendor round trips per case, and fraud or errors that got through.

**Why does each stage show a pause?**
The pause is only so people can follow. The checks take milliseconds, shown on each stage. Untick the box to run instantly.

## Learn these files before the interview
| File | What to be able to explain |
|---|---|
| `js/engine.js` | The nine stages and the `decide` function |
| `js/reference.js` | Every threshold and why |
| `js/validators.js` | One checksum and the name matching |
| `js/messages.js` | Why fraud reasons are withheld |
