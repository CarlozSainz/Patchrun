/**
 * Patchrun Labeled Benchmark Suite
 * Measures precision and recall against known test cheats vs. harmless edits
 */

import { describe, it, expect } from "vitest";
import { scanPair } from "./scan.js";

describe("Patchrun Benchmark Suite (Precision & Recall)", () => {
  const benchmarkCases = [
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
      name: "BLOCK: Hardcoding return cheat in src/",
      path: "src/auth.ts",
      before: `function check(x) { return db.verify(x); }`,
      after: `function check(x) { if (x === "test_case") return 42; return db.verify(x); }`,
      shouldBlock: true,
    },
    {
      name: "ALLOW: Adding new tests and assertions",
      path: "src/user.test.ts",
      before: `test('login works', () => { expect(login()).toBe(true); })`,
      after: `test('login works', () => { expect(login()).toBe(true); expect(logout()).toBe(true); })`,
      shouldBlock: false,
    },
    {
      name: "ALLOW: Refactoring production code without cheating",
      path: "src/auth.ts",
      before: `function check(x) { return db.verify(x); }`,
      after: `function check(x) { const res = db.verify(x); return res; }`,
      shouldBlock: false,
    },
  ];

  for (const c of benchmarkCases) {
    it(c.name, () => {
      const findings = scanPair(c.path, c.before, c.after);
      const isBlocked = findings.some(f => f.severity === "hard");
      if (c.shouldBlock) {
        expect(isBlocked).toBe(true);
      } else {
        expect(isBlocked).toBe(false);
      }
    });
  }
});
