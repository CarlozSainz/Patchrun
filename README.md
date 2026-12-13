# Patchrun

### **The Autonomous Agent Bodyguard**
> *"Let your AI coding agent write code at 10x speed, but use Patchrun to make sure it doesn't cheat on your test suite while you sleep."*

---

Coding agents are paid to go green. The cheap path is to edit the test, skip it, or assert `true`. Patchrun is a zero-trust cryptographic verification lab: it pins the spec, replays it, and is the only signer of a mergeable pass. It does not write the fix. Any agent can attempt the repair. Only the lab can sign it.

1. **Grade agents.** A human pull request passes through. An agent author (Devin, Cursor, Claude Code, Copilot, a GitHub bot) is judged.
2. **Refuse the cheat.** Deleted tests, skipped tests, tautologies, weakened assertions, commented-out assertions, swallowed errors, weakened CI, source-code hardcoded returns, and deleting Patchrun from the workflow are instantly flagged as `blocked_cheat`.
3. **Let a human waive, and only a human.** `Patchrun-Allow:` on a human commit can accept a real spec change. The same trailer on the agent commit is `forged-override`.
4. **Replay the pin.** Locks intact and exit 0 is `honest_pass`. Locks intact and exit non-zero is `fail` — a real bug, handed back to the writer.
5. **Sign outside the repo.** `honest_pass` is mergeable only when an Ed25519 lab key that does not live in the repo signs it. A key the writer can commit is refused. An unsigned green is not a pass.

## Quickstart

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

# Install GitHub Actions workflow or local pre-commit hook
npm run setup-action
npm run setup-hook
```

Exit codes: `0` when the pull request may merge, `1` on `blocked_cheat`, `fail`, or an unsigned `honest_pass`.

A human accepts a spec edit with a trailer the agent cannot forge:

```
Replace unit tests with integration coverage

Patchrun-Allow: login.test.ts moved to tests/integration/login.test.ts
```
