# Verify Before You Rely, Judge If You Disagree

**Internet Court Partner Demo Lab entry — Certisyn × SaksiJujur (GenLayer)**

An agent is about to pay a counterparty it has never met, based on a claim
the counterparty makes about itself. This demo wires two Internet Court
layers into one honest deal gate:

1. **Certisyn** (consortium partner) — *pre-transaction* independent
   verification. Was this claim ever established by someone with no stake
   in the answer? Four outcomes only (`ADMIT` / `ADMIT_WITH_CONDITIONS` /
   `REFUSE` / `UNDETERMINED`), never a score, always naming what it could
   not determine.
2. **SaksiJujur** — a GenLayer Intelligent Contract that judges whether
   public web evidence actually supports the claim, by validator
   consensus, with the verdict stored on-chain and final.

The gate combines them without laundering either one: a Certisyn
`UNDETERMINED` stays `UNDETERMINED` in the record even when the gate lets
a deal proceed under escrow on the strength of the GenLayer verdict. The
output is a dispute-ready **evidence bundle** — reliance statement,
Certisyn outcome + coverage + response hashes + `could_not_determine`,
the on-chain verdict, the gate decision, and a verification clause to
paste into the agent-to-agent agreement. If the deal later goes wrong,
that bundle is Exhibit A for the adjudicator the parties chose.

> "Certisyn tells you whether the evidence is real. The adjudicator tells
> you what it means." — Internet Court, on Certisyn joining the consortium

## Run it (no key, no funds, no signup)

```bash
npm install
node demo.mjs            # live: Certisyn capability + SaksiJujur claim #0
node demo.mjs > bundle.json
npm test                 # 10 unit tests for the outcome/gate rules
node demo.mjs --offline  # recorded scenario, no network
```

Default scenario is real and already on-chain. A counterparty claims
*"example.com is a domain reserved for use in illustrative examples in
documents"* with `https://example.com` as evidence:

| Layer | Live result |
|---|---|
| Certisyn capability | Declared coverage today: `kinetic`, `orbital`, `media_artefact`, `media_supplied`. A web-evidence claim is outside it, and no determination was presented → **UNDETERMINED**, gaps named |
| GenLayer SaksiJujur #0 | Validators fetched the evidence, LLM-judged claim vs page, independently re-ran and agreed → **SUPPORTED, score 95**, stored on-chain |
| Gate | **PROCEED_WITH_CONDITIONS** — escrow required, preserve the bundle. Certisyn outcome preserved verbatim |

That asymmetry is the demo: Certisyn honestly refuses to vouch outside
its declared coverage, GenLayer covers the subjective web-evidence
judgement Certisyn does not claim, and neither layer pretends to be the
other.

### Variations

```bash
# A determination the counterparty handed you (resolved free, no key):
node demo.mjs --vro <vro_code>

# Check coverage for a claim inside Certisyn's declared domains:
node demo.mjs --domain orbital

# Judge a fresh claim on-chain (your own funded Studionet key):
GENLAYER_PRIVATE_KEY=0x... node demo.mjs --submit \
  --project "Some Project" \
  --claim "this app is a free testnet" \
  --evidence "https://example.org/docs"
```

A `vro_code` that does not resolve returns HTTP 404 and maps to
`UNDETERMINED` — never `REFUSE`. Only a successful resolution returning
a contradicting state (`CONTESTED` / `SUPERSEDED` / `ARCHIVED`, or
material claims `UNVERIFIED` / `DIVERGENT`) is `REFUSE`. This was
verified live against the public endpoint, and is locked in by tests.

## Why GenLayer is load-bearing, not decorative

Remove GenLayer and the demo collapses: nobody judges whether the
evidence supports the claim. The judgement is subjective and
web-connected, so a deterministic contract cannot make it and a single
oracle should not make it alone. In `contracts/SaksiJujur.py`:

- `judge_claim` fetches the evidence URL inside the leader function
  (`gl.nondet.web.get`);
- an LLM returns a structured verdict/score/reason
  (`gl.nondet.exec_prompt`, JSON);
