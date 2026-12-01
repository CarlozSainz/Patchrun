/**
 * Patchrun C++ AST Type Definitions for @typescript-eslint/typescript-estree Integration
 * Defines type-safe interfaces for C++ code analysis with TypeScript ESTree
 */

import { parse } from "@typescript-eslint/typescript-estree";
import type { 
  Identifier, 
  ImportDeclaration, 
  ImportSpecifier,
  Program as ESTreeProgram
} from "@typescript-eslint/typescript-estree";

/**
 * AST node type identifiers for C++ preprocessing constructs mapped to ESTree types
 */
export enum CPPASTNodeTypes {
  // Preprocessor directives mapped to ESTree equivalents
  INCLUDE_DIRECTIVE = "CppIncludeDirective",
  INCLUDE_STRING = "CppIncludeString",
  MACRO_DEFINE = "CppMacroDefine",
  TYPEDEF_MACRO = "CppTypedefMacro",
  
  // C++ specific constructs
  CLASS_DEFINITION = "CppClassDefinition",
  STRUCT_DEFINITION = "CppStructDefinition",
  ENUM_DECLARATION = "CppEnumDeclaration",
  FUNCTION_DECLARATION = "CppFunctionDeclaration",
  TEMPLATE_INSTANTIATION = "CppTemplateInstantiation",
  NAME_SPACE_DECL = "CppNameSpaceDecl",
  
  // ESTree equivalent types for mapping
  IMPORT_DECLARATION = "ImportDeclaration",
  IDENTIFIER = "Identifier",
}

/**
 * Full C++ AST node type with position info for dependency analysis
 */
export interface CPPASTNode extends ASTInfo {
  /** AST node type identifier from @typescript-eslint/typescript-estree */
  astType: string;
  
  /** Parent AST node reference (for traversal) */
  parent?: unknown;
  
  /** Children nodes in the tree (if applicable) */
  children?: any[];
  
  /** Original source text representation */
  value?: string;
}

/**
 * Source location info for AST nodes
 */
export interface ASTInfo {
  /** Node type identifier */
  type: string;
  /** Source location in file (line, column) */
  loc?: {
    start: number;
    end: number;
    startLine?: number;
    startColumn?: number;
    endLine?: number;
    endColumn?: number;
  };
  /** Value representation (simplified for non-Code nodes) */
  value?: string;
}

/**
 * Dependency kind types for C++ dependency relationships
 */
export enum DependencyKind {
  HEADER_INCLUDE = "header_include",           // #include <file.hpp>
  MACRO_DEFINED = "macro_defined",             // #define SYMBOL value
  FORWARD_DECLARATION = "forward_declaration",  // class Forward;
  TYPE_REFERENCE = "type_reference",           // std::vector<T>
  TEMPLATE_INSTANTIATION = "template_instantiation",  // template<typename T>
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
  
  /** Whether the dependency was used in the codebase */
  usedInProject: boolean;
}

/**
 * Represents why a dependency was violated during analysis
 */
export enum ViolationReason {
  /** Imported symbol no longer exists at that name */
  EXPORT_CHANGED_NAME = "export_changed_name",
  /** Imported file removed entirely */
  IMPORTED_FILE_REMOVED = "imported_file_removed",
  /** File deleted from version control */
  FILE_DELETED_FROM_VCS = "file_deleted_vcs",
  /** Circular dependency introduced in codebase */
  CIRCULAR_DEPENDENCY_INTRODUCED = "circular_dependency_introduced",
  /** Breaks build system (CMakeLists.txt, etc.) */
  BUILD_SCRIPT_MODIFIED = "build_script_modified",
  /** Unused export removed without updating consumers */
  UNUSED_EXPORT_REMOVED = "unused_export_removed",
}

/**
 * Severity levels for dependency violations
 */
export enum DepViolationSeverity {
  HARD = "hard",   // Hard violation - breaks build or critical functionality
  SOFT = "soft",   // Soft violation - works but may indicate bad practice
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
 * Verdict result from checking dependencies in a codebase change
 */
export interface DependencyVerdict {
  /** Whether any violations were detected */
  hasViolations: boolean;
  
  /** List of all found violations */
  violations: DependencyViolation[];
  
