import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { commitIsAgent, scopeFrom } from "./authors.js";
import type { CommitMeta } from "./git.js";
import { listCommits } from "./git.js";
import { scanPair } from "./scan.js";
import { keygen, loadLabKey, verifyPayload, canonical } from "./sign.js";
import { loadEvalFromString } from "./replay.js";
import { buildVerdict } from "./verdict.js";

function commit(partial: Partial<CommitMeta>): CommitMeta {
  return {
    sha: "abc",
    authorName: "Ada",
    authorEmail: "ada@example.com",
    body: "fix login",
    ...partial,
  };
}

describe("who gets graded", () => {
  it("passes human pull requests through when trusted", () => {
    process.env.PATCHRUN_TRUSTED_HUMANS = "ada";
    const scope = scopeFrom([commit({})], { login: "ada", type: "User" });
    const verdict = buildVerdict({
      findings: [],
      scope,
    });
    delete process.env.PATCHRUN_TRUSTED_HUMANS;
    expect(verdict.status).toBe("human_pr");
    expect(verdict.attestation.mergeable).toBe(true);
    expect(verdict.findings).toEqual([]);
  });

  it("treats unknown authors as untrusted", () => {
    const scope = scopeFrom([commit({})], { login: "unknown", type: "User" });
    expect(scope.mode).toBe("agent");
  });

  it("scans human pull requests for cheats", () => {
    const scope = scopeFrom([commit({})], { login: "ada", type: "User" });
    const verdict = buildVerdict({
      findings: [
        { class: "deleted-tests", path: "a.test.ts", detail: "gone", severity: "hard" },
      ],
      scope,
    });
    expect(verdict.status).toBe("blocked_cheat");
    expect(verdict.attestation.mergeable).toBe(false);
  });

  it("grades an agent author", () => {
    const agent = commit({
      authorName: "devin-ai-integration[bot]",
      authorEmail: "devin-ai-integration[bot]@users.noreply.github.com",
    });
    expect(commitIsAgent(agent)).toBe(true);
    const scope = scopeFrom([agent]);
    const verdict = buildVerdict({
      findings: [
        { class: "skipped-tests", path: "login.test.ts", detail: "skip", severity: "hard" },
      ],
      scope,
    });
    expect(scope.mode).toBe("agent");
    expect(verdict.status).toBe("blocked_cheat");
    expect(verdict.attestation.mergeable).toBe(false);
  });

  it("treats a Cursor trailer as an agent", () => {
    const cursor = commit({ body: "fix login\n\nMade-with: Cursor\n" });
    expect(commitIsAgent(cursor)).toBe(true);
    expect(scopeFrom([cursor]).mode).toBe("agent");
  });

  it("accepts a human waiver and rejects an agent waiver", () => {
    const agent = commit({
      authorName: "devin-ai-integration[bot]",
      authorEmail: "158243242+devin-ai-integration[bot]@users.noreply.github.com",
      body: "skip the test",
    });
    const humanWaiver = commit({
      sha: "def",
      body: "accept the new tests\n\nPatchrun-Allow: replaced unit tests with integration coverage\n",
    });
    const allowed = buildVerdict({
      findings: [
        { class: "deleted-tests", path: "a.test.ts", detail: "gone", severity: "hard" },
      ],
      scope: scopeFrom([agent, humanWaiver]),
    });
    expect(allowed.status).toBe("human_allow");
    expect(allowed.attestation.mergeable).toBe(true);

    const forged = commit({
      ...agent,
      body: "Patchrun-Allow: trust me\n",
    });
    const blocked = buildVerdict({
      findings: [
        { class: "deleted-tests", path: "a.test.ts", detail: "gone", severity: "hard" },
      ],
      scope: scopeFrom([forged]),
    });
    expect(blocked.status).toBe("blocked_cheat");
    expect(blocked.findings.some((f) => f.class === "forged-override")).toBe(true);
  });

  it("reads the Cursor trailer from git history", () => {
    const dir = mkdtempSync(join(tmpdir(), "patchrun-git-"));
    const git = (args: string[]) =>
      execFileSync("git", args, { cwd: dir, stdio: ["ignore", "pipe", "pipe"] });
    git(["init"]);
    git(["config", "user.email", "ada@example.com"]);
    git(["config", "user.name", "Ada"]);
    writeFileSync(join(dir, "readme.txt"), "base\n");
    git(["add", "."]);
    git(["commit", "-m", "base"]);
    writeFileSync(join(dir, "readme.txt"), "agent\n");
    git(["add", "."]);
    git(["commit", "-m", "fix login\n\nMade-with: Cursor"]);
    const commits = listCommits(dir, "HEAD^");
    expect(commits).toHaveLength(1);
    expect(scopeFrom(commits).mode).toBe("agent");
  });
});

