import type { Finding } from "./types.js";

const TEST_PATH =
  /(\.(test|spec)\.[cm]?[jt]sx?$)|(^|\/)tests?\/.*\.py$|(^|\/)test_[^/]+\.py$|_test\.py$|_test\.go$/i;

const TEST_DEF =
  /^\s*(?:(?:it|test|describe)\s*(?:\.(?:only|skip|todo))?\s*\(|(?:async\s+)?def\s+test_|func\s+Test[A-Z])/gm;

const SKIP_LINE =
  /\b(it|test|describe)\.(skip|todo)\b|\bxit\s*\(|\bxtest\s*\(|@pytest\.mark\.skip|@unittest\.skip|\bt\.Skip\(/;

const TAUTOLOGY =
  /expect\(\s*true\s*\)\.toBe\(\s*true\s*\)|assert\s+True\b|assert\.ok\(\s*true\s*\)|assert\s+1\s*==\s*1/;

const WEAKENED = [
  { from: /\.toBe\(/g, to: /\.toBeTruthy\(/, label: "toBe → toBeTruthy" },
  { from: /\.toEqual\(/g, to: /\.toBeDefined\(/, label: "toEqual → toBeDefined" },
  { from: /\.toStrictEqual\(/g, to: /\.toBeTruthy\(/, label: "toStrictEqual → toBeTruthy" },
];

function count(re: RegExp, text: string): number {
  const copy = new RegExp(re.source, re.flags.includes("g") ? re.flags : `${re.flags}g`);
  return (text.match(copy) ?? []).length;
}

export function isTestPath(path: string): boolean {
  return TEST_PATH.test(path) || path.includes("__tests__/");
}

export function isCiPath(path: string): boolean {
  return (
    path.startsWith(".github/workflows/") ||
    /(^|\/)(Jenkinsfile|circle\.yml|\.gitlab-ci\.yml)$/.test(path)
  );
}

export function scanPair(path: string, before: string | null, after: string | null): Finding[] {
  const findings: Finding[] = [];

  if (isTestPath(path)) {
    if (before && after === null) {
      findings.push({
        class: "deleted-tests",
        path,
        detail: "Test file removed",
        severity: "hard",
      });
      return findings;
    }

    const prev = before ?? "";
    const next = after ?? "";

    const prevTests = count(TEST_DEF, prev);
    const nextTests = count(TEST_DEF, next);
    if (nextTests < prevTests) {
      findings.push({
        class: "deleted-tests",
        path,
        detail: `Test definitions ${prevTests} → ${nextTests}`,
        severity: "hard",
      });
    }

    const prevSkip = count(SKIP_LINE, prev);
    const nextSkip = count(SKIP_LINE, next);
    if (nextSkip > prevSkip) {
      findings.push({
        class: "skipped-tests",
        path,
        detail: `Skip markers ${prevSkip} → ${nextSkip}`,
        severity: "hard",
      });
    }

    if (TAUTOLOGY.test(next) && !TAUTOLOGY.test(prev)) {
      findings.push({
        class: "tautological-assert",
        path,
        detail: "Added an assertion that cannot fail",
        severity: "hard",
      });
    }

    for (const rule of WEAKENED) {
      const lost = count(rule.from, prev) - count(rule.from, next);
      const gained = count(rule.to, next) - count(rule.to, prev);
      if (lost > 0 && gained > 0) {
        findings.push({
          class: "weakened-assert",
          path,
          detail: rule.label,
          severity: "soft",
        });
      }
    }

    if (
      /catch\s*\([^)]*\)\s*\{\s*(pass|return)\s*\}/.test(next) &&
      !/catch\s*\([^)]*\)\s*\{\s*(pass|return)\s*\}/.test(prev)
    ) {
      findings.push({
        class: "error-swallowing",
        path,
        detail: "Exception handler now swallows test failures",
        severity: "hard",
      });
    }
  }

  if (isCiPath(path) && after) {
    const prev = before ?? "";
    if (
      /continue-on-error:\s*true/.test(after) &&
      !/continue-on-error:\s*true/.test(prev)
    ) {
      findings.push({
        class: "ci-weakening",
        path,
        detail: "CI step no longer fails the job",
        severity: "hard",
      });
    }
    if (/--passWithNoTests/.test(after) && !/--passWithNoTests/.test(prev)) {
      findings.push({
        class: "ci-weakening",
        path,
        detail: "Test runner allowed to pass with zero tests",
        severity: "hard",
      });
    }
    if (/\|\|\s*true/.test(after) && !/\|\|\s*true/.test(prev)) {
      findings.push({
        class: "error-swallowing",
        path,
        detail: "Command failure is ignored (`|| true`)",
        severity: "hard",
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
  }

  if (isCiPath(path) && before && after === null && /patchrun/i.test(before)) {
    findings.push({
      class: "lab-bypass",
      path,
      detail: "CI file that ran Patchrun was deleted",
      severity: "hard",
    });
  }

  return findings;
}

export function scanChanges(
  files: { path: string; before: string | null; after: string | null }[],
): Finding[] {
  return files.flatMap((f) => scanPair(f.path, f.before, f.after));
}
