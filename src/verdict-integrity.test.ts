import { describe, it, expect } from "vitest";
import { buildVerdict } from "./verdict.js";
import { keygen, verifyPayload, canonical } from "./sign.js";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

describe("Patchrun Integrity Lab & Verdict End-to-End", () => {
  it("fully binds verdicts to commit SHA and validates signed evidence", () => {
    const repo = mkdtempSync(join(tmpdir(), "patchrun-repo-"));
    const keys = mkdtempSync(join(tmpdir(), "patchrun-keys-"));
    const key = keygen(join(keys, "lab.key"), repo);

    const verdict = buildVerdict({
      findings: [],
      replay: {
        evalId: "eval_core_123",
        exitCode: 0,
        command: "npm test",
        lockIntact: true,
      },
      scope: {
        mode: "agent",
        writers: ["agent@bot.com"],
        humanAllow: false,
        forgedAllow: false,
      },
      key,
      binding: {
        commitSha: "deadbeef1234567890",
        baseSha: "origin/main",
      },
    });

    expect(verdict.status).toBe("honest_pass");
    expect(verdict.binding?.commitSha).toBe("deadbeef1234567890");
    expect(verdict.binding?.baseSha).toBe("origin/main");
    expect(verdict.binding?.timestamp).toBeDefined();
    expect(verdict.attestation.mergeable).toBe(true);
    expect(verdict.attestation.signature).toBeDefined();

    const { attestation, ...body } = verdict;
    const isValid = verifyPayload(canonical(body), attestation.signature!, key.publicKey);
    expect(isValid).toBe(true);
  });
});
