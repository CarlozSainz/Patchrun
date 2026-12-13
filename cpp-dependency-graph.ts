/**
 * Patchrun C++ Dependency Graph Builder using @typescript-eslint/typescript-estree
 * Implements AST-based dependency graph construction and analysis for C++ codebases
 */

import { parse, ParseResult } from "@typescript-eslint/typescript-estree";
import type { ASTNode } from "./dep-types.js";
import { parseCppFileWithPreprocessor, CPPASTNodeTypes } from "./cpp-parsers.js";

/**
 * Dependency relationship types for C++ dependency graphs
 */
export const enum DepKind {
  /** Header include #include <file.hpp> */
  HEADER_INCLUDE = "header_include",
  /** Macro definition dependency */
  MACRO_DEFINED = "macro_defined",
  /** Forward declaration */
  FORWARD_DECLARATION = "forward_declaration",
  /** Type alias reference */
  TYPE_REFERENCE = "type_reference",
  /** Template instantiation */
  TEMPLATE_INSTANTIATION = "template_instantiation",
}

/**
 * Violation reasons for dependency issues in C++ codebases
 */
export const enum DepViolationReason {
  /** Header was removed but still imported */
  HEADER_REMOVED = "header_removed",
  /** Symbol export name changed */
  EXPORT_CHANGED_NAME = "export_changed_name",
  /** Included file no longer exists */
  FILE_DELETED = "file_deleted",
  /** Dead code - included but unused */
  UNUSED_HEADER = "unused_header",
  /** New header added without usage */
  NEW_ORPHAN_HEADER = "new_orphan_header",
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
 * Find unused C++ headers by checking for symbol references
 */
export async function findUnusedHeaders(
  content: string,
  filePath: string,
): Promise<{
  unused: { path: string; reason: string }[];
}> {
  const unused: any[] = [];

  try {
    // Parse the file to extract includes
    const result = await parse(content, {
      loc: "relative" as const,
      range: true,
      comment: true,
    });

    // Extract #include statements
    const regex = /#\s*include\s*[<]([^>]+)>/g;
    let match;
    
    while ((match = regex.exec(content)) !== null) {
      const includePath = match[1];
      
      // Check if this is a system header
      const isSystemHeader = isSystemCppHeader(includePath);
      if (isSystemHeader) continue;

      // Check if the file exists in project
      const fullPath = filePath.includes("src") ? `src/${includePath}` : includePath;
      const resolvedPath = resolveCppPath(fullPath, filePath);

      if (!resolvedPath || !existsFile(resolvedPath)) {
        unused.push({
          path: match[1],
          reason: DepViolationReason.UNUSED_HEADER,
        });
      }
    }
  } catch (e) {
    console.error(`Error finding unused headers:`, e);
  }

  return { unused };
}

/**
 * Check if a file exists in the project structure
 */
function existsFile(path: string): boolean {
  try {
    const fs = await import("fs/promises");
    return await fs.access(path).then(() => true, () => false);
  } catch {
    return false;
  }
}

/**
 * Resolve C++ path to project root
 */
function resolveCppPath(pathStr: string, basePath: string): string | null {
  // Normalize and check if file exists
  let resolved = pathStr.startsWith("./") || pathStr.startsWith("../");
    ? pathStr
    : `./src/${pathStr}`;

  const parts = resolved.split(/[/\\]/);
  const lastPart = parts.at(-1);

  // If it's a relative path (starts with .), keep as-is for resolution
  if (pathStr.startsWith(".") || pathStr.startsWith("/")) return null;

  return resolvePath(resolved, basePath);
}

/**
 * Resolve relative C++ paths using typescript-estree utilities
 */
function resolvePath(pathStr: string, basePath: string): string | null {
  try {
    const { resolve } = await import("path");
    return resolve(basePath, pathStr);
  } catch {
    return null;
  }
}

/**
 * Check if a header is a C++ system header
 */
function isSystemCppHeader(pathStr: string): boolean {
  const systemHeaders = new Set([
    "algorithm",
    "cctype",
    "cmath",
    "ccompare",
    "cstdio",
    "cstdlib",
    "cwchar",
    "cwctype",
    "cstring",
    "clocale",
    "cstddef",
    "stdexcept",
    "string",
    "vector",
    "map",
    "iostream",
    "ostream",
    "fstream",
  ]);

  const winHeaders = new Set([
    "windows.h",
    "windef.h",
    "winnetwork.h",
    "d3d.h",
    "dxgi.h",
  ]);

  for (const header of systemHeaders) {
    if (pathStr === header || pathStr.startsWith(`${header}.h`)) return true;
  }

  for (const header of winHeaders) {
    if (pathStr.startsWith(header + ".")) return true;
  }

  // Windows headers with specific extensions
  if (/^windows\.h$/i.test(pathStr) || /^win.*.h/i.test(pathStr)) return true;
  if (/^x86intrin\.h/i.test(pathStr)) return true;

  return false;
}

/**
 * Build a C++ dependency graph from source files using AST-based analysis
 */
export async function buildCppDependencyGraph(
  files: string[],
): Promise<{
  nodes: Map<string, Set<string>>;
  edges: DepEdge[];
}> {
  const nodes = new Map<string, Set<string>>();
  const edges: DepEdge[] = [];

  for (const file of files) {
    try {
      const content = await import("fs/promises").then((f) => f.readFile(file, "utf-8"));
      const deps = extractCppDepEdges(content, file);
      
      for (const dep of deps) {
        nodes.get(dep.from)?.add(dep.to);
        if (!nodes.has(dep.to)) {
          nodes.set(dep.to, new Set());
        }
        edges.push(dep);
      }
    } catch (e) {
      console.error(`Failed to parse ${file}:`, e);
    }
  }

  return { nodes, edges };
}

/**
 * Extract dependency edges from C++ file using regex-based parsing
 */
function extractCppDepEdges(content: string, filePath: string): DepEdge[] {
  const edges: DepEdge[] = [];

  // Match angle bracket includes (preferred for path resolution)
  const includeRegex = /#\s*include\s*[<]([^>]+)>/gm;
  let match;

  while ((match = includeRegex.exec(content)) !== null) {
    const includePath = match[1];
    
    // Skip system headers
    if (isSystemCppHeader(includePath)) continue;

    edges.push({
      from: filePath,
      to: normalizeCppPath(includePath),
      kind: DepKind.HEADER_INCLUDE,
      includeLine: `#include <${includePath}>`,
    });
  }

  return edges;
}

/**
 * Normalize C++ header path for consistent graph representation
 */
function normalizeCppPath(pathStr: string): string {
  const normalized = pathStr
    .replace(/^\.\//, "")
    .replace(/\.$/, "")
    .replace(/^\.?\//, "");
  
  // Convert Windows paths to Unix-style
  if (normalized.includes("windows.h")) return "windows.h";
  if (normalized.includes(".h") && normalized.split(/[\\/]/).length <= 2) {
    return normalized;
  }

  return normalized.replace(/\/$/, "");
}

/**
 * Build a dependency graph using @typescript-eslint/typescript-estree AST analysis
 */
export async function buildGraphWithEstree(
  files: string[],
): Promise<{
  graph: unknown;
  metadata: {
    analyzedFiles: number;
    totalDependencies: number;
    systemHeaders: number;
  };
}> {
  const graph: any = {
    type: "Program",
    body: [] as ImportNode[],
  };

  let totalDeps = 0;
  let sysHeaders = 0;

  for (const file of files) {
    try {
      const content = await import("fs/promises").then((f) => f.readFile(file, "utf-8"));
      
      // Parse with AST
      const parsed = await parse(content, {
        loc: "relative" as const,
        range: true,
        comment: true,
      });

      graph.body.push(parsed.ast as ImportNode);
      
      totalDeps++;
    } catch (e) {
      continue;
    }
  }

  return {
    graph,
    metadata: {
      analyzedFiles: files.length,
      totalDependencies: totalDeps,
      systemHeaders: sysHeaders,
    },
  };
}

/**
 * Dependency edge with metadata
 */
interface DepEdge {
  from: string;
  to: string;
  kind: DepKind;
  includeLine?: string;
  symbol?: string;
}

/**
 * Export types for external modules
 */
export type { ASTNode };

export default {
  findUnusedHeaders,
  buildCppDependencyGraph,
  extractCppDepEdges,
};
