/**
 * Patchrun Dependency Analyzer Core Types
 * AST-based dependency graph tracking for C++ codebases
 */

import type { ASTNode, ImportNode } from "@typescript-eslint/typescript-estree";

/**
 * Represents an AST node with position and structure info
 */
export interface ASTInfo {
  /** Node type identifier */
  type: string;
  /** Source location in file */
  loc?: {
    start: number;
    end: number;
  };
  /** Parent node reference */
  parent?: ASTNode;
  /** Value representation (simplified for non-Code nodes) */
  value?: string;
}

/**
 * Dependency kind types for categorizing relationships
 */
export const enum DependencyKind {
  /** Header include relationship (#include "file.hpp") */
  HEADER_INCLUDE = "header_include",
  /** TypeScript import statement (import X from ...) */
  TYPEScript_IMPORT = "typescript_import",
  /** Function call dependency */
  FUNCTION_CALL = "function_call",
  /** Type reference/usage */
  TYPE_REFERENCE = "type_reference",
  /** Variable usage */
  VARIABLE_USAGE = "variable_usage",
}

/**
 * Represents a single dependency relationship between files
 */
export interface Dependency {
  /** Source file path (the one being analyzed) */
  from: string;
  /** Target file path (what depends on the source) */
  to: string;
  /** Type of dependency relationship */
  kind: DependencyKind;
  /** Specific identifier or symbol involved */
  symbol?: string;
  /** The #include line text for header dependencies */
  includeLine?: string;
}

/**
 * Finding class for AST-based findings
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
}

/**
 * Severity levels for dependency violations
 */
export const enum FindingSeverity {
  /** Hard violation - breaks build or critical functionality */
  HARD = "hard",
  /** Soft violation - works but may indicate bad practice */
  SOFT = "soft",
}

/**
 * Represents a complete dependency graph structure
 */
export interface DependencyGraph {
  /** Map of file paths to their direct dependencies */
  nodes: Map<string, Set<string>>;
  /** All dependency edges as arrays */
  edges: Dependency[];
  /** Version identifier for the graph */
  version: string;
  /** Metadata about the analysis */
  metadata?: {
    analyzeDate: Date;
    toolVersion: string;
    nodeVersion?: string;
    filesProcessed: number;
  };
}

/**
 * Represents why a dependency was violated
 */
export const enum ViolationReason {
  /** Imported symbol no longer exists at that name */
  EXPORT_CHANGED_NAME = "export_changed_name",
  /** Imported file removed entirely */
  IMPORTED_FILE_REMOVED = "imported_file_removed",
  /** File deleted from version control */
  FILE_DELETED_FROM_VCS = "file_deleted_vcs",
  /** Circular dependency introduced */
  CIRCULAR_DEPENDENCY_INTRODUCED = "circular_dependency_introduced",
  /** Breaks build system (CMakeLists.txt, etc.) */
  BUILD_SCRIPT_MODIFIED = "build_script_modified",
  /** Unused export removed without updating consumers */
  UNUSED_EXPORT_REMOVED = "unused_export_removed",
}

/**
 * A single file affected by changes to another file
 */
export interface AffectedDependent {
  /** Full path to the dependent file */
  path: string;
  /** What changed (the changedFrom field) */
  changedFile: string;
  /** Which dependency was violated */
  violatedDependency: Dependency;
  /** Why this dependency matters */
  reason: ViolationReason;
  /** Count of affected usage points in the dependent file */
  usageCount?: number;
  /** Whether the violation is fatal to compilation/behavior */
  isFatal: boolean;
}

/**
 * Severity levels for dependency violations
 */
export const enum DepViolationSeverity {
  /** Hard violation - breaks build or critical functionality */
  HARD = "hard",
  /** Soft violation - works but may indicate bad practice */
  SOFT = "soft",
}

/**
 * A detected dependency violation in a codebase change
 */
