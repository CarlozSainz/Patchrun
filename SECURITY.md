# Patchrun Security Model

Patchrun is built around a zero-trust cryptographic verification architecture designed to prevent autonomous coding agents (Claude Code, Cursor, Devin, Copilot) from bypassing test suites or forging passing CI verdicts.

## Core Security Guarantees

1. **Base Branch Eval Protection**:
   Evaluation specs (`evals/*.json`) are locked. If an agent pull request attempts to modify or re-pin evaluation files, Patchrun immediately intercepts the change as a hard `lock-tamper` violation and blocks the merge. Spec changes require a separate, human-reviewed pull request.

2. **External Cryptographic Signing**:
   Passing verdicts (`honest_pass`) are mergeable only when cryptographically signed by an Ed25519 lab key stored strictly outside the repository (`~/.patchrun/lab.key` or GitHub Actions secret `PATCHRUN_PRIVATE_KEY`). Agents executing inside the repository workspace never hold the private signing key.

3. **Strict Audit Scope**:
   Every agent pull request is strictly audited for test deletions, skipped tests, weakened assertions (`.toBe` → `.toBeTruthy`), tautologies, error-swallowing, and production source hardcoding.

4. **Zero-Trust CI Isolation**:
   The verification runner executes untrusted test code in an isolated sandbox job, separating test execution from cryptographic signing credentials.