  /** Recommended actions to resolve issues */
  recommendation: string | DepVerdictRecommendation[];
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
export enum DepAnalysisMode {
  STATIC = "static",     // Static: analyze the codebase as-is
  DIFF = "diff",         // Diff-based: compare two versions of a file
}

/**
 * Recommendation types for fixing violations
 */
export type DepVerdictRecommendation =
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
 */
export function extractIncludeDependencies(
  content: string,
  filename: string,
): Dependency[] {
  const deps: Dependency[] = [];

  // Match #include statements (both inline and system)
  const includeRegex = /#\s*include\s*[<]([^>]+)>/gm;
  let match;

  while ((match = includeRegex.exec(content)) !== null) {
    const includePath = match[1];
    
    // Skip system includes (indicated by <> and common system headers)
    if (isSystemHeader(includePath)) continue;

    deps.push({
      from: filename,
      to: includePath.replace(/[^\/]+$/, ""), // Remove last component
      kind: DependencyKind.HEADER_INCLUDE,
      symbol: includePath.replace(/^\./, ""),
      includeLine: match[0],
      usedInProject: checkFileExists(includePath),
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
    "algorithm", "cctype", "cmath", "cstddef", "cstring",
    "cstdio", "cstdlib", "cwchar", "cwctype", "cwinfile",
    "cassert", "ccompare", "cstdint", "ctypeval", "devilink",
    "exception", "fstream", "functional", "iomanip", "iosfwd",
    "iostream", "vector", "map", "string", "sstream", "memory",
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
  
  if (/^\.\d+$/.test(path)) return true;
  if (path.endsWith(".h") || path.endsWith(".hpp")) {
    // Check against known C++ library names
    const libHeaders = new Set([
      "vector", "map", "string", "iostream", "algorithm",
    ]);
    
    for (const lib of libHeaders) {
      if (path.startsWith(lib + ".")) return true;
    }
  }

  return false;
}

/**
 * Check if a file exists in the project
 */
function checkFileExists(path: string): boolean {
  try {
    const fs = await import("fs/promises");
    await fs.access(path);
    return true;
  } catch {
    return false;
  }
}

/**
 * Convert C++ #include to ESTree-style ImportDeclaration
 */
export function cppIncludeToImport(
  includePath: string,
): {
  estreeNode: unknown;
  cppInfo: {
    originalDirective: string;
    isSystemHeader: boolean;
    resolvedPath?: string;
  };
} {
  const originalDirective = `#include <${includePath}>`;

  // Map to TypeScript ESTree ImportDeclaration structure
  const estreeNode: any = {
    type: "ImportDeclaration",
    source: {
      type: "Literal",
      value: includePath,
      raw: `#include <${includePath}>`,
    },
    specifiers: [
      {
        type: "ImportSpecifier",
        imported: {
          type: "Identifier",
          name: includePath.replace(/[^\/]+$/, "").replace(/^\./, ""),
        },
        local: {
          type: "Identifier",
          name: includePath.replace(/[^\/]+$/, "").replace(/^\./, ""),
        },
      },
    ],
  };

  return {
    estreeNode,
    cppInfo: {
      originalDirective,
      isSystemHeader: isSystemHeader(includePath),
      resolvedPath: includePath.includes("/") ? includePath : `src/${includePath}`,
    },
  };
}

/**
 * Get C++ AST node type for dependency tracking
 */
export function getCppASTNodeType(
  cppConstruct: string,
): CPPASTNodeTypes {
  switch (cppConstruct) {
    case "#include":
      return CPPASTNodeTypes.INCLUDE_DIRECTIVE;
    
    case "#define":
      return CPPASTNodeTypes.MACRO_DEFINE;
    
    case "class":
      return CPPASTNodeTypes.CLASS_DEFINITION;
    
    case "struct":
      return CPPASTNodeTypes.STRUCT_DEFINITION;
    
    case "enum":
      return CPPASTNodeTypes.ENUM_DECLARATION;
    
    case "template":
      return CPPASTNodeTypes.TEMPLATE_INSTANTIATION;
    
    default:
      return CPPASTNodeTypes.INCLUDE_DIRECTIVE;
  }
}

/**
 * Export types for external modules
 */
export type { ASTNode };

/**
 * Default export for the C++ AST types module
 */
export default {
  extractIncludeDependencies,
  cppIncludeToImport,
  getCppASTNodeType,
};
