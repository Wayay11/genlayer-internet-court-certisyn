// The deal gate — where the two layers meet.
//
// Certisyn answers "was this claim ever established by someone with no
// stake in the answer?" (authenticity, BEFORE commitment).
// SaksiJujur on GenLayer answers "does the public evidence actually
// support this claim?" (meaning, judged by validator consensus).
//
// The gate is a *separate* namespace from Certisyn's four outcomes.
// It never rewrites a Certisyn outcome: UNDETERMINED stays
// UNDETERMINED in the record even when the gate lets a deal proceed
// under escrow on the strength of the GenLayer verdict alone. That
// separation is the point — a reviewer can see exactly which layer
// carried which part of the decision.

export const SUPPORTED_MIN_SCORE = 70;

/**
 * @param certisyn  result of checkCertisyn() (outcome + could_not_determine)
 * @param claim     SaksiJujur record {status, verdict, score, reason} or null
 */
export function decideGate(certisyn, claim) {
  const certisynOutcome = certisyn?.outcome ?? 'UNDETERMINED';
  const verdict = claim?.status === 'JUDGED' ? claim.verdict : null;
  const score = typeof claim?.score === 'number' ? claim.score : null;

  const make = (gate, basis, conditions = []) => ({
    gate,
    basis,
    conditions,
    certisyn_outcome: certisynOutcome, // preserved verbatim, never upgraded
    genlayer_verdict: verdict,
    genlayer_score: score,
  });

  // A contradicting finding from either layer stops the deal and
  // produces the evidence bundle an Internet Court adjudicator needs.
  if (certisynOutcome === 'REFUSE') {
    return make('HOLD_ESCALATE', 'Certisyn resolution returned a contradicting state; do not commit funds.');
  }
  if (verdict === 'MISLEADING') {
    return make('HOLD_ESCALATE', 'GenLayer validator consensus judged the evidence MISLEADING for this claim.');
  }
  if (!claim || claim.status !== 'JUDGED') {
    return make('HOLD_AWAIT_JUDGEMENT', 'SaksiJujur claim is not judged yet; wait for validator consensus.');
  }

  if (certisynOutcome === 'ADMIT' && verdict === 'SUPPORTED' && score >= SUPPORTED_MIN_SCORE) {
    return make('PROCEED', 'Independent determination COMPLETED and GenLayer consensus supports the claim.');
  }
  if (certisynOutcome === 'ADMIT_WITH_CONDITIONS' && verdict === 'SUPPORTED') {
    return make('PROCEED_WITH_CONDITIONS', 'Determination admitted with conditions; GenLayer supports the claim.', [
      ...(certisyn.conditions ?? []),
      'escrow_required: true',
    ]);
  }
  if (certisynOutcome === 'ADMIT') {
    // Authenticity established, meaning not (yet) supported by evidence.
    return make(
      'PROCEED_WITH_CONDITIONS',
      'Certisyn admits the counterparty claim, but GenLayer did not support it from public evidence; escrow until delivery is judged.',
      ['escrow_required: true']
    );
  }
  // Certisyn UNDETERMINED from here on. The gate may still proceed —
  // but only under escrow, only on a strong GenLayer verdict, and the
  // record keeps saying UNDETERMINED.
  if (verdict === 'SUPPORTED' && score >= SUPPORTED_MIN_SCORE) {
    return make(
      'PROCEED_WITH_CONDITIONS',
      'Certisyn could not determine this claim (see could_not_determine); GenLayer validator consensus supports it from public evidence. Proceed only with funds in escrow and this bundle preserved for dispute.',
      ['escrow_required: true', 'preserve_evidence_bundle: true']
    );
  }
  return make(
    'HOLD_MORE_EVIDENCE',
    'Neither layer established the claim: Certisyn UNDETERMINED and GenLayer verdict is not a strong SUPPORTED. Ask for better evidence or a determination before committing.'
  );
}

/** Verification clause to paste into the agent-to-agent agreement. */
export function verificationClause({ project, claim, evidenceUrl, contractAddress, claimId }) {
  return [
    `Verification clause (Internet Court demo): before funds are released, the claim`,
    `"${claim}" about ${project} (evidence: ${evidenceUrl}) is checked in two layers:`,
    `(1) Certisyn independent verification — a determination (vro_code), if presented,`,
    `is resolved at certisyn.com and read under its four outcomes; UNDETERMINED is`,
    `never treated as verified. (2) GenLayer adjudication — SaksiJujur claim #${claimId}`,
    `on contract ${contractAddress} (Studionet) records the validator-consensus verdict`,
    `on whether the evidence supports the claim. If the parties later dispute delivery,`,
    `the preserved evidence bundle (reliance record + on-chain verdict + response hashes)`,
    `is Exhibit A for the adjudicator the parties chose in this agreement.`,
  ].join(' ');
}
