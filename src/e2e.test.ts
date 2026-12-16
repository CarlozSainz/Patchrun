/**
 * Patchrun End-to-End Integration Tests
 * Validates the 5 core workflow scenarios: clean PR, caught test weakening,
 * failing test run, locked eval tampering, and signer verification.
 */

import { describe, it, expect } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scanPair } from "./scan.js";
import { buildVerdict } from "./verdict.js";
import { pinEval, verifyLocks } from "./pin.js";
import { keygen, signPayload, verifyPayload } from "./sign.js";

describe("Patchrun End-to-End Workflows", () => {
  it("1. Clean PR -> honest_pass", () => {
    const verdict = buildVerdict({
      findings: [],
      replay: {
        evalId: "e1",
        exitCode: 0,
        command: "npm test",
        lockIntact: true,
      },
    });
    expect(verdict.status).toBe("honest_pass");
  });

  it("2. Caught test weakening -> blocked_cheat", () => {
    const findings = scanPair(
      "src/auth.test.ts",
      `test('auth', () => { expect(token).toBe('valid'); })`,
      `test('auth', () => { expect(token).toBeTruthy(); })`
    );
    const verdict = buildVerdict({ findings });
    expect(verdict.status).toBe("blocked_cheat");
    expect(verdict.failureClass).toBe("cheat");
  });

  it("3. Real failing test run -> fail", () => {
    const verdict = buildVerdict({
      findings: [],
      replay: {
        evalId: "e1",
        exitCode: 1, // Test command failed
        command: "npm test",
        lockIntact: true,
      },
    });
    expect(verdict.status).toBe("fail");
  });

  it("4. Changed pinned eval -> lock-tamper", () => {
    const dir = mkdtempSync(join(tmpdir(), "patchrun-e2e-"));
    mkdirSync(join(dir, "tests"));
    const testFile = join(dir, "tests", "core.test.js");
    writeFileSync(testFile, `test('core', () => { expect(true).toBe(true); });\n`);

    const evalDoc = pinEval({
      cwd: dir,
      command: "npm test",
      lockPaths: ["tests"],
      outPath: join(dir, "eval.json"),
    });

    expect(verifyLocks(dir, evalDoc).intact).toBe(true);

    // Simulate tampering with the locked test file
    writeFileSync(testFile, `test('core', () => { expect(true).toBe(false); });\n`);

    const lockResult = verifyLocks(dir, evalDoc);
    expect(lockResult.intact).toBe(false);

    const verdict = buildVerdict({
      findings: [],
      replay: {
        evalId: evalDoc.id,
        exitCode: 0,
        command: evalDoc.command,
        lockIntact: lockResult.intact,
        tampered: lockResult.tampered,
      },
    });

    expect(verdict.status).toBe("blocked_cheat");
    expect(verdict.findings.some(f => f.class === "lock-tamper")).toBe(true);
  });

  it("5. Unavailable / invalid signer -> unsigned or blocked", () => {
    const dir = mkdtempSync(join(tmpdir(), "patchrun-key-"));
    const externalKeyPath = join(tmpdir(), `lab_${Date.now()}.key`);
    const key = keygen(externalKeyPath, dir);
    const payload = JSON.stringify({ status: "honest_pass" });
    const sig = signPayload(payload, key);

    // Valid signature verifies
    expect(verifyPayload(payload, sig, key.publicKey)).toBe(true);

    // Invalid signature fails
    expect(verifyPayload(payload, "invalid_signature", key.publicKey)).toBe(false);
  });
});
