# { "Depends": "py-genlayer:1jb45aa8ynh2a9c9xn3b7qqh8sm5q93hwfp7jqmwsfhh8jpz09h6" }

"""
SaksiJujur — an on-chain claim-verification registry.

Anyone can register a public claim about a project (for example
"this app is a free testnet" or "this token is audited") together
with an evidence URL. A second, permissionless step asks GenLayer
validators to fetch that URL and judge, with an LLM, whether the
evidence actually supports the claim. The verdict (SUPPORTED,
MISLEADING, or UNVERIFIABLE), a 0-100 confidence score, and a short
reason are stored on-chain next to the claim, so the judgement is
public, attributable to validator consensus, and cannot be quietly
edited afterwards.

This is the kind of subjective, web-connected decision that a
deterministic contract cannot make and a single oracle should not
make alone.
"""

import json

from genlayer import *

MAX_NAME = 80
MAX_CLAIM = 500
MAX_URL = 300
MAX_EVIDENCE_CHARS = 6000


class SaksiJujur(gl.Contract):
    owner: Address
    claim_count: u256
    # claim_id -> JSON blob describing the claim and (once judged) its verdict
    claims: TreeMap[u256, str]

    def __init__(self):
        self.owner = gl.message.sender_address
        self.claim_count = u256(0)

    # ------------------------------------------------------------------
    # Writes
    # ------------------------------------------------------------------
    @gl.public.write
    def submit_claim(self, project: str, claim: str, evidence_url: str) -> u256:
        """Register a claim plus the public evidence that should support it."""
        project = project.strip()
        claim = claim.strip()
        evidence_url = evidence_url.strip()
        if not project or len(project) > MAX_NAME:
            raise gl.vm.UserError("project name must be 1-80 characters")
        if not claim or len(claim) > MAX_CLAIM:
            raise gl.vm.UserError("claim must be 1-500 characters")
        if len(evidence_url) > MAX_URL or not (
            evidence_url.startswith("https://") or evidence_url.startswith("http://")
        ):
            raise gl.vm.UserError("evidence_url must be an http(s) URL up to 300 characters")

        claim_id = self.claim_count
        record = {
            "id": int(claim_id),
            "project": project,
            "claim": claim,
            "evidence_url": evidence_url,
            "submitter": str(gl.message.sender_address),
            "status": "PENDING",
            "verdict": "",
            "score": -1,
            "reason": "",
        }
        self.claims[claim_id] = json.dumps(record, sort_keys=True)
        self.claim_count = u256(int(claim_id) + 1)
        return claim_id

    @gl.public.write
    def judge_claim(self, claim_id: u256) -> str:
        """Fetch the evidence and let validator consensus judge the claim."""
        raw = self.claims.get(claim_id)
        if raw is None:
            raise gl.vm.UserError("unknown claim_id")
        record = json.loads(raw)
        if record["status"] == "JUDGED":
            raise gl.vm.UserError("claim already judged; verdicts are final")

        project = record["project"]
        claim = record["claim"]
        url = record["evidence_url"]

        def leader_fn() -> str:
            try:
                page = gl.nondet.web.get(url)
                evidence = str(page)[:MAX_EVIDENCE_CHARS]
            except Exception:
                evidence = "(evidence page could not be fetched)"
            prompt = (
                "You are an impartial fact-checker. Decide whether the evidence "
                "supports the claim about the project.\n"
                f"Project: {project}\n"
                f"Claim: {claim}\n"
                f"Evidence URL: {url}\n"
                f"Evidence page content (may be truncated):\n{evidence}\n\n"
                "Answer with ONLY a JSON object, no markdown, in this exact shape: "
                '{"verdict": "SUPPORTED" or "MISLEADING" or "UNVERIFIABLE", '
                '"score": integer 0-100 confidence that the claim is true, '
                '"reason": one short sentence}. '
                "Use UNVERIFIABLE when the evidence does not settle the claim."
            )
            answer = gl.nondet.exec_prompt(prompt, response_format="json")
            if isinstance(answer, str):
                answer = json.loads(answer)
            verdict = str(answer.get("verdict", "UNVERIFIABLE")).upper()
            if verdict not in ("SUPPORTED", "MISLEADING", "UNVERIFIABLE"):
                verdict = "UNVERIFIABLE"
            score = int(answer.get("score", 0))
            score = max(0, min(100, score))
            reason = str(answer.get("reason", ""))[:240]
            return json.dumps(
                {"verdict": verdict, "score": score, "reason": reason},
                sort_keys=True,
            )

        def validator_fn(leaders_res) -> bool:
            if not isinstance(leaders_res, gl.vm.Return):
                return False
            try:
                leader = json.loads(leaders_res.calldata)
                own = json.loads(leader_fn())
            except Exception:
                return False
            # Validators must independently reach the same verdict, with a
            # confidence score in the same neighbourhood. Exact wording of
            # the reason is not required to match.
            return (
                leader["verdict"] == own["verdict"]
                and abs(int(leader["score"]) - int(own["score"])) <= 25
            )

        judged = json.loads(gl.vm.run_nondet_unsafe(leader_fn, validator_fn))
        record["status"] = "JUDGED"
        record["verdict"] = judged["verdict"]
        record["score"] = judged["score"]
        record["reason"] = judged["reason"]
        self.claims[claim_id] = json.dumps(record, sort_keys=True)
        return json.dumps(record, sort_keys=True)

    # ------------------------------------------------------------------
    # Views
    # ------------------------------------------------------------------
    @gl.public.view
    def get_claim(self, claim_id: u256) -> str:
        raw = self.claims.get(claim_id)
        if raw is None:
            return json.dumps({"error": "unknown claim_id"})
        return raw

    @gl.public.view
    def get_claim_count(self) -> u256:
        return self.claim_count

    @gl.public.view
    def get_owner(self) -> str:
        return str(self.owner)