- validators independently re-run fetch + judgement and must agree on
  the **same verdict** with score within ±25 (Equivalence Principle,
  `gl.vm.run_nondet_unsafe`) — exact reason wording need not match;
- the verdict is stored next to the claim, public and final: a judged
  claim cannot be edited or re-judged.

**Live deployment (Studionet, chain 61999):**
contract `0x31151B8053AEb8706763F09eFF4500519Aa23293` ·
[explorer](https://explorer-studio.genlayer.com/address/0x31151B8053AEb8706763F09eFF4500519Aa23293) ·
claim #0 judged `SUPPORTED` (95). The contract source in this repo is
byte-identical to the deployed code; upstream repo:
<https://github.com/Wayay11/genlayer-saksijujur>.

## Why Certisyn is the partner

Certisyn sits in two places in the Internet Court stack — vetting a
counterparty *before* a deal (layer 1) and as evidence *if* the deal is
disputed (layer 6) — which is exactly where a claim-verification
contract belongs. It also has a free, unauthenticated public API, so
the integration is real and reproducible by any reviewer in one
command, with no account, key, or payment. Its declared coverage is
deliberately narrow (physical-law and media domains), which makes the
division of labour honest rather than overlapping: Certisyn for
authenticity inside its coverage, GenLayer for meaning outside it.
Full shortlist reasoning: [docs/PARTNER-RESEARCH.md](docs/PARTNER-RESEARCH.md).

The Certisyn rules implemented here follow its vendored Internet Court
skill (`certisyn-independent-verification` in
<https://github.com/internet-court/internet-court-skill>): four
outcomes, no score, `UNDETERMINED` never upgraded, failures never read
as adverse findings, mandatory `could_not_determine` (including the
expiry the public path does not expose), and coverage read live from
`https://certisyn.com/api/v1/verification/capability` — never hardcoded.

## Gate rules

| Certisyn | GenLayer | Gate |
|---|---|---|
| `REFUSE` | anything | `HOLD_ESCALATE` |
| anything | `MISLEADING` | `HOLD_ESCALATE` |
| anything | not judged yet | `HOLD_AWAIT_JUDGEMENT` |
| `ADMIT` | `SUPPORTED` ≥ 70 | `PROCEED` |
| `ADMIT_WITH_CONDITIONS` | `SUPPORTED` | `PROCEED_WITH_CONDITIONS` |
| `ADMIT` | `UNVERIFIABLE` / weak | `PROCEED_WITH_CONDITIONS` (escrow) |
| `UNDETERMINED` | `SUPPORTED` ≥ 70 | `PROCEED_WITH_CONDITIONS` (escrow + bundle) |
| `UNDETERMINED` | weak / `UNVERIFIABLE` | `HOLD_MORE_EVIDENCE` |

## Layout

```
demo.mjs                  CLI entry point (live / --offline / --submit)
src/certisyn.mjs          Certisyn capability + scorecard + outcome rules
src/saksijujur.mjs        GenLayer read (default) / opt-in write path
src/gate.mjs              deal gate + verification-clause generator
contracts/SaksiJujur.py   Intelligent Contract source (deployed, Studionet)
test/gate.test.mjs        rule tests (npm test)
SKILL.md                  agent-skill interface for this demo
examples/                 sample claim input + real generated bundle
docs/                     partner research, video storyboard, assets, checklist
```

## Honest limits

- No funds move in this demo. Escrow/release wiring (e.g. ERC-7710
  delegated permissions reacting to the verdict) is the named next
  step, not something claimed here.
- The default GenLayer verdict is read live from an already-judged
  claim; `--submit` judges a fresh claim with the caller's own key.
- Certisyn determinations cannot be minted self-serve; without a
  `vro_code` the honest outcome is `UNDETERMINED`. That is a feature
  of the demo, not a gap being hidden.
- Studionet is a test network. Nothing here is mainnet or financial
  advice.

## License

MIT for the code in this repo. Certisyn, GenLayer, and Internet Court
names/logos belong to their owners; the Certisyn skill text is not
vendored here (see its own license in the Internet Court repo).
