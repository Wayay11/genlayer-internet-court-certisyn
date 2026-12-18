// Certisyn layer — pre-transaction, independent verification.
//
// Implements the decision rules of the vendored Internet Court skill
// `certisyn-independent-verification`
// (github.com/internet-court/internet-court-skill,
//  vendored/certisyn/certisyn-independent-verification/SKILL.md):
//
//   * Four outcomes only: ADMIT / ADMIT_WITH_CONDITIONS / REFUSE /
//     UNDETERMINED. Never collapsed into a score.
//   * UNDETERMINED is never upgraded, and never inferred as REFUSE.
//     Only a successful resolution returning a contradicting state
//     (CONTESTED / SUPERSEDED / ARCHIVED, or a material claim
//     UNVERIFIED / DIVERGENT) is REFUSE.
//   * Every transport/availability failure is UNDETERMINED.
//   * `could_not_determine` is mandatory. The public resolution path
//     exposes no expiry field, so that gap is always named.
//   * Declared coverage is whatever the live capability endpoint says
//     today — never hardcoded from documentation.
//
// Free public endpoints, no key, no account:
//   GET https://certisyn.com/api/v1/verification/capability
//   GET https://certisyn.com/api/v1/public/scorecard/{vro_code}

import { createHash } from 'node:crypto';

export const CERTISYN_BASE = 'https://certisyn.com';
export const EXPIRY_GAP =
  'determination expiry is not exposed on the public resolution path';

export const sha256 = (text) =>
  'sha256:' + createHash('sha256').update(text).digest('hex');

async function fetchText(url, fetchImpl = fetch) {
  const res = await fetchImpl(url, { headers: { accept: 'application/json' } });
  const body = await res.text();
  return { status: res.status, body };
}

/** Fetch live declared coverage. Returns { ok, capability, digest, error }. */
export async function fetchCapability(fetchImpl = fetch) {
  const url = `${CERTISYN_BASE}/api/v1/verification/capability`;
  try {
    const { status, body } = await fetchText(url, fetchImpl);
    if (status !== 200) {
      return { ok: false, url, status, error: `capability endpoint returned HTTP ${status}` };
    }
    const capability = JSON.parse(body);
    return { ok: true, url, status, capability, digest: sha256(body) };
  } catch (e) {
    return { ok: false, url, error: `capability fetch failed: ${String(e).slice(0, 200)}` };
  }
}

/** Is `domainId` inside the coverage Certisyn declares right now? */
export function coverageFor(capability, domainId) {
  const domains = capability?.domains ?? [];
  const hit = domains.find((d) => d.id === domainId) ?? null;
  return {
    declared_domains: domains.map((d) => d.id),
    claim_domain: domainId ?? null,
    covered: Boolean(hit),
    domain: hit
      ? { id: hit.id, title: hit.title, maturity: hit.maturity, cannot_establish: hit.cannot_establish ?? [] }
      : null,
  };
}

/**
 * Pure mapping from a resolved scorecard to a Certisyn outcome.
 * `resolution` is { status, body } of the HTTP call, or { error }.
 */
export function outcomeFromResolution(resolution) {
  const could_not_determine = [EXPIRY_GAP];
  if (!resolution || resolution.error || resolution.status !== 200) {
    // A failed call is never evidence about the counterparty.
    return {
      outcome: 'UNDETERMINED',
      state: null,
      reason: resolution?.error
        ? `determination could not be resolved (${resolution.error})`
        : `determination could not be resolved (HTTP ${resolution?.status ?? 'unknown'})`,
      could_not_determine: [...could_not_determine, 'whether a determination exists for this counterparty'],
      scorecard: null,
      resolution_response_sha256: resolution?.body ? sha256(resolution.body) : null,
    };
  }
  let scorecard;
  try {
    scorecard = JSON.parse(resolution.body);
  } catch {
    return {
      outcome: 'UNDETERMINED',
      state: null,
      reason: 'scorecard response was not parseable JSON',
      could_not_determine,
      scorecard: null,
      resolution_response_sha256: sha256(resolution.body),
    };
  }
  const state = scorecard.state ?? null;
  const byState = scorecard.claims_summary?.by_state ?? {};
  const contradictingClaims = (byState.UNVERIFIED ?? 0) + (byState.DIVERGENT ?? 0);
  const base = {
    state,
    scorecard,
    resolution_response_sha256: sha256(resolution.body),
    could_not_determine,
  };
  if (['CONTESTED', 'SUPERSEDED', 'ARCHIVED'].includes(state)) {
    return { ...base, outcome: 'REFUSE', reason: `determination resolved to contradicting state ${state}` };
  }
  if (state === 'COMPLETED' && contradictingClaims > 0) {
    return {
      ...base,
      outcome: 'REFUSE',
      reason: `determination COMPLETED but ${contradictingClaims} material claim(s) UNVERIFIED/DIVERGENT`,
    };
  }
  if (state === 'COMPLETED') {
    return { ...base, outcome: 'ADMIT', reason: 'determination resolved COMPLETED with no contradicting claims' };
  }
  return {
    ...base,
    outcome: 'UNDETERMINED',
    reason: `determination state ${state ?? '(missing)'} does not support reliance yet`,
  };
}

/**
 * Full Certisyn check for one reliance.
 * Without a vro_code there is no determination to resolve, so the
 * outcome is UNDETERMINED — stated plainly, with the coverage answer
 * attached so the caller knows whether Certisyn could ever cover it.
 */
export async function checkCertisyn({ vroCode = null, claimDomain = null } = {}, fetchImpl = fetch) {
  const cap = await fetchCapability(fetchImpl);
  const coverage = cap.ok
    ? coverageFor(cap.capability, claimDomain)
    : { declared_domains: [], claim_domain: claimDomain, covered: false, domain: null };

  if (!vroCode) {
    const gaps = [EXPIRY_GAP, 'no Certisyn determination (vro_code) was presented by the counterparty'];
    if (!cap.ok) gaps.push(`declared coverage could not be read (${cap.error})`);
    else if (claimDomain && !coverage.covered) {
      gaps.push(
        `claim domain "${claimDomain}" is outside Certisyn's declared coverage today (${coverage.declared_domains.join(', ')})`
      );
    } else if (coverage.covered) {
      gaps.push('claim is inside declared coverage, but no determination exists yet (intake is human-supervised)');
    }
    return {
      outcome: 'UNDETERMINED',
      state: null,
      vro_code: null,
      reason: 'no determination presented; nothing independent was established before commitment',
      could_not_determine: gaps,
      coverage,
      capability_digest: cap.ok ? cap.digest : null,
      capability_error: cap.ok ? null : cap.error,
      resolution_response_sha256: null,
      scorecard: null,
    };
  }

  const url = `${CERTISYN_BASE}/api/v1/public/scorecard/${encodeURIComponent(vroCode)}`;
  let resolution;
  try {
    resolution = await fetchText(url, fetchImpl);
  } catch (e) {
    resolution = { error: String(e).slice(0, 200) };
  }
  const mapped = outcomeFromResolution(resolution);
  return {
    ...mapped,
    vro_code: vroCode,
    coverage,
    capability_digest: cap.ok ? cap.digest : null,
    capability_error: cap.ok ? null : cap.error,
  };
}
