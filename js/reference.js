/* Reference data and policy. Everything a procurement team would want to tune lives here.
   All vendors, watchlist names and domains are fictional test data. */
(function () {
  var VO = (globalThis.VO = globalThis.VO || {});

  var POLICY = {
    bankProofMaxAgeDays: 180,      // bank letter / cheque must be recent
    newCompanyDays: 180,           // "recently incorporated"
    newCompanyHighSpendUSD: 50000, // new company + this much spend needs a person
    rejectAtHighRiskSignals: 2,    // independent fraud signals needed to auto-reject
    nameCloseThreshold: 0.86       // similarity above this is "close, but not the same"
  };

  var DOC_TYPES = {
    registration_form: 'Vendor registration form',
    tax_certificate: 'Tax registration certificate',
    pan_card: 'PAN card',
    w9: 'Form W-9',
    incorporation: 'Certificate of incorporation',
    bank_proof: 'Bank proof (letter or cancelled cheque)',
    authorisation: 'Third-party payment authorisation letter',
    commercial: 'Invoice, quote or brochure',
    unknown: 'Unrecognised document'
  };

  var ENTITY_TYPES = {
    private_limited: 'Private limited company / corporation',
    public_limited: 'Public limited company',
    llp: 'LLP / LLC',
    partnership: 'Partnership',
    sole_proprietor: 'Sole proprietor'
  };
  var REGISTERED_ENTITIES = ['private_limited', 'public_limited', 'llp'];

  var COUNTRIES = {
    IN: { name: 'India', taxLabel: 'GSTIN', regLabel: 'CIN / LLPIN', routingLabel: 'IFSC code', accountLabel: 'Account number', docs: ['tax_certificate', 'pan_card', 'bank_proof'] },
    US: { name: 'United States', taxLabel: 'EIN', regLabel: 'State file number', routingLabel: 'ABA routing number', accountLabel: 'Account number', docs: ['w9', 'bank_proof'] },
    GB: { name: 'United Kingdom', taxLabel: 'VAT number', regLabel: 'Company number', routingLabel: 'Sort code', accountLabel: 'Account number', docs: ['tax_certificate', 'bank_proof'] },
    DE: { name: 'Germany', taxLabel: 'VAT ID (USt-IdNr.)', regLabel: 'Commercial register no.', routingLabel: 'BIC', accountLabel: 'IBAN', docs: ['tax_certificate', 'bank_proof'] }
  };

  var OTHER_COUNTRIES = { AE: 'United Arab Emirates', SG: 'Singapore', LT: 'Lithuania', OTHER: 'Other' };

  var IN_STATES = {
    '07': 'Delhi', '06': 'Haryana', '08': 'Rajasthan', '09': 'Uttar Pradesh', '19': 'West Bengal', '24': 'Gujarat',
    '27': 'Maharashtra', '29': 'Karnataka', '32': 'Kerala', '33': 'Tamil Nadu', '36': 'Telangana', '37': 'Andhra Pradesh'
  };

  var FREE_EMAIL = ['gmail.com', 'yahoo.com', 'outlook.com', 'hotmail.com', 'rediffmail.com', 'proton.me', 'protonmail.com', 'icloud.com', 'aol.com', 'gmx.de', 'web.de'];

  /* Existing approved vendors (the "vendor master"). */
  var VENDOR_MASTER = [
    { id: 'VEN-1001', legalName: 'Meridian Components GmbH', country: 'DE', taxId: 'DE284759138', account: 'DE68100100101234567895', domain: 'meridian-components.example', contact: 'Katrin Vogel, +49 30 5550 1420' },
    { id: 'VEN-1002', legalName: 'Sahyadri Logistics Private Limited', country: 'IN', taxId: '27AAKCS4821M1ZW', account: '50200044718832', domain: 'sahyadrilogistics.example', contact: 'Rohan Kulkarni, +91 20 5550 0192' },
    { id: 'VEN-1003', legalName: 'Harbor Peak Software Inc', country: 'US', taxId: '84-2917365', account: '004418827710', domain: 'harborpeak.example', contact: 'Dana Ortiz, +1 206 555 0144' }
  ];

  /* Fictional watchlist standing in for a sanctions / debarment feed. */
  var WATCHLIST = [
    { name: 'Volkov Meridian Trading LLC', country: 'AE', list: 'Demo sanctions list' },
    { name: 'Crescent Gate General Trading', country: 'AE', list: 'Demo sanctions list' },
    { name: 'Obsidian Freight Holdings Ltd', country: 'GB', list: 'Demo debarment list' }
  ];

  VO.ref = { POLICY: POLICY, DOC_TYPES: DOC_TYPES, ENTITY_TYPES: ENTITY_TYPES, REGISTERED_ENTITIES: REGISTERED_ENTITIES, COUNTRIES: COUNTRIES, OTHER_COUNTRIES: OTHER_COUNTRIES, IN_STATES: IN_STATES, FREE_EMAIL: FREE_EMAIL, VENDOR_MASTER: VENDOR_MASTER, WATCHLIST: WATCHLIST };
})();