export interface DependencyViolation {
  /** The type of finding */
  finding: "affected-dependent" | "missing-changeset";
  /** The file that should have been updated */
  affectedFile: string;
  /** The file that was changed */
  changedFile: string;
  /** What kind of dependency was violated */
  dependencyKind: DependencyKind;
  /** Why this matters */
  reason: ViolationReason;
  /** Severity level */
  severity: DepViolationSeverity;
  /** Description of the violation */
  detail: string;
  /** Optional: the specific symbol or function involved */
  symbol?: string;
  /** Optional: how many places this needs updating */
  impactCount?: number;
}

/**
 * Verdict result from checking dependencies in a change
 */
export interface DependencyVerdict {
  /** Whether any violations were detected */
  hasViolations: boolean;
  /** List of all found violations */
  violations: DependencyViolation[];
  /** Recommended actions to resolve issues */
  recommendation: string | DependencyVerdictRecommendation[];
}

/**
 * Options for dependency graph analysis
 */
export interface DepGraphOptions {
  /** File extensions to analyze */
  includeExtensions?: Set<string>;
  /** Minimum files to build a dependency graph from */
  minNodes?: number;
  /** Whether to resolve relative imports to absolute paths */
  resolvePaths?: boolean;
}

/**
 * Options for detecting violations between two versions
 */
export interface DepScanOptions {
  /** Include header files only */
  includeHeaders?: boolean;
  /** Track circular dependencies separately */
  trackCircular?: boolean;
}

/**
 * Types of dependency analysis mode
 */
export const enum DepAnalysisMode {
  /** Static: analyze the codebase as-is */
  STATIC = "static",
  /** Diff-based: compare two versions of a file */
  DIFF = "diff",
}

/**
 * Recommendation types for fixing violations
 */
export type DependencyVerdictRecommendation =
  | { type: "update-file"; path: string; action: string }
  | { type: "add-dependency"; from: string; to: string }
  | { type: "resolve-circular"; files: string[] }
  | { type: "review-necessary"; path: string; reason: string };

/**
 * Complete dependency analysis report
 */
export interface DepAnalysisReport {
  /** The analyzed file path */
  file: string;
  /** The version being compared (from) */
  fromVersion: string;
  /** The version being compared against (to) */
  toVersion: string;
  /** Changes found in this file */
  changes: DependencyViolation[];
  /** Summary of total new and removed dependencies */
  summary?: {
    newDependencies: number;
    removedDependencies: number;
  };
}

/**
 * Parse C++ header includes from source code using AST-like methods
 * For C++, we track #include as the primary dependency edge
 * This function uses string-based matching but provides AST-level position info
 */
export function extractIncludeDependencies(
  content: string,
  filename: string,
): Dependency[] {
  const deps: Dependency[] = [];

  // Match #include statements (both inline and system)
  const includeRegex = /#\s*include\s*[<]([^>]+)>|[<]([^>]+)>/gm;
  let match;

  while ((match = includeRegex.exec(content)) !== null) {
    const includePath = match[1] || match[2];

    // Skip system includes (indicated by <>) and common system headers
    if (isSystemHeader(includePath)) continue;

    deps.push({
      from: filename,
      to: includePath.replace(/[^\/]+$/, ""), // Remove last component for cleaner reference
      kind: DependencyKind.HEADER_INCLUDE,
      symbol: includePath.replace(/^\./, ""),
      includeLine: match[0],
    });
  }

  return deps;
}
  const deps: Dependency[] = [];

  // Match #include statements (both inline and system)
  const includeRegex = /#\s*include\s*[<]([^>]+)>|[<]([^>]+)>/gm;
  let match;

  while ((match = includeRegex.exec(content)) !== null) {
    const includePath = match[1] || match[2];

    // Skip system includes (indicated by <>) and common system headers
    if (isSystemHeader(includePath)) continue;

    deps.push({
      from: filename,
      to: includePath.replace(/[^\/]+$/, ""), // Remove last component for cleaner reference
      kind: DependencyKind.HEADER_INCLUDE,
      symbol: includePath.replace(/^\./, ""),
      includeLine: match[0],
    });
  }

  return deps;
}

