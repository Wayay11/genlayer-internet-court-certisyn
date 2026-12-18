// SaksiJujur layer — GenLayer Intelligent Contract claim judgement.
//
// Contract (Studionet, chain 61999):
//   0x31151B8053AEb8706763F09eFF4500519Aa23293
//   https://explorer-studio.genlayer.com/address/0x31151B8053AEb8706763F09eFF4500519Aa23293
// Source: contracts/SaksiJujur.py (byte-identical to the deployed code;
// upstream repo https://github.com/Wayay11/genlayer-saksijujur).
//
// Why GenLayer is load-bearing here, not decorative: judging whether a
// public web page supports a natural-language claim is subjective and
// web-connected. The contract fetches the evidence inside the leader
// function (gl.nondet.web.get), an LLM returns a structured verdict
// (gl.nondet.exec_prompt), and validators independently re-run both
// steps and must agree on the verdict with score within ±25
// (Equivalence Principle via gl.vm.run_nondet_unsafe). The verdict is
// stored on-chain and final — it cannot be edited or re-judged.
//
// Default path is READ-ONLY (no key, no funds): read an already-judged
// claim. Writing a fresh claim + judgement is opt-in and needs the
// caller's own key in GENLAYER_PRIVATE_KEY — never hardcoded, never
// committed.

export const CONTRACT_ADDRESS = '0x31151B8053AEb8706763F09eFF4500519Aa23293';
export const EXPLORER_URL =
  'https://explorer-studio.genlayer.com/address/0x31151B8053AEb8706763F09eFF4500519Aa23293';

async function client(account) {
  const { createClient } = await import('genlayer-js');
  const { studionet } = await import('genlayer-js/chains');
  return createClient(account ? { chain: studionet, account } : { chain: studionet });
}

/** Read one claim record from chain. Throws on transport failure. */
export async function readClaim(claimId) {
  const c = await client(null);
  const raw = await c.readContract({
    address: CONTRACT_ADDRESS,
    functionName: 'get_claim',
    args: [BigInt(claimId)],
  });
  const record = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (record?.error) throw new Error(`SaksiJujur get_claim(${claimId}): ${record.error}`);
  return record;
}

export async function readClaimCount() {
  const c = await client(null);
  return Number(await c.readContract({ address: CONTRACT_ADDRESS, functionName: 'get_claim_count', args: [] }));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitAccepted(c, hash, label) {
  for (let i = 0; i < 60; i++) {
    const tx = await c.getTransaction({ hash });
    const status = String(tx.statusName ?? tx.status ?? '').toUpperCase();
    console.error(`${label} poll ${i}: ${status}`);
    if (['ACCEPTED', 'FINALIZED'].includes(status)) return tx;
    if (['UNDETERMINED', 'CANCELED'].includes(status)) {
      throw new Error(`${label} tx ${hash} ended ${status}`);
    }
    await sleep(10000);
  }
  throw new Error(`${label} tx ${hash} not accepted within 10 minutes`);
}

/**
 * Opt-in write path: submit a fresh claim and judge it.
 * Requires GENLAYER_PRIVATE_KEY (a funded Studionet/testnet key the
 * caller owns). Returns { claimId, submitTx, judgeTx, record }.
 */
export async function submitAndJudge({ project, claim, evidenceUrl }) {
  const key = process.env.GENLAYER_PRIVATE_KEY;
  if (!key) {
    throw new Error(
      'GENLAYER_PRIVATE_KEY is not set. The write path needs your own funded Studionet key; the default demo is read-only.'
    );
  }
  const { createAccount } = await import('genlayer-js');
  const account = createAccount(key);
  const c = await client(account);

  const before = await readClaimCount();
  const submitFees = await c.estimateTransactionFeesForWrite({
    address: CONTRACT_ADDRESS,
    functionName: 'submit_claim',
    args: [project, claim, evidenceUrl],
  });
  const submitTx = await c.writeContract({
    address: CONTRACT_ADDRESS,
    functionName: 'submit_claim',
    args: [project, claim, evidenceUrl],
    value: 0n,
    fees: { distribution: submitFees.distribution, feeValue: submitFees.feeValue },
  });
  await waitAccepted(c, submitTx, 'SUBMIT');
  const claimId = before; // ids are sequential from 0

  const judgeFees = await c.estimateTransactionFeesForWrite({
    address: CONTRACT_ADDRESS,
    functionName: 'judge_claim',
    args: [BigInt(claimId)],
  });
  const judgeTx = await c.writeContract({
    address: CONTRACT_ADDRESS,
    functionName: 'judge_claim',
    args: [BigInt(claimId)],
    value: 0n,
    fees: { distribution: judgeFees.distribution, feeValue: judgeFees.feeValue },
  });
  await waitAccepted(c, judgeTx, 'JUDGE');

  return { claimId, submitTx, judgeTx, record: await readClaim(claimId) };
}
