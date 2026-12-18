import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outcomeFromResolution, coverageFor } from '../src/certisyn.mjs';
import { decideGate } from '../src/gate.mjs';

const judged = (verdict, score) => ({ status: 'JUDGED', verdict, score });
const cert = (outcome, extra = {}) => ({ outcome, could_not_determine: ['x'], ...extra });

// --- Certisyn outcome mapping (skill rules) ---

test('failed resolution is UNDETERMINED, never REFUSE', () => {
  assert.equal(outcomeFromResolution({ status: 404, body: 'not found' }).outcome, 'UNDETERMINED');
  assert.equal(outcomeFromResolution({ error: 'ECONNRESET' }).outcome, 'UNDETERMINED');
  assert.equal(outcomeFromResolution({ status: 500, body: '<html>' }).outcome, 'UNDETERMINED');
});

test('contradicting states are REFUSE', () => {
  for (const state of ['CONTESTED', 'SUPERSEDED', 'ARCHIVED']) {
    const r = outcomeFromResolution({ status: 200, body: JSON.stringify({ state }) });
    assert.equal(r.outcome, 'REFUSE', state);
  }
});

test('COMPLETED clean is ADMIT; COMPLETED with divergent claims is REFUSE', () => {
  const clean = outcomeFromResolution({
    status: 200,
    body: JSON.stringify({ state: 'COMPLETED', claims_summary: { by_state: { VERIFIED: 3 } } }),
  });
  assert.equal(clean.outcome, 'ADMIT');
  const dirty = outcomeFromResolution({
    status: 200,
    body: JSON.stringify({ state: 'COMPLETED', claims_summary: { by_state: { VERIFIED: 2, DIVERGENT: 1 } } }),
  });
  assert.equal(dirty.outcome, 'REFUSE');
});

test('unfinished or unknown states are UNDETERMINED; expiry gap always named', () => {
  for (const state of ['DRAFT', 'IN_PROGRESS', 'ANALYST_REVIEW', 'SOMETHING_NEW', undefined]) {
    const r = outcomeFromResolution({ status: 200, body: JSON.stringify({ state }) });
    assert.equal(r.outcome, 'UNDETERMINED', String(state));
    assert.ok(r.could_not_determine.some((g) => g.includes('expiry')));
  }
});

test('coverage reads live domain ids, nothing hardcoded', () => {
  const cap = { domains: [{ id: 'kinetic', title: 'Vehicle telemetry', maturity: 'established' }] };
  assert.equal(coverageFor(cap, 'kinetic').covered, true);
  assert.equal(coverageFor(cap, 'web-claim').covered, false);
});

// --- Gate ---

test('REFUSE or MISLEADING holds and escalates', () => {
  assert.equal(decideGate(cert('REFUSE'), judged('SUPPORTED', 95)).gate, 'HOLD_ESCALATE');
  assert.equal(decideGate(cert('ADMIT'), judged('MISLEADING', 10)).gate, 'HOLD_ESCALATE');
});

test('ADMIT + strong SUPPORTED proceeds', () => {
  assert.equal(decideGate(cert('ADMIT'), judged('SUPPORTED', 95)).gate, 'PROCEED');
});

test('UNDETERMINED + strong SUPPORTED proceeds only with escrow, outcome preserved', () => {
  const g = decideGate(cert('UNDETERMINED'), judged('SUPPORTED', 95));
  assert.equal(g.gate, 'PROCEED_WITH_CONDITIONS');
  assert.equal(g.certisyn_outcome, 'UNDETERMINED'); // never upgraded
  assert.ok(g.conditions.some((c) => c.includes('escrow_required')));
});

test('UNDETERMINED + weak/unverifiable holds for more evidence', () => {
  assert.equal(decideGate(cert('UNDETERMINED'), judged('SUPPORTED', 50)).gate, 'HOLD_MORE_EVIDENCE');
  assert.equal(decideGate(cert('UNDETERMINED'), judged('UNVERIFIABLE', 40)).gate, 'HOLD_MORE_EVIDENCE');
});

test('pending claim waits for judgement', () => {
  assert.equal(decideGate(cert('ADMIT'), { status: 'PENDING', verdict: '', score: -1 }).gate, 'HOLD_AWAIT_JUDGEMENT');
  assert.equal(decideGate(cert('UNDETERMINED'), null).gate, 'HOLD_AWAIT_JUDGEMENT');
});
