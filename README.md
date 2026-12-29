# Patchrun

[![npm version](https://img.shields.io/npm/v/patchrun-cli.svg)](https://www.npmjs.com/package/patchrun-cli)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

### **The Autonomous Agent Bodyguard**
> *"Let your AI coding agent write code at 10x speed, but use Patchrun to make sure it doesn't cheat on your test suite while you sleep."*

---

Coding agents (Claude Code, Cursor, Devin, Copilot) are paid to go green. The cheap path is to edit the test, skip it, assert `true`, or weaken assertions. 

**Patchrun** is a zero-trust cryptographic verification lab that protects your codebase: it pins the test suite, replays it in CI, intercepts spec-cheats, and is the only signer of a mergeable pass. It does not write the fix—any agent can attempt the repair, but only the lab can sign it.

---

## How It Works

1. **Grade agents.** Human pull requests pass through automatically (`human_pr`). Agent pull requests are rigorously audited.
2. **Refuse the cheat.** Deleted tests, skipped tests, tautologies, weakened assertions (`.toBe` → `.toBeTruthy`), commented-out assertions, swallowed errors, and hardcoded production source returns are instantly flagged as `blocked_cheat`.
3. **Let a human waive, and only a human.** `Patchrun-Allow:` on a human commit can accept a real spec change. The same trailer on an agent commit is flagged as a `forged-override`.
4. **Replay the pin.** Locks intact and exit 0 is an `honest_pass`. 
5. **Sign outside the repo.** `honest_pass` is mergeable only when signed by an Ed25519 lab key that lives outside the repository (`~/.patchrun/lab.key`). An unsigned green pass is refused.

---

## Installation & Quickstart

Install and run directly from npm:
```bash
npx patchrun-cli check
```

Or build locally:
```bash
npm install
npm test
npm run build
```

Requires **Node 20+**.

---

## GitHub Actions Integration (v1.0.11)

Add Patchrun to your repository via `.github/workflows/patchrun.yml`:

```yaml
name: Patchrun Integrity Lab

on:
  pull_request:
    branches: [ main, master ]

jobs:
  verify:
    name: Verify Code Integrity & Tests (Untrusted Sandbox)
    runs-on: ubuntu-latest
    permissions:
      contents: read
      pull-requests: write
      issues: write

    steps:
      - name: Checkout Repository
        uses: actions/checkout@v4
        with:
          fetch-depth: 0

      - name: Run Patchrun Action
        uses: CarlozSainz/Patchrun@v1.0.21
        with:
          eval: evals/core.json
          post_comment: "true"
          fail_on_block: "true"
```

---

## CLI Usage

```bash
# 1. Generate lab signing key (outside any repo the agent can edit)
npx patchrun keygen --out ~/.patchrun/lab.key

# 2. Pin your test suite as a locked evaluation spec
npx patchrun pin --command "npm test" --lock src --out evals/core.json

# 3. Check working tree changes for agent cheats
npx patchrun check --json

# 4. Replay locked eval spec
npx patchrun replay evals/core.json --json

# 5. Generate cryptographically signed verdict
npx patchrun verdict --eval evals/core.json --key ~/.patchrun/lab.key --json

# 6. Public offline verification (Sigstore-style trust)
npx patchrun verify-verdict verdict.json --key lab.pub.pem
```

---

## Supported Languages & Frameworks

* **TypeScript / JavaScript**: ESTree-based AST assertion parsing (Vitest, Jest, `expect`, `assert`) and import usage validation.
* **Python**: Import extraction and test regression analysis (`pytest`, `unittest`).
* **C / C++**: Namespace/class scope tracking and preprocessor directive filtering (`#if 0`, `#ifdef`).

---

## Safe, Transparent Exceptions (Human Waivers)

If an agent pull request requires a legitimate specification change, an authorized human developer can commit with a signed waiver trailer:

```
Refactor test suite for integration coverage

Patchrun-Allow: src/auth.test.ts removed old unit assertions in favor of integration suite
```

*(Agent-authored commits carrying `Patchrun-Allow:` are automatically rejected under zero-trust rules).*

---

## Contact & Support

If you have questions, feedback, or want to connect:
- **GitHub**: [CarlozSainz](https://github.com/CarlozSainz)
- **Issues**: [GitHub Issues](https://github.com/CarlozSainz/Patchrun/issues)

---

## License

MIT
