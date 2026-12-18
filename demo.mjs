#!/usr/bin/env node
// Internet Court Partner Demo Lab — Certisyn × SaksiJujur (GenLayer).
//
// One command, no key, no funds, no signup:
//
//   npm install
//   node demo.mjs
//
// Default scenario (real, already on-chain): a counterparty claims
// "example.com is a domain reserved for use in illustrative examples
// in documents" and points at https://example.com as evidence.
//   1. Certisyn: live capability check. A web-evidence claim is
//      outside its declared physical-law/media coverage and no
//      determination was presented -> UNDETERMINED, gaps named.
//   2. GenLayer: SaksiJujur claim #0 was judged by validator
//      consensus -> SUPPORTED (score 95), read live from Studionet.
//   3. Gate: PROCEED_WITH_CONDITIONS (escrow + preserve bundle).
//      The record still says Certisyn UNDETERMINED — never upgraded.
// Output: a dispute-ready evidence bundle (JSON) on stdout, a short
// human summary on stderr. Save it with:  node demo.mjs > bundle.json
//
// Options:
//   --project <name> --claim <text> --evidence <url>
//   --domain <id>        Certisyn claim domain to check coverage for
//                        (default: web-claim, i.e. outside coverage;
//                         try: kinetic, orbital, media_artefact)
//   --vro <code>         resolve a Certisyn determination the
//                        counterparty handed you
//   --claim-id <n>       SaksiJujur claim to read (default 0)
//   --submit             write path: submit + judge a fresh claim
//                        (needs GENLAYER_PRIVATE_KEY, your own
//                        funded Studionet key; spends test GEN)
//   --offline            skip live calls; use the recorded claim #0
//                        read-back and mark every layer as recorded

import { checkCertisyn } from './src/certisyn.mjs';
import { CONTRACT_ADDRESS, EXPLORER_URL, readClaim, submitAndJudge } from './src/saksijujur.mjs';
import { decideGate, verificationClause } from './src/gate.mjs';

const args = process.argv.slice(2);
const opt = (name, fallback = null) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback;
};
const flag = (name) => args.includes(`--${name}`);

const project = opt('project', 'Example Domain');
const claimText = opt(
  'claim',
  'example.com is a domain reserved for use in illustrative examples in documents'
);
const evidenceUrl = opt('evidence', 'https://example.com');
const domain = opt('domain', 'web-claim');
const vroCode = opt('vro');
let claimId = Number(opt('claim-id', '0'));
const offline = flag('offline');

// Recorded read-back of claim #0 (deployment.json in the upstream
// repo), used only with --offline and always labelled as recorded.
const RECORDED_CLAIM_0 = {
  claim: 'example.com is a domain reserved for use in illustrative examples in documents',
  evidence_url: 'https://example.com',
  id: 0,
  project: 'Example Domain',
  reason:
    'The example.com page explicitly states the domain is for use in documentation examples without needing permission, matching the claim.',
  score: 95,
  status: 'JUDGED',
  submitter: '0xBB1a8b3be82c74A6CbAc4610458bF96D3500725d',
  verdict: 'SUPPORTED',
};

async function main() {
  const decidedAt = new Date().toISOString();

  // Layer 1 — Certisyn (BEFORE commitment).
  let certisyn;
  if (offline) {
    certisyn = {
      outcome: 'UNDETERMINED',
      state: null,
      vro_code: vroCode,
      reason: 'offline mode: Certisyn was not called; no determination was established',
      could_not_determine: [
        'determination expiry is not exposed on the public resolution path',
        'offline mode: declared coverage was not read live',
      ],
      coverage: { declared_domains: [], claim_domain: domain, covered: false, domain: null },
      capability_digest: null,
      resolution_response_sha256: null,
      scorecard: null,
    };
  } else {
    certisyn = await checkCertisyn({ vroCode, claimDomain: domain });
  }

  // Layer 2 — GenLayer / SaksiJujur (validator-consensus judgement).
  let claimRecord;
  let claimSource;
  let writeTxs = null;
  if (flag('submit')) {
    const written = await submitAndJudge({ project, claim: claimText, evidenceUrl });
    claimId = written.claimId;
    claimRecord = written.record;
    writeTxs = { submit_tx: written.submitTx, judge_tx: written.judgeTx };
    claimSource = 'live write + read-back (Studionet)';
  } else if (offline) {
    claimRecord = RECORDED_CLAIM_0;
    claimSource = 'recorded read-back (offline mode; re-run without --offline for live)';
  } else {
    claimRecord = await readClaim(claimId);
    claimSource = 'live read (Studionet)';
  }

  // The gate.
  const gate = decideGate(certisyn, claimRecord);

  const bundle = {
    internet_court_evidence_bundle: {
      version: '1',
      decided_at: decidedAt,
      demo: 'Certisyn x SaksiJujur (GenLayer) — verify before you rely, judge if you disagree',
      reliance: {
        statement: claimText,
        project,
        evidence_url: evidenceUrl,
        material: true,
      },
      certisyn: {
        outcome: certisyn.outcome,
        reason: certisyn.reason,
        vro_code: certisyn.vro_code,
        state: certisyn.state,
        coverage: certisyn.coverage,
        capability_digest_at_decision: certisyn.capability_digest,
        resolution_response_sha256: certisyn.resolution_response_sha256,
        could_not_determine: certisyn.could_not_determine,
        evidence_grid: {
          independence: certisyn.outcome === 'ADMIT' ? 'E3' : 'below E3 (unverified)',
          timing: 'BEFORE',
          source: 'Certisyn public capability/scorecard endpoints (free, unauthenticated)',
        },
      },
      genlayer_saksijujur: {
        contract: CONTRACT_ADDRESS,
        network: 'GenLayer Studionet (chain 61999)',
        explorer: EXPLORER_URL,
        claim_id: claimId,
        claim_source: claimSource,
        record: claimRecord,
        ...(writeTxs ? { transactions: writeTxs } : {}),
        how_judged:
          'Validators fetched the evidence URL and an LLM judged claim vs evidence; validators independently re-ran both and had to agree on verdict with score within ±25 (Equivalence Principle). Verdict stored on-chain, final.',
      },
      gate,
      verification_clause: verificationClause({
        project,
        claim: claimText,
        evidenceUrl,
        contractAddress: CONTRACT_ADDRESS,
        claimId,
      }),
      honesty_notes: [
        'Certisyn outcome is preserved verbatim; the gate never upgrades UNDETERMINED to ADMIT.',
        'This bundle is contemporaneous evidence for a later dispute, not a guarantee the claim is true.',
        'No funds moved in this demo. Escrow/release wiring (e.g. ERC-7710) is the next integration step, not claimed here.',
      ],
    },
  };

  console.error('— Internet Court demo: Certisyn × SaksiJujur (GenLayer) —');
  console.error(`Claim:      "${claimText}" (${project})`);
  console.error(`Certisyn:   ${certisyn.outcome} — ${certisyn.reason}`);
  console.error(
    `GenLayer:   SaksiJujur #${claimId} ${claimRecord.status} ${claimRecord.verdict || ''} score=${claimRecord.score} (${claimSource})`
  );
  console.error(`Gate:       ${gate.gate} — ${gate.basis}`);
  if (gate.conditions.length) console.error(`Conditions: ${gate.conditions.join('; ')}`);
  console.error('Evidence bundle JSON follows on stdout.');
  console.log(JSON.stringify(bundle, null, 2));
}

main().catch((e) => {
  console.error('Demo failed:', String(e?.message ?? e));
  console.error('Tip: `node demo.mjs --offline` runs the recorded scenario without network.');
  process.exit(1);
});