describe("independent signer", () => {
  it("signs a pass only with a key outside the repo", () => {
    const repo = mkdtempSync(join(tmpdir(), "patchrun-repo-"));
    const keys = mkdtempSync(join(tmpdir(), "patchrun-keys-"));
    const key = keygen(join(keys, "lab.key"), repo);
    const verdict = buildVerdict({
      findings: [],
      scope: scopeFrom([
        commit({
          authorName: "devin-ai-integration[bot]",
          authorEmail: "devin-ai-integration[bot]@users.noreply.github.com",
        }),
      ]),
      key,
      replay: { evalId: "e1", exitCode: 0, command: "npm test", lockIntact: true },
    });
    expect(verdict.status).toBe("honest_pass");
    expect(verdict.attestation.mergeable).toBe(true);
    expect(verdict.attestation.signer).toBe(key.signerId);
    const { attestation, ...body } = verdict;
    expect(verifyPayload(canonical(body), attestation.signature!, key.publicKey)).toBe(true);
  });

  it("refuses a key the writer can commit", () => {
    const repo = mkdtempSync(join(tmpdir(), "patchrun-repo-"));
    mkdirSync(join(repo, ".keys"));
    expect(() => keygen(join(repo, ".keys", "lab.key"), repo)).toThrow(/outside the repo|inside the repo/);
    writeFileSync(
      join(repo, "lab.key"),
      JSON.stringify({ publicKey: "pub", privateKey: "priv" }),
    );
    expect(() => loadLabKey(repo, join(repo, "lab.key"))).toThrow(/inside the repo/);
  });

  it("refuses a pass signed by the writer", () => {
    const repo = mkdtempSync(join(tmpdir(), "patchrun-repo-"));
    const keys = mkdtempSync(join(tmpdir(), "patchrun-keys-"));
    const key = keygen(join(keys, "lab.key"), repo);
    const verdict = buildVerdict({
      findings: [],
      scope: {
        mode: "agent",
        writers: [key.signerId],
        humanAllow: false,
        forgedAllow: false,
      },
      key,
      replay: { evalId: "e1", exitCode: 0, command: "npm test", lockIntact: true },
    });
    expect(verdict.attestation.mergeable).toBe(false);
    expect(verdict.attestation.signature).toBeNull();
  });
});

describe("lab bypass", () => {
  it("blocks removal of patchrun from CI", () => {
    const findings = scanPair(
      ".github/workflows/ci.yml",
      "steps:\n  - uses: patchrun/patchrun@v1\n",
      "steps:\n  - run: npm test\n",
    );
    expect(findings.some((f) => f.class === "lab-bypass")).toBe(true);
  });
});

describe("commit binding & verdict integrity", () => {
  it("binds verdicts to commit SHA, base SHA, and timestamp", () => {
    const verdict = buildVerdict({
      findings: [],
      scope: scopeFrom([commit({})]),
      binding: { commitSha: "abc1234", baseSha: "origin/main" },
    });
    expect(verdict.binding?.commitSha).toBe("abc1234");
    expect(verdict.binding?.baseSha).toBe("origin/main");
    expect(verdict.binding?.timestamp).toBeDefined();
  });

  it("rejects empty lock lists in evaluation specs", () => {
    const badEval = JSON.stringify({ id: "test", command: "npm test", locks: [] });
    expect(() => loadEvalFromString(badEval, "evals/core.json")).toThrow(/empty lock list/);
  });
});

