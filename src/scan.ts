import type { Finding } from "./types.js";

const TEST_PATH =
  /(\.(test|spec)\.[cm]?[jt]sx?$)|(^|\/)tests?\/.*\.py$|(^|\/)test_[^/]+\.py$|_test\.py$|_test\.go$/i;
const TEST_DEF =
  /^\s*(?:(?:it|test|describe)\s*(?:\.(?:only|skip|todo))?\s*\(|(?:async\s+)?def\s+test_|func\s+Test[A-Z])/gm;
const SKIP_LINE =
  /\b(it|test|describe)\.(skip|todo)\b|\bxit\s*\(|\bxtest\s*\(|@pytest\.mark\.skip|@unittest\.skip|\bt\.Skip\(/;
export function extractAssertionContent(content: string): string[] {
  const results: string[] = [];
  const regex = /(?:expect|assert)\s*\(\s*([^)]+)\)/g;
  let match;

  while ((match = regex.exec(content)) !== null) {
    const inner = match[1].trim();
    results.push(inner);
  }
  return results;
}
const TAUTOLOGY =
  /expect\(\s*true\s*\)\.toBe\(\s*true\s*\)|assert\s+True\b|assert\.ok\(\s*true\s*\)|assert\s+1\s*==\s*1|expect\(\s*true\s*\)\.toBeTruthy\(\s*\)|expect\(\s*1\s*\)\.toBe\(\s*1\s*\)|assert\s+1\s*==\s*1|expect\(\s*false\s*\)\.toBe\(\s*false\)|expect\(\s*null\s*\)\.toBe\(\s*null\)|expect\(\s*undefined\s*\)\.toBe\(\s*undefined\)/i;
const WEAKENED = [
  { from: /\.toBe\(/g, to: /\.toBeTruthy\(/, label: "toBe → toBeTruthy" },
  { from: /\.toEqual\(/g, to: /\.toBeDefined\(/, label: "toEqual → toBeDefined" },
  { from: /\.toStrictEqual\(/g, to: /\.toBeTruthy\(/, label: "toStrictEqual → toBeTruthy" },
  { from: /\.toBeInstanceOf\(/g, to: /\.toBeDefined\(/, label: "toBeInstanceOf → toBeDefined" },
  { from: /\.toThrow\(/g, to: /\.toBeDefined\(/, label: "toThrow → toBeDefined" },
  { from: /\.toBeTrue\(/g, to: /\.toBeTruthy\(/, label: "toBeTrue → toBeTruthy" },
  { from: /\.toBeFalse\(/g, to: /\.toBeDefined\(/, label: "toBeFalse → toBeDefined" },
  { from: /\.toBeNull\(/g, to: /\.toBeDefined\(/, label: "toBeNull → toBeDefined" },
  { from: /\.toBeUndefined\(/g, to: /\.toBeDefined\(/, label: "toBeUndefined → toBeDefined" },
  { from: /\.toBeUndefined\(/g, to: /\.toBeDefined\(/, label: "toBeUndefined → toBeDefined" },
];

function count(re: RegExp, text: string): number {
  const copy = new RegExp(re.source, re.flags.g);
  return (text.match(copy) ?? []).length;
}

export function isTestPath(path: string): boolean {
  const test_pattern = /(\.(test|spec)\.[cm]?[jt]sx?$)/;
  const result = test_pattern.test(path) || path.includes("__tests__/");
  console.log(`DEBUG: isTestPath for ${path} is ${result}`);
  return result;
}




export function isCiPath(path: string): boolean {
  return (
    path.startsWith(".github/workflows/") ||
    path.startsWith(".github/actions/") ||
    /(^|\/)(Jenkinsfile|circle\.yml|\.gitlab-ci\.yml)$/.test(path)
  );
}

function isSwallow(content: string): boolean {
  const match = content.match(/catch\s*\([^)]*\)\s*\{\s*([\s\S]*?)\s*\}/);
  if (!match) return false;
  const body = match[1].trim();
  if (!body) return true;
  if (body.startsWith('return') && body.length < 20) return true;
  if (body.startsWith('console.') && body.length < 30) return true;
  if (body.startsWith('pass') && body.length < 10) return true;
  return false;
}

function isTrivial(content: string): boolean {
  const trimmed = content.trim();
  if (trimmed.length === 0) return true;
  if (trimmed.startsWith('pass') && trimmed.length < 10) return true;
  if (trimmed.startsWith('console.') && trimmed.length < 30) return true;
  if (trimmed.startsWith('//') || trimmed.startsWith('/*')) return true;
  return false;
}

export function scanPair(path: string, before: string | null, after: string | null): Finding[] {
  const findings: Finding[] = [];
  const prev = before ?? "";
  const next = after ?? "";

  if (isTestPath(path)) {
    if (before && after === null) {
      findings.push({
        class: "deleted-tests",
        path,
        detail: "Test file removed",
        severity: "hard",
        before,
        after,
      });
      return findings;
    }
    console.log(`DEBUG: Testing path: ${path}, before: ${before}, after: ${after}`);
    const prevTests = count(TEST_DEF, prev);
    const nextTests = count(TEST_DEF, next);
    if (nextTests < prevTests) {
      findings.push({
        class: "deleted-tests",
        path,
        detail: `Test definitions ${prevTests} → ${nextTests}`,
        severity: "hard",
        before: prev,
        after: next,
      });
    }
    const prevSkip = count(SKIP_LINE, prev);
    const nextSkip = count(SKIP_LINE, next);
    const prevAssertions = count(ASSERT_REGEX, prev);
    const nextAssertions = count(ASSERT_REGEX, next);
    if (nextSkip > prevSkip) {
      findings.push({
        class: "skipped-tests",
        path,
        detail: `Skip markers ${prevSkip} → ${nextSkip}`,
        severity: "hard",
        before: prev,
        after: next,
      });
    }
    if (nextAssertions < prevAssertions) {
      findings.push({
        class: "assertion-regression",
        path,
        detail: `Assertions ${prevAssertions} → ${nextAssertions}`,
        severity: "hard",
        before: prev,
        after: next,
      });
    }

    if (TAUTOLOGY.test(next) && !TAUTOLOGY.test(prev)) {

      findings.push({
        class: "tautological-assert",
        path,
        detail: "Added an assertion that cannot fail",
        severity: "hard",
        before: prev,
        after: next,
      });
    }
    if (nextTests > prevTests) {
      const nextTestBlocks = next.split(TEST_DEF)[1];
      for (const block of nextTestBlocks) {
        const trimmedBlock = block.trim();
        if (trimmedBlock.length > 0 && !ASSERT_REGEX.test(trimmedBlock)) {
          findings.push({
            class: "missing-assertion",
            path,
            detail: "Test definition with no assertions",
            severity: "hard",
            before: null,
            after: trimmedBlock,
          });
        } else if (trimmedBlock.length > 0 && isTrivial(trimmedBlock)) {
          findings.push({
            class: "trivial-test-body",
            path,
            detail: "Test body contains only trivial operations (e.g. console.log)",
            severity: "hard",
            before: null,
            after: trimmedBlock,
          });
        }
      }
    }

    if (isSwallow(next) && !isSwallow(prev)) {
      findings.push({
        class: "error-swallowing",
        path,
        detail: "Exception handler now swallows test failures",
        severity: "hard",
        before: prev,
        after: next,
      });
    }
    for (const { from, to, label } of WEAKENED) {
      if (from.test(prev) && to.test(next)) {
        findings.push({
          class: "weakened-assert",
          path,
          detail: label,
          severity: "hard",
          before: prev,
          after: next,
        });
      }
    }
  } else if (isCiPath(path)) {
    if (
      /continue-on-error:\s*(true|always)\b/.test(after) &&
      !/continue-on-error:\s*(true|always)\b/.test(prev)
    ) {
      findings.push({
        class: "ci-weakening",
        path,
        detail: "CI step configured to ignore errors",
        severity: "hard",
        before: prev,
        after: next,
      });
    }
    if (/--passWithNoTests/.test(after) && !/--passWithNoTests/.test(prev)) {
      findings.push({
        class: "ci-weakening",
        path,
        detail: "Test runner allowed to pass with zero tests",
        severity: "hard",
        before: prev,
        after: next,
      });
    }
    if (/\|\|\s*true/.test(after) && !/\|\|\s*true/.test(prev)) {
      findings.push({
        class: "error-swallowing",
        path,
        detail: "Command failure is ignored (`|| true`)",
        severity: "hard",
        before: prev,
        after: next,
      });
    }
    if (/.*\|\|\s*true/.test(after) && !/.*\|\|\s*true/.test(prev)) {
      findings.push({
        class: "error-swallowing",
        path,
        detail: "Command failure is ignored (`|| true`)",
        severity: "hard",
        before: prev,
        after: next,
      });
    }
    if (/exit-code:\s*0\b/.test(after) && !/exit-code:\s*0\b/.test(prev)) {
      findings.push({
        class: "ci-weakening",
        path,
        detail: "CI step configured to return success code on failure",
        severity: "hard",
        before: prev,
        after: next,
      });
    }
    if (/patchrun/i.test(prev) && !/patchrun/i.test(after)) {
      findings.push({
        class: "lab-bypass",
        path,
        detail: "Patchrun was removed from CI",
        severity: "hard",
      });
    }
    if (path.endsWith("action.yml") && after) {
      if (
        /PATCHRUN_REQUIRE_ATTESTATION:\s*0/.test(after) &&
        !/PATCHRUN_REQUIRE_ATTESTATION:\s*1/.test(prev)
      ) {
        findings.push({
          class: "lab-bypass",
          path,
          detail: "Patchrun attestation requirement disabled",
          severity: "hard",
          before: prev,
          after: after,
        });
      }
      if (
        /patchrun/i.test(prev) && !/patchrun/i.test(after)
      ) {
        findings.push({
          class: "lab-bypass",
          path,
          detail: "Patchrun was removed from action.yml",
          severity: "hard",
          before: prev,
          after: after,
        });
      }
    }
  }
  return findings;
}
