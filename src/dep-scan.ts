/**
 * Patchrun C++ Dependency Analyzer - AST-based scan engine
 * Detects when code changes break existing dependencies
 */

import type { Finding } from "./types.js";
import {
  DependencyKind,
  ViolationReason,
  DepViolationSeverity,
  type DependencyViolation,
  type DependencyGraph,
} from "./dep-types.js";

/**
 * C++ specific findings for dependency violations
 */
export const enum FindingClass {
  /** Header removed but still imported */
  HEADER_REMOVED_IMPORT = "header_removed_import",
  /** File deleted in VCS but imported */
  FILE_DELETED_VCS = "file_deleted_vcs",
  /** Included file is no longer needed (dead code) */
  UNUSED_HEADER = "unused_header",
  /** Header added without being used by anyone */
  NEW_ORPHAN_HEADER = "new_orphan_header",
  /** Python dependency regression (e.g., type mismatch) */
  PYTHON_DEPENDENCY_REGRESSION = "python_dependency_regression",
}

/**
 * Scans a single file for dependency-related issues
 */
export function scanFileForDeps(
  path: string,
  fromContent: string | null,
  toContent: string | null,
  graph?: DependencyGraph
): Finding[] {
  const findings: Finding[] = [];

  // Only analyze C++, Python, and TS files
  if (!path.endsWith(".cpp") && !path.endsWith(".hpp") && !path.endsWith(".h") &&
      !path.endsWith(".py") && !path.endsWith(".ts") && !path.endsWith(".js")) {
    return findings;
  }

  if (toContent == null) {
    return findings;
  }

  const newIncludes = extractNewHeaders(toContent);
  const oldIncludes = extractOldHeaders(fromContent);

  for (const header of newIncludes) {
    if (!oldIncludes.has(header)) {
      // New include - check if it's actually an orphan
      const orphans = findUnusedHeaders(path, toContent);
      const isOrphan = orphans.some(o => o.detail.includes(header));

      if (isOrphan) {
        findings.push({
          class: FindingClass.NEW_ORPHAN_HEADER,
          path,
          detail: `New header #include "${header}" is not used in this file`,
          severity: "soft",
        });
      }
    }
  }

\n  // Find unused headers
  const unused = findUnusedHeaders(path, toContent);
  if (unused.length > 0) {
    findings.push(...unused);
  }

  // Python specific checks
  if (path.endsWith(".py")) {
    const newImports = extractPythonImports(toContent);
    const oldImports = extractPythonImports(fromContent);

    for (const imp of newImports) {
      if (!oldImports.has(imp)) {
        findings.push({
          class: FindingClass.NEW_ORPHAN_HEADER,
          path,
          detail: `New python import: ${imp}`,
          severity: "soft",
        });
      }
    }
  }

  return findings;
}

/**
 * Extract Python imports from content
 */
export function extractPythonImports(content: string): Set<string> {
  const imports = new Set<string>();
  const importRegex = /^import\s+.*\s+from\s+([\w\.]+)/gm;
  const fromRegex = /^from\s+([\w\.]+)\s+import\s+.*$/gm;
  let match;

  while ((match = importRegex.exec(content)) !== null) {
    imports.add(match[1]);
  }

  while ((match = fromRegex.exec(content)) !== null) {
    imports.add(match[1]);
  }

  return imports;
}

/**
 * Extract #include directives from content using AST-like parsing
 */
export function extractHeaders(content: string | null | undefined): Set<string> {
  if (!content) return new Set();
  const headers = new Set<string>();
  const includeRegex = /#\s*include\s*[<]([^>]+)>/gm;
  let match;

  while ((match = includeRegex.exec(content)) !== null) {
    const headerPath = match[1];
    const baseName = headerPath.split(/[\/\\]/).pop();
    if (baseName && !isSystemHeader(baseName)) {
      headers.add(baseName);
    }
  }

  return headers;
}

export function extractNewHeaders(content: string | null | undefined): Set<string> {
  return extractHeaders(content);
}

export function extractOldHeaders(content: string | null | undefined): Set<string> {
  return extractHeaders(content);
}

/**
 * Get base filename from include path
 */
