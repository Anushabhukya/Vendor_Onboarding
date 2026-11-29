# Process map: vendor onboarding (PS-2)

## The problem in one paragraph
Before a company pays a new vendor, someone has to confirm the vendor is real and that the money will reach them. Today this is manual: forms arrive incomplete, documents are wrong, follow-up lives in an inbox, and a convincing but inconsistent submission can slip through and cause payment fraud.

**User:** a procurement reviewer. **Buyer:** the procurement or finance head. **Goal:** clean vendors get approved without effort, fixable ones are chased with a precise list, and risky ones reach a person with the evidence laid out.

## Input: documents only
Nothing is typed. The vendor sends files, either separately or as one combined PDF.

| Document | Role | Contains |
|---|---|---|
| Vendor Registration Form | The vendor's **claim** | Company: legal name, trade name, country, entity type, state, tax ID, PAN, registration number, incorporation date, address, website, contact, category, spend. Bank: account holder, bank, account number or IBAN, bank code, bank country |
| Tax certificate or W-9 | **Evidence** | Name and tax ID |
| PAN card (India) | Evidence | Name and PAN |
| Certificate of incorporation | Evidence | Name, registration number, date |
| Bank proof | Evidence | Account holder, account number, bank code, issue date |

The form is never counted as proof of itself.

## Flow

```mermaid
flowchart TD
  A[Upload documents] --> B[1 Intake: read files and registration form]
  B --> C[2 Completeness]
  C --> D[3 Read and classify documents]
  D --> E[4 Format and checksum]
  E --> F[5 Cross-reference]
  F --> G[6 Duplicate and fraud]
  G --> H[7 Watchlist]
  H --> I{8 Decision}
  I -->|hard stop or 2+ fraud signals| R[Rejected]
  I -->|judgement needed| P[Pending: internal review]
  I -->|only fixable items| V[Pending: waiting on vendor]
  I -->|nothing found| OK[Approved, vendor ID issued]
  P -->|approve| OK
  P -->|send back| V
  P -->|reject| R
  V -->|resubmission| B
  R --> M[9 Messages and audit trail]
  P --> M
  V --> M
  OK --> M
```

Every stage runs even after a problem is found, so the vendor hears about everything in one email.

## The one idea behind the rules
Each finding is sorted by **who can resolve it**.

| Finding type | Example | Goes to |
|---|---|---|
| Fix | missing field, bad checksum, expired or wrong document | Vendor |
| Review | payee name differs, tax ID belongs to another PAN, new bank account | Procurement |
| Hard stop | exact watchlist match, exact duplicate | Rejected |

Precedence: hard stop, then 2+ independent fraud signals, then review, then fix, then approve.

## Edge cases and why they were chosen

| # | Scenario | What makes it hard | Behaviour |
|---|---|---|---|
| 1 | Missing email, wrong routing digit, invoice instead of W-9, stale bank letter | Several fixable problems at once | One itemised email. Resubmission shows resolved / open / new |
| 2 | Bank account in a person's name | Every format check passes. There can be honest reasons | Held for review, asks for authorisation. Reviewer decides with a written reason |
| 3 | GSTIN embeds another PAN and state; CIN year wrong | Each field is valid alone | Cross-reference finds it. Held for review |
| 4 | Existing vendor's name and tax ID, new foreign account, look-alike domain | Documents agree with each other | Compared with vendor records. Rejected. Vendor gets a neutral reply, reviewer gets a call-back step |

Also handled, covered by tests: missing registration form, duplicate submission, bank account changed between versions, watchlist match and near match, unreadable or corrupt file, unsupported country, empty submission, a stage crashing (fails to human review).

## Assumptions
The guide says to make an assumption where something is ambiguous, note it, and move on.

1. Four countries (India, US, UK, Germany) have automated rules. Others go to a person.
2. "Recent" bank proof means issued within 180 days.
3. Two independent fraud signals justify automatic rejection. One goes to a person. A real client would tune this.
4. A free email address is noted but not blocking, because small vendors often use one.
5. The vendor master is the trusted record. Call-backs use its contact details, never the submitted ones.
6. The registration form uses one "Label: value" per line. Documents are assumed to be authentic files. The process checks consistency, not forgery.
7. Messages are drafted for a person to send. Nothing is emailed automatically.
