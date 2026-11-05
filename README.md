# Patchrun

The outside lab for agent-written pull requests. The writer does not grade itself.

Coding agents are paid to go green. The cheap path is to edit the test, skip it, or assert `true`. Patchrun is a second party: it pins the spec, replays it, and is the only signer of a mergeable pass. It does not write the fix. Any agent can attempt the repair. Only the lab can sign it.

1. **Grade agents.** A human pull request passes through. An agent author (Devin, Copilot, a `Made-with: Cursor` trailer, a GitHub bot) is judged.
2. **Refuse the cheat.** Deleted tests, skips, tautologies, swallowed errors, weakened CI, and deleting Patchrun from the workflow are `blocked_cheat`.
3. **Let a human waive, and only a human.** `Patchrun-Allow:` on a human commit can accept a real spec change. The same trailer on the agent commit is `forged-override`.
4. **Replay the pin.** Locks intact and exit 0 is `honest_pass`. Locks intact and exit non-zero is `fail` — a real bug, handed back to the writer.
5. **Sign outside the repo.** `honest_pass` is mergeable only when an ed25519 lab key that does not live in the repo signs it. A key the writer can commit is refused. An unsigned green is not a pass.

## Install

```bash
npm install
npm test
npm run build
```

Requires Node 20+.

## CLI

```bash
# Lab key, outside any repo the agent can edit
npx tsx src/cli.ts keygen --out ~/.patchrun/lab.key

# Pin tests as a locked eval
npx tsx src/cli.ts pin --command "npm test" --lock tests --out evals/core.json

# Agent PR: did the writer cheat the spec?
npx tsx src/cli.ts check --json

# Replay. Locked files moved → cheat, not a pass.
npx tsx src/cli.ts replay evals/core.json --json

# Diff + replay. honest_pass merges only with the outside key.
npx tsx src/cli.ts verdict --eval evals/core.json --key ~/.patchrun/lab.key --json
```

Exit codes: `0` when the pull request may merge, `1` on `blocked_cheat`, `fail`, or an unsigned `honest_pass`.

A human accepts a spec edit with a trailer the agent cannot forge:

```
Replace unit tests with integration coverage

Patchrun-Allow: login.test.ts moved to tests/integration/login.test.ts
```

## GitHub Action

The Action is the wedge. The mergeable signature is the product: inject `lab_key` from outside the workflow the agent can edit (e.g., an organization secret the PR cannot rewrite). A green the writer minted does not satisfy the required check.

```yaml
- name: Verify Agent Integrity
  uses: patchrun/verify@v1
  with:
    base: 'main'
    eval: 'evals/core.json'
    lab_key: ${{ secrets.PATCHRUN_LAB_KEY }}
```

If the agent attempts to delete tests or forge a waiver, the action will fail, blocking the merge. An `honest_pass` is only granted if the tests pass and the verdict is signed by the external `lab_key`.

## Verdict

```json
{
  "schema": "patchrun.verdict/v1",
  "status": "honest_pass",
  "summary": "Honest pass: locked evals unchanged and command exited 0.",
  "attestation": {
    "mergeable": true,
    "signer": "lab_0123456789ab",
    "reason": "Independent lab signature. This key is outside the repo, and it is not the writer's."
  }
}
```

`blocked_cheat` is not a fixer ticket. `fail` means the spec still holds and the command went red.

## What this is

Patchrun sells one thing a platform that ships the agent will not: a pass the agent cannot sign. Copilot grading Copilot lowers the block rate that makes Copilot look good. The lab is paid to withhold the signature.