export function getBaseName(path: string): string | null {
  const parts = path.split(/[\/*\\]/);
  return parts.at(-1) || null;
}

/**
 * Check if a header is a system header
 */
export function isSystemHeader(name: string): boolean {
  const systemHeaders = new Set([
    "algorithm.h", "cctype.h", "cmath.h", "cstddef.h", "cstring.h",
    "cstdio.h", "cstdlib.h", "cwchar.h", "cwctype.h", "cwinfile.h",
    "cassert.h", "ccompare.h",, "cstdint.h", "ctypeval.h", "devilink.h",
    "exception.h", "fstream.h", "functional.h", "iomanip.h", "iosfwd.h",
    "iostream.h", "vector.h", "map.h", "string.h", "sstream.h", "memory.h",
  ]);

  if (systemHeaders.has(name)) return true;

  const winHeaders = new Set([
    "windows.h", "windef.h", "wincon.h", "winnetwork.h",
    "directx.h", "d3d.h", "dxgi.h", "dxwapix.h",
  ]);

  if (winHeaders.has(name)) return true;

  return false;
}

/**
 * Check if changes to a file break any of its dependents
 * (Phase 2: Impact Regression)
 */
export function checkImpactedFiles(
  changedFilePath: string,
  fromContent: string | null,
  toContent: string | null,
  graph: DependencyGraph
): Finding[] {
  const findings: Finding[] = [];

  // 1. Identify which files depend on the changed file
  // We'll use the base name to find dependencies
  const fileName = changedFilePath.split('/').pop();
  if (!fileName) return findings;

  const dependents = graph.nodes.entries()
    .filter(([_, deps]) => Array.from(deps).some(dep => dep.includes(fileName)))
    .map(([path]) => path);

  if (dependents.length === 0) {
    return findings;
  }

  console.log(`Checking ${dependents.length} dependents for impact...`);

  // 2. Check each dependent file
  for (const depPath of dependents) {
    if (depPath === changedFilePath) continue;

    try {
      const depContent = await readFile(depPath);
      const oldHeaders = extractOldHeaders(fromContent);
      const newHeaders = extractNewHeaders(toContent);

      // If a header was removed from the source file that the dependent still has,
      // it might be a broken dependency.
      for (const header of oldHeaders) {
        if (!newHeaders.has(header)) {
          // Check if the dependent still includes this header
          if (depContent.includes(header)) {
            findings.push({
              class: FindingClass.HEADER_REMOVED_IMPORT,
              path: depPath,
              detail: `Dependency Broken: Header <${header}> was removed from ${changedFilePath} but is still used in ${depPath}`,
              severity: "hard",
            });
          }
        }
      }
    } catch (e) {
      // Skip files we can't read
    }
  }

  return findings;
}

/**
 * Extract old includes
 */
export function extractOldIncludes(content: string): Set<string> {
  const headers = new Set<string>();
  const regex = /#\s*include\s*[<]([^>]+)>/g;
  let match;

  while ((match = regex.exec(content)) !== null) {
    const headerPath = match[1];
    const baseName = headerPath.split(/[\/\\]/).pop();
    if (baseName && !isSystemHeader(baseName)) {
      headers.add(baseName);
    }
  }

  return headers;
}

/**
 * Find unused headers - headers included but not used in body
 */
export function findUnusedHeaders(
  path: string,
  content: string,
): Finding[] {
  const findings: Finding[] = [];

  if (!path.endsWith(".cpp") && !path.endsWith(".hpp") && !path.endsWith(".h")) {
    return findings;
  }

  const included = new Set<string>();
  const regex = /#\s*include\s*[<]([^>]+)>/g;
  let match;

  while ((match = regex.exec(content)) !== null) {
    const headerPath = match[1];
    const baseName = headerPath.split(/[\/\\]/).pop();
    if (baseName && !isSystemHeader(baseName)) {
      included.add(baseName);
    }
  }

  for (const header of included) {
    const lines = content.split('\n');
    const isUsed = lines.some(line => line.includes(header) && !line.trim().startsWith('#include'));
    if (!isUsed) {
      findings.push({
        class: FindingClass.UNUSED_HEADER,
        path,
        detail: `Include #include <${header}> appears unused`,
        severity: "soft",
      });
    }
  }

  return findings;
}

/**
 * Scan entire project for orphans
 */
export async function scanProjectForOrphans(
  files: string[],
): Promise<Finding[]> {
  const findings: Finding[] = [];
  const cppExtensions = new Set([".cpp", ".hpp", ".h"]);

  for (const file of files) {
    if (!cppExtensions.has(file.split(".").pop())) continue;
    try {
      const content = await readFile(file);
      const orphans = findUnusedHeaders(file, content);
      findings.push(...orphans);
    } catch (e) {
      // Skip
    }
  }

  return findings;
}

/**
 * Simple file read utility
 */
async function readFile(path: string): Promise<string> {
  try {
    const fs = await import("fs/promises");
    return await fs.readFile(path, "utf-8");
  } catch (e) {
    throw new Error(`Failed to read ${path}: ${e}`);
  }
}

/**
 * Convert C++ Pattern to AST
 */
export function mapCppPatternToAST(
  cppPattern: string,
): { astNodeType: string; explanation: string } {
  if (cppPattern.includes("typedef")) {
    return {
      astNodeType: "Identifier",
      explanation: "C++ typedef maps to AST Identifier node representing a named type",
    };
  }

  if (cppPattern.includes("struct") || cppPattern.includes("class")) {
    return {
      astNodeType: "ObjectExpression",
      explanation: "C++ struct/class becomes ObjectExpression in TypeScript ESTree",
    };
  }

  if (cppPattern.includes("#include")) {
    return {
      astNodeType: "ImportDeclaration",
      explanation: "#include maps to ImportDeclaration in ES6 syntax, but C++ uses string matching instead",
    };
  }

  return {
    astNodeType: "Unknown",
    explanation: "No direct mapping - requires custom AST-like parsing for pure C++",
  };
}

/**
 * Convert AST node to human-readable report
 */
export function formatASTNode(node: any): string {
  if (!node) return "null";

  return [
    `Type: ${node.type}`,
    `Name: ${node.name || "N/A"}`,
    `Start: ${node.loc?.start?.line}`,
    `End: ${node.loc?.end?.line}`,
  ].join(", ");
}

/**
 * Full dependency analysis workflow for a file change
 */
\n\n
/**
 * Detect if a header was removed from VCS
 */
\n\n
/**
 * Alias for scanFileForDeps
 */
export const scanCppFileChange = scanFileForDeps;
