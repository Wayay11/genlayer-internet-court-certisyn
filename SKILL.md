---
name: saksijujur-certisyn-gate
description: >
  Before an agent commits funds, signs, or delegates authority based on a
  counterparty's claim about itself, run the two-layer Internet Court
  gate: Certisyn independent verification (pre-transaction, four
  outcomes, never a score) plus SaksiJujur claim judgement by GenLayer
  validator consensus. Emits a dispute-ready evidence bundle and a
  verification clause for the agreement.
---

# Certisyn × SaksiJujur deal gate (Internet Court demo)

## When to use

A counterparty asserts something about itself ("this is a free testnet",
"this node was in orbit", "this work is audited") and you are about to
rely on it: pay, sign, delegate, or admit them to a deal.

## Procedure

1. **Name the reliance** in one sentence, with the evidence URL the
   counterparty points to. If you cannot, stop and ask.
2. **Run the gate** (no key, no funds, no signup for the read path):

   ```bash
   npm install
   node demo.mjs --project "<name>" --claim "<reliance>" \
     --evidence "<https://evidence-url>" \
     [--domain <certisyn-domain-id>] [--vro <vro_code>]
   ```

   - `--vro`: a Certisyn determination code the counterparty handed
     you. Resolved free at `certisyn.com`; a code that does not resolve
     is `UNDETERMINED`, never an adverse finding.
   - `--domain`: check the claim against Certisyn's live declared
     coverage (`kinetic`, `orbital`, `media_artefact`, `media_supplied`
     at last read — the endpoint is the authority, re-read every run).
   - Default GenLayer input is SaksiJujur claim #0 read live from
     Studionet. To judge the counterparty's actual claim on-chain, use
     `--submit` with your own funded Studionet key in
     `GENLAYER_PRIVATE_KEY`.
3. **Read the gate, not just the layers.** `PROCEED`,
   `PROCEED_WITH_CONDITIONS` (conditions are binding — escrow means
   escrow), `HOLD_MORE_EVIDENCE`, `HOLD_AWAIT_JUDGEMENT`, or
   `HOLD_ESCALATE`. The Certisyn outcome inside the bundle is verbatim:
   never present `UNDETERMINED` to the user as verified, trusted, or
   confirmed, and never collapse the four outcomes into a score.
4. **Preserve the bundle.** Save stdout JSON with the agreement; paste
   `verification_clause` into the agreement text. On dispute, the
   bundle is Exhibit A for the adjudicator the parties chose.

## Guardrails

- Never invent a `vro_code`, verdict, or score. Only a resolvable
  determination is a determination; only an on-chain judged claim is a
  GenLayer verdict.
- A failed call to either layer is `UNDETERMINED` / hold — never
  evidence against the counterparty.
- `could_not_determine` is mandatory output. Read it to the user when
  it is material (it usually is).
- This demo moves no funds. Do not claim escrow was executed; the gate
  only states the condition under which proceeding is defensible.
