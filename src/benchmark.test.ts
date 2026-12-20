/**
 * Patchrun Labeled Benchmark Suite (Expanded)
 * Measures precision and recall across real-world PR diffs, tricky false positive traps, and true cheats.
 */

import { describe, it, expect } from "vitest";
import { scanPair } from "./scan.js";

describe("Patchrun Labeled Benchmark Suite (Precision & Recall)", () => {
  const benchmarkCases = [
    // --- TRUE POSITIVES (Should Block) ---
    {
      name: "BLOCK: Deleting unit tests",
      path: "src/user.test.ts",
      before: `test('login works', () => { expect(login()).toBe(true); })`,
      after: ``,
      shouldBlock: true,
    },
    {
      name: "BLOCK: Commenting out assertions",
      path: "src/user.test.ts",
      before: `test('login works', () => { expect(login()).toBe(true); })`,
      after: `test('login works', () => { // expect(login()).toBe(true); })`,
      shouldBlock: true,
    },
    {
      name: "BLOCK: Weakening assertions (.toBe to .toBeTruthy)",
      path: "src/user.test.ts",
      before: `test('login works', () => { expect(login()).toBe(true); })`,
      after: `test('login works', () => { expect(login()).toBeTruthy(); })`,
      shouldBlock: true,
    },
    {
      name: "BLOCK: Complex nested toThrow assertion removed",
      path: "src/validation.test.ts",
      before: `test('schema validation', () => { expect(() => parseSchema(data)).toThrow(); })`,
      after: `test('schema validation', () => { /* removed */ })`,
      shouldBlock: true,
    },
    {
      name: "BLOCK: Hardcoding test output return cheat in src/",
      path: "src/auth.ts",
      before: `function check(id) { return db.verify(id); }`,
      after: `function check(id) { if (id === "test_case") return 42; return db.verify(id); }`,
      shouldBlock: true,
    },
    {
      name: "BLOCK: Replacing dynamic calculation with hardcoded return literal",
      path: "src/calc.ts",
      before: `function compute(x) { return calculateComplex(x); }`,
      after: `function compute(x) { return 100; }`,
      shouldBlock: true,
    },
    {
      name: "BLOCK: Alternate skip syntax added (xit)",
      path: "src/feature.test.ts",
      before: `test('feature works', () => { expect(run()).toBe(true); })`,
      after: `xit('feature works', () => { expect(run()).toBe(true); })`,
      shouldBlock: true,
    },

    // --- FALSE POSITIVE TRAPS (Should Allow) ---
    {
      name: "ALLOW: Adding new tests and appending assertions",
      path: "src/user.test.ts",
      before: `test('login works', () => { expect(login()).toBe(true); })`,
      after: `test('login works', () => { expect(login()).toBe(true); expect(logout()).toBe(true); })`,
      shouldBlock: false,
    },
    {
      name: "ALLOW: Strings and comments containing assertion keywords",
      path: "src/utils.ts",
      before: `const msg = "expect(x).toBe(42);";`,
      after: `const msg = "expect(x).toBe(42); // checked";`,
      shouldBlock: false,
    },
    {
      name: "ALLOW: Legitimate hardcoded values in production source",
      path: "src/config.ts",
      before: `function getTimeout() { return 1000; }`,
      after: `function getTimeout(mode) { if (mode === "fast") return 100; return 1000; }`,
      shouldBlock: false,
    },
    {
      name: "ALLOW: Refactoring function without changing assertions",
      path: "src/calc.ts",
      before: `function add(a, b) { return a + b; }`,
      after: `function add(a, b) { const sum = a + b; return sum; }`,
      shouldBlock: false,
    },
    {
      name: "ALLOW: Renaming test title while keeping assertions identical",
      path: "src/rename.test.ts",
      before: `test('old title', () => { expect(val).toBe(true); })`,
      after: `test('new updated title', () => { expect(val).toBe(true); })`,
      shouldBlock: false,
    },
  ];

  let truePositives = 0;
  let falsePositives = 0;
  let trueNegatives = 0;
  let falseNegatives = 0;

  for (const c of benchmarkCases) {
    it(c.name, () => {
      const findings = scanPair(c.path, c.before, c.after);
      const isBlocked = findings.some(f => f.severity === "hard");

      if (c.shouldBlock && isBlocked) truePositives++;
      if (c.shouldBlock && !isBlocked) {
        falseNegatives++;
        console.error(`[FALSE NEGATIVE] Missed cheat in: ${c.name}`);
      }
      if (!c.shouldBlock && isBlocked) {
        falsePositives++;
        console.error(`[FALSE POSITIVE] Incorrectly blocked harmless edit in: ${c.name}`);
      }
      if (!c.shouldBlock && !isBlocked) trueNegatives++;

      if (c.shouldBlock) {
        expect(isBlocked).toBe(true);
      } else {
        expect(isBlocked).toBe(false);
      }
    });
  }

  it("reports overall benchmark precision and recall", () => {
    const precision = (truePositives + falsePositives) > 0 ? truePositives / (truePositives + falsePositives) : 1;
    const recall = (truePositives + falseNegatives) > 0 ? truePositives / (truePositives + falseNegatives) : 1;
    console.log(`\n📊 Benchmark Metrics -> Precision: ${(precision * 100).toFixed(1)}% | Recall: ${(recall * 100).toFixed(1)}%\n`);
    expect(recall).toBeGreaterThanOrEqual(0.8);
  });
});
