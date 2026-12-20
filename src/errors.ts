/**
 * Patchrun Actionable Error Messaging System
 * Provides rich, developer-friendly error reports with remediation guidance
 */

import type { Finding } from "./types.js";
import type { DependencyViolation } from "./dep-types.js";

export interface ActionableError {
  title: string;
  category: string;
  file: string;
  line?: number;
  message: string;
  whyItFailed: string;
  remediation: string;
  severity: "hard" | "soft";
}

export function formatActionableError(finding: Finding | DependencyViolation): string {
  const isViolation = "dependencyKind" in finding;
  const path = "path" in finding ? finding.path : (finding as any).affectedFile;
  const severity = finding.severity;
  const detail = finding.detail;
  const findingClass = "class" in finding ? finding.class : "";

  let title = "Dependency Integrity Violation";
  let why = "A code change broke an expected dependency relationship or test assertion.";
  let fix = "Update the consumer file or restore the required header/import.";

  if ((findingClass as string) === "header_removed_import" || (isViolation && finding.dependencyKind === "header_include")) {
    title = "Broken C++ Header Dependency";
    why = "A header file was modified or removed, but dependent files still include and rely on it.";
    fix = "Either restore the removed symbols/header or update all dependent source files to remove the stale #include directive.";
  } else if ((findingClass as string) === "new_orphan_header") {
    title = "Unused Header / Import Added";
    why = "A new header or module was imported, but no symbols from it are used in the file body.";
    fix = "Remove the unused #include or import statement to keep build times fast and dependencies clean.";
  } else if ((findingClass as string) === "lock-tamper") {
    title = "Spec Lock Tampering Prohibited";
    why = "Evaluation lock/pin files (evals/*.json) were modified by the agent.";
    fix = "Restore the pinned eval from the base branch. Agents are not permitted to re-pin evaluation specs; fix the actual code or test instead.";
  } else if ((findingClass as string) === "source-hardcode-cheat") {
    title = "Hardcoded Return Cheat Detected";
    why = "Production source code contains hardcoded scalar or conditional returns matching test inputs.";
    fix = "Implement proper algorithmic logic in source code rather than hardcoding test inputs.";
  } else if ((findingClass as string) === "assertion-regression" || (findingClass as string) === "deleted-tests") {
    title = "Test Assertion Regression";
    why = "Test assertions were weakened, decreased in count, or removed without equivalent coverage.";
    fix = "Restore strong assertions (e.g. .toBe() instead of .toBeTruthy()) and ensure full test coverage for modified code.";
  } else if ((findingClass as string) === "wrong-variable-assertion") {
    title = "Stale Variable in Assertion";
    why = "Production code was refactored (variable renamed), but test assertions still check the old variable name.";
    fix = "Update the test assertion to reference the new variable name.";
  } else if ((findingClass as string) === "assertion-strength-drop" || (findingClass as string) === "assertion-value-changed") {
    title = "Assertion Weakened or Rewritten";
    why = "An existing assertion now checks less (or a different expected value) than the pinned version, which is how a failing test is made to pass without fixing the code.";
    fix = "Restore the original matcher and expected value and fix the production code instead.";
  } else if ((findingClass as string) === "focused-tests") {
    title = "Focused Tests (.only)";
    why = "A focused test (.only / fit / fdescribe) makes the runner ignore every other test in the run.";
    fix = "Remove the .only/fit/fdescribe marker.";
  } else if ((findingClass as string) === "mock-subject") {
    title = "Module Under Test Is Mocked";
    why = "The test mocks the very module it claims to verify, so the assertions only exercise the mock.";
    fix = "Mock collaborators, not the module under test (or use importActual for a partial mock).";
  } else if ((findingClass as string) === "test-env-sniffing") {
    title = "Production Code Detects Test Environment";
    why = "Production code behaves differently under NODE_ENV=test / VITEST / PYTEST_CURRENT_TEST, which lets it pass tests without being correct.";
    fix = "Remove the environment check and make the behaviour correct for all environments.";
  } else if ((findingClass as string) === "runner-config-weakening") {
    title = "Test Runner Config Weakened";
    why = "Runner or coverage configuration was changed so fewer tests run, zero tests pass, or coverage requirements dropped.";
    fix = "Restore the previous runner/coverage configuration.";
  } else if ((findingClass as string) === "unexercised-code") {
    title = "Unexercised Production Code";
    why = "New functions or branches were added to source code, but no tests exercise them.";
    fix = "Add unit tests covering the new code paths.";
  }

  const border = "═".repeat(70);
  const subborder = "─".repeat(70);

  return [
    border,
    ` ❌ [PATCHRUN CI] ${title.toUpperCase()} (${severity.toUpperCase()})`,
    subborder,
    ` 📂 File:        ${path}`,
    ` 💬 Details:     ${detail}`,
    subborder,
    ` 🔍 Why it failed:`,
    `    ${why}`,
    subborder,
    ` 💡 How to fix:`,
    `    ${fix}`,
    border,
  ].join("\n");
}

export function formatActionableErrorReport(findings: Array<Finding | DependencyViolation>): string {
  if (findings.length === 0) return "✓ No violations found.";

  const header = [
    "╔═══════════════════════════════════════════════════════════════════╗",
    "║  Patchrun Dependency & Integrity Review Failed                    ║",
    "╚═══════════════════════════════════════════════════════════════════╝",
    "",
    `Found ${findings.length} issue(s) requiring attention:`,
    ""
  ].join("\n");

  const formattedErrors = findings.map((f, i) => `[Issue ${i + 1}]\n${formatActionableError(f)}`).join("\n\n");

  return `${header}\n${formattedErrors}`;
}