/**
 * Check if a path represents a system header
 */
function isSystemHeader(path: string): boolean {
  // Common C++ system headers
  const systemHeaders = new Set([
    "algorithm.h", "cctype.h", "cmath.h", "cstddef.h", "cstring.h",
    "cstdio.h", "cstdlib.h", "cwchar.h", "cwctype.h", "cwinfile.h",
    "cassert.h", "ccompare.h", "cstdint.h", "ctypeval.h", "devilink.h",
    "exception.h", "fstream.h", "functional.h", "iomanip.h", "iosfwd.h",
    "iostream.h", "vector.h", "map.h", "string.h", "sstream.h", "memory.h",
  ]);

  // Windows system headers
  const winHeaders = new Set([
    "windows.h", "windef.h", "wincon.h", "winnetwork.h",
    "directx.h", "d3d.h", "dxgi.h", "dxwapix.h",
  ]);

  // Check against known system header patterns
  if (systemHeaders.has(path)) return true;
  if (winHeaders.has(path)) return true;

  // Common system extensions on Windows
  const sysExt = new Set([".h", ".hpp"]);
  // If path contains only dots and is short, likely system include
  if (/^\.\d+$/.test(path)) return true;

  return false;
}

/**
 * Extract dependency edges from C++ code
 */
export function extractDependencies(
  content: string,
  filename: string,
  options?: DepScanOptions,
): Dependency[] {
  const deps = [];

  // Add includes (highest priority)
  const includeDeps = extractIncludeDependencies(content, filename);
  deps.push(...includeDeps);

  // If we're tracking headers specifically, return just includes
  if (options?.includeHeaders) return deps;

  // For now, we'll extend this to track function calls and types
  // This can be enhanced with full ESLint parser for TypeScript
  return deps;
}

/**
 * Build a dependency graph from multiple files
 */
export async function buildDependencyGraph(
  files: string[],
  options?: DepGraphOptions,
): Promise<DependencyGraph> {
  const nodes = new Map<string, Set<string>>();
  const edges: Dependency[] = [];

  // Default extensions for analysis
  const includeExtensions = options?.includeExtensions || new Set([
    "ts", "tsx", "js", "jsx", "c", "cpp", "hpp", "h", "m", "mm",
  ]);

  const minNodes = options?.minNodes ?? 5;

  // Index all files first
  for (const file of files) {
    const ext = file.split(".").pop();

    if (!includeExtensions.has(ext)) continue;

    try {
      const content = await readFile(file);
      nodes.set(file, new Set());

      const deps = extractDependencies(content, file);
      edges.push(...deps);

      // Track what this file depends on
      for (const dep of deps) {
        if (!nodes.has(file)) {
          nodes.set(file, new Set());
        }
        nodes.get(file)!.add(dep.to);
      }
    } catch (e) {
      console.error(`Error reading ${file}:`, e);
    }
  }

  // Create graph with edges
  const metadata: DependencyGraph["metadata"] = {
    analyzeDate: new Date(),
    toolVersion: "patchrun-dep-analyzer@1.0.0",
    filesProcessed: nodes.size,
  };

  const graph: Partial<DependencyGraph> = {
    nodes,
    edges,
    version: `v1.0.0-${Date.now().toISOString().split("T")[0]}`,
    metadata,
  };

  return graph as DependencyGraph;
}

/**
 * Read file content safely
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
 * Check if two paths point to the same file
 */
export function areSameFile(path1: string, path2: string): boolean {
  return normalizePath(path1) === normalizePath(path2);
}

/**
 * Normalize a path for comparison
 */
export function normalizePath(path1: string, path2: string): boolean {
  // Remove relative prefix and trailing slashes for comparison
  const normalized1 = path1.replace(/^\.[\/\\]/, "").replace(/\/$/, "");
  const normalized2 = path2.replace(/^\.[\/\\]/, "").replace(/\/$/, "");
  return normalized1 === normalized2;
}