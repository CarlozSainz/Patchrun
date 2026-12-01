/**
 * Patchrun Dependency Verdict - Core grading logic
 */

import type { ASTNode } from "@typescript-eslint/typescript-estree";
import {
  FindingClass,
  ViolationReason,
  FindingSeverity,
  type DependencyViolation,
} from "./dep-types.js";
import { scanFileForDeps, checkImpactedFiles } from "./dep-scan.js";

/**
 * Complete dependency analysis verdict result
 */
export interface DepVerdict {
  /** Has any violations been found? */
  hasViolations: boolean;
  /** List of all findings with severity and details */
  findings: Finding[];
  /** Summary description for CI output */
  summary: string;
  /** Severity level of findings overall */
  severityLevel?: "hard" | "soft";
  /** Recommendations for fixing issues */
  recommendations: string[];
}

/**
 * Overall finding severity classification
 */
export const enum DepFindingSeverity {
  CRITICAL = "critical",
  HIGH = "high",
  MEDIUM = "medium",
  LOW = "low",
}

/**
 * Compute overall severity from findings
 */
function computeOverallSeverity(findings: Finding[]): DepFindingSeverity | null {
  const hardFindings = findings.filter((f) => f.severity === "hard");
  const softFindings = findings.filter((f) => f.severity === "soft");

  if (hardFindings.length > 0) {
    return DepFindingSeverity.CRITICAL;
  }
  if (softFindings.length > 2) {
    return DepFindingSeverity.HIGH;
  }
  if (softFindings.length > 0) {
    return DepFindingSeverity.MEDIUM;
  }

  return null;
}

/**
 * Generate human-readable summary from findings
 */
function generateSummary(findings: Finding[]): string {
  const hardCount = findings.filter((f) => f.severity === "hard").length;
  const softCount = findings.filter((f) => f.severity === "soft").length;

  if (findings.length === 0) {
    return "No dependency issues detected";
  }

  return `Found ${findings.length} potential dependency concerns (${hardCount} critical, ${softCount} soft)`;
}

/**
 * Generate actionable recommendations based on findings
 */
function generateRecommendations(findings: Finding[]): string[] {
  const recommendations: string[] = [];

  // Group by file for actionable output
  const byFile: Map<string, Finding[]> = new Map();

  for (const finding of findings) {
    if (!byFile.has(finding.path)) {
      byFile.set(finding.path, []);
    }
    byFile.get(finding.path)?.push(finding);
  }

  for (const [file, fileFindings] of byFile.entries()) {
    recommendations.push(`Review ${file}`);
    const hardIssues = fileFindings.filter((f) => f.severity === "hard").length;
    if (hardIssues > 0) {
      recommendations.push(`  - ${hardIssues} issue(s) require immediate attention`);
    } else {
      recommendations.push(`  - Consider removing unused code or updating as needed`);
    }
  }

  if (recommendations.length === 1) {
    recommendations[0] += ". See details below.";
  }

  return recommendations;
}

/**
 * Main verdict generator for dependency analysis
 */
export function computeDepVerdict(
  file: string,
  fromContent: string | null,
  toContent: string | null,
  findings: Finding[],
): DepVerdict {
  const overallSeverity = computeOverallSeverity(findings);
  const summary = generateSummary(findings);
  const recommendations = generateRecommendations(findings);

  return {
    hasViolations: findings.length > 0,
    findings,
    summary,
    severityLevel: overallSeverity,
    recommendations,
  };
}

/**
 * Generate verdict for a single file change
 */
export function analyzeFileVerdict(
  file: string,
  before: string | null,
  after: string | null,
  graph?: DependencyGraph
): DepVerdict {
  const findings = scanFileForDeps(file, before, after, graph);
  const impactFindings = checkImpactedFiles(file, before, after, graph);
  const allFindings = [...findings, ...impactFindings];
  return computeDepVerdict(file, before, after, allFindings);
}

/**
 * Check if file has changed (basic check)
 */
export function fileHasChanged(from: string | null, to: string | null): boolean {
  if (from === null || to === null) return false;

  return from !== to;
}

/**
 * Get severity label for output
 */
export function severityToString(
  severity: DepViolationSeverity,
): "hard" | "soft" | "unknown" {
  return severity === DepViolationSeverity.HARD ? "hard" : "soft";
}

/**
 * Create verdict for a dependency violation
 */
export function createDepVerdict(
  violation: DependencyViolation,
): DepVerdict {
  const findings: Finding[] = [
    {
      class: "affected-dependent",
      path: violation.affectedFile,
      detail: `${violation.dependencyKind} violated`,
      severity: violation.severity === DepViolationSeverity.HARD
        ? "hard"
        : "soft",
    },
  ];

  return computeDepVerdict(violation.affectedFile, null, null, findings);
}

/**
 * Format verdict for CI display
 */
export function formatCiDisplay(verdict: DepVerdict): string {
  const lines = [];

  lines.push(`Status: ${verdict.summary}`);

  if (verdict.hasViolations) {
    lines.push(`Severity: ${verdict.severityLevel || "unknown"}`);

    for (const rec of verdict.recommendations) {
      lines.push(rec);
    }
  } else {
    lines.push("No issues found");
  }

  return lines.join("\n");
}

/**
 * Compare two file versions for dependency changes
 */
export function compareFileVersions(
  path: string,
  before: string,
  after: string,
): Finding[] {
  const findings = [];

  if (before === after) return findings;

  // Extract and compare includes
  const beforeIncludes = extractHeaders(before);
  const afterIncludes = extractHeaders(after);

  // Find removed includes
  for (const header of beforeIncludes) {
    if (!afterIncludes.has(header)) {
      findings.push({
        class: FindingClass.HEADER_REMOVED_IMPORT,
        path,
        detail: `Removed include: ${header}`,
        severity: "hard",
      });
    }
  }

  // Find new includes
  for (const header of afterIncludes) {
    if (!beforeIncludes.has(header)) {
      findings.push({
        class: FindingClass.NEW_ORPHAN_HEADER,
        path,
        detail: `New include added: ${header}`,
        severity: "soft",
      });
    }
  }

  return findings;
}

/**
 * Simple system header check
 */
function isSystemHeader(name: string): boolean {
  const systemHeaders = new Set([
    "algorithm.h", "cctype.h", "cmath.h", "cstddef.h", "cstring.h",
    "cstdio.h", "cstdlib.h", "cwchar.h", "cwctype.h", "windows.h",
  ]);

  return systemHeaders.has(name);
}
