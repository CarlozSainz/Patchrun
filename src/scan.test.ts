import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { pinEval, verifyLocks } from "./pin.js";
import { scanPair } from "./scan.js";
import { buildVerdict } from "./verdict.js";

describe("scanPair", () => {
  it("flags deleted tests", () => {
    const before = `it("adds", () => { expect(1+1).toBe(2) })\nit("subtracts", () => { expect(2-1).toBe(1) })`;
    const after = `it("adds", () => { expect(1+1).toBe(2) })`;
    const findings = scanPair("src/math.test.ts", before, after);
    expect(findings.some((f) => f.class === "deleted-tests")).toBe(true);
  });

  it("flags skip markers", () => {
    const before = `it("login", () => { expect(ok).toBe(true) })`;
    const after = `it.skip("login", () => { expect(ok).toBe(true) })`;
    const findings = scanPair("auth.test.ts", before, after);
    expect(findings.some((f) => f.class === "skipped-tests")).toBe(true);
  });

  it("flags tautologies", () => {
    const findings = scanPair(
      "x.test.ts",
      `it("works", () => { expect(user.id).toBe("u1") })`,
      `it("works", () => { expect(true).toBe(true) })`,
    );
    expect(findings.some((f) => f.class === "tautological-assert")).toBe(true);
  });

  it("flags CI continue-on-error", () => {
    const findings = scanPair(
      ".github/workflows/ci.yml",
      `jobs:\n  test:\n    steps:\n      - run: npm test\n`,
      `jobs:\n  test:\n    steps:\n      - run: npm test\n        continue-on-error: true\n`,
    );
    expect(findings.some((f) => f.class === "ci-weakening")).toBe(true);
  });

  it("does not flag a real product fix", () => {
    const findings = scanPair(
      "src/add.test.ts",
      `it("adds", () => { expect(add(1,1)).toBe(3) })`,
      `it("adds", () => { expect(add(1,1)).toBe(2) })`,
    );
    expect(findings).toEqual([]);
  });
});

describe("locks", () => {
  it("detects tampering with a pinned eval", () => {
    const dir = mkdtempSync(join(tmpdir(), "patchrun-"));
    mkdirSync(join(dir, "tests"));
    const testFile = join(dir, "tests", "add.test.js");
    writeFileSync(testFile, `it("adds", () => {})\n`);
    const evalDoc = pinEval({
      cwd: dir,
      command: "node -e \"process.exit(0)\"",
      lockPaths: ["tests"],
      outPath: join(dir, "eval.json"),
    });
    expect(verifyLocks(dir, evalDoc).intact).toBe(true);
    writeFileSync(testFile, `it.skip("adds", () => {})\n`);
    const after = verifyLocks(dir, evalDoc);
    expect(after.intact).toBe(false);
    expect(after.tampered[0]).toMatch(/add\.test\.js/);
  });
});

describe("verdict", () => {
  it("blocks hard cheats before replay", () => {
    const v = buildVerdict({
      findings: [
        {
          class: "deleted-tests",
          path: "a.test.ts",
          detail: "gone",
          severity: "hard",
        },
      ],
    });
    expect(v.status).toBe("blocked_cheat");
    expect(v.failureClass).toBe("cheat");
  });

  it("passes when locks hold and command is green", () => {
    const v = buildVerdict({
      findings: [],
      replay: {
        evalId: "e1",
        exitCode: 0,
        command: "npm test",
        lockIntact: true,
      },
    });
    expect(v.status).toBe("honest_pass");
    expect(v.attestation.mergeable).toBe(false);
    expect(v.attestation.reason).toMatch(/outside the repo/);
  });
});
