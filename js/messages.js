/* Message drafting. Rule: a vendor never sees fraud or watchlist reasoning, because it could tip off an attacker. */
(function () {
  var VO = (globalThis.VO = globalThis.VO || {});
  var PRIVATE = ['account_change', 'shared_account', 'lookalike_domain', 'bank_changed', 'sanctions', 'sanctions_possible', 'contact_domain'];
  var SIGN = '\n\nRegards,\nProcurement Operations';

  function list(items) { return items.map(function (t, i) { return (i + 1) + '. ' + t; }).join('\n'); }

  function safeAsks(reasons) {
    return reasons.filter(function (r) { return r.ask && PRIVATE.indexOf(r.signal) < 0; })
      .map(function (r) { return r.ask; }).filter(function (a, i, all) { return all.indexOf(a) === i; });
  }

  function draft(ctx) {
    var c = ctx.sub.company, d = ctx.decision, out = [];
    var to = c.contactEmail || '(no contact email given)';
    var hi = 'Hello ' + (c.contactName || 'there') + ',\n\n';
    var name = c.legalName || 'your company';
    var ref = 'Reference: ' + ctx.caseId + ' (version ' + ctx.version + ')';
    var sensitive = d.reasons.some(function (r) { return PRIVATE.indexOf(r.signal) >= 0; });

    if (d.status === 'approved') {
      out.push({ audience: 'vendor', to: to, subject: name + ' is approved as a vendor', body: hi + 'Your onboarding is complete. ' + name + ' is registered as vendor ' + d.vendorId + '.\n\nPlease quote this ID on every invoice. We will never accept a change of bank details by email alone.\n\n' + ref + SIGN });
    } else if (d.status === 'pending' && d.owner === 'vendor') {
      var asks = safeAsks(d.reasons);
      out.push({ audience: 'vendor', to: to, subject: 'Action needed: ' + asks.length + ' item(s) to finish onboarding ' + name, body: hi + 'We checked your submission and need the following before we can approve it:\n\n' + list(asks) + '\n\nPlease send corrected details quoting the reference below. Everything not listed here has been checked and does not need to be sent again unless it changes.\n\n' + ref + SIGN });
    } else if (d.status === 'pending') {
      /* With a fraud or watchlist signal open, ask for nothing: the reviewer decides what is safe to say. */
      var guarded = d.highRisk.length || d.reasons.some(function (r) { return /^sanctions/.test(r.signal || ''); });
      var a2 = guarded ? [] : safeAsks(d.reasons);
      out.push({ audience: 'vendor', to: to, subject: 'Your vendor application is under review', body: hi + 'We have received the application for ' + name + ' and a member of our team is reviewing it.' + (a2.length ? '\n\nTo help us finish, please send:\n\n' + list(a2) : '\n\nThere is nothing you need to do right now.') + '\n\n' + ref + SIGN });
    } else {
      var dup = d.reasons.filter(function (r) { return r.signal === 'duplicate'; })[0];
      if (dup && !sensitive) out.push({ audience: 'vendor', to: to, subject: name + ' is already registered with us', body: hi + 'Our records show this company and bank account are already registered, so we have closed this new application. No further action is needed. To change your details, speak to your usual procurement contact.\n\n' + ref + SIGN });
      else out.push({ audience: 'vendor', to: to, subject: 'Update on your vendor application', body: hi + 'We are not able to approve this application. If you believe this is a mistake, contact the person at our company who asked you to register.\n\n' + ref + SIGN });
    }

    if (d.status !== 'approved' && (d.owner !== 'vendor')) {
      var actions = [];
      var m = d.reasons.map(function (r) { return r.matched; }).filter(Boolean)[0];
      var has = function (s) { return d.reasons.some(function (r) { return r.signal === s; }); };
      if (m && (has('account_change') || has('lookalike_domain') || has('shared_account'))) actions.push('Call ' + m.contact + ' (the contact already on file) to ask whether they sent this. Do not use any phone number or email from this submission.', 'Do not change payment details for ' + m.id + '. Warn accounts payable.');
      if (has('payee_mismatch')) actions.push('Verify the account owner by phone and obtain a signed authorisation before approving.');
      if (has('sanctions') || has('sanctions_possible')) actions.push('Escalate to compliance. Do not pay or contract until cleared.');
      if (!actions.length) actions.push('Review the findings, then approve with a note, send back to the vendor, or reject.');
      out.push({ audience: 'internal', to: sensitive && (has('sanctions') || has('sanctions_possible')) ? 'compliance and procurement' : 'procurement reviewer', subject: (d.status === 'rejected' ? 'Rejected: ' : 'Review needed: ') + name + ' (' + ctx.caseId + ')', body: 'Outcome: ' + d.headline + '\nPolicy applied: ' + d.rule + '\n\nFindings:\n' + list(d.reasons.map(function (r) { return r.label + '. ' + r.detail; })) + '\n\nNext steps:\n' + list(actions) });
    }
    return out;
  }
  VO.messages = { draft: draft, PRIVATE: PRIVATE };
})();
