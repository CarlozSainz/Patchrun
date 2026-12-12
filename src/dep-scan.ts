/**
 * Patchrun C++ Dependency Analyzer - AST-based scan engine
 * Detects when code changes break existing dependencies
 */

import type { Finding } from "./types.js";
import { extractCppIncludes } from "./cpp-parsers.js";
import type { CPPIncludeDirective } from "./cpp-parsers.js";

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

  const newIncludes = extractNewHeaders(toContent, path);
  const oldIncludes = extractOldHeaders(fromContent, path);

  // Convert to sets of header values for comparison
  const newHeaderValues = new Set(newIncludes.map(inc => inc.value));
  const oldHeaderValues = new Set(oldIncludes.map(inc => inc.value));

  for (const inc of newIncludes) {
    if (!oldHeaderValues.has(inc.value)) {
      // New include - check if it's actually an orphan
      const orphans = findUnusedHeaders(path, toContent);
      const isOrphan = orphans.some(o => o.detail.includes(inc.value));

      if (isOrphan) {
        const scopeInfo = inc.scope && inc.scope.length > 0 ? ` (in ${inc.scope.join(' -> ')})` : '';
        findings.push({
          class: FindingClass.NEW_ORPHAN_HEADER,
          path,
          detail: `New header #include "${inc.value}" is not used in this file${scopeInfo}`,
          severity: "soft",
        });
      }
    }
  }

  // Find unused headers
  const unused = findUnusedHeaders(path, toContent);
  if (unused.length > 0) {
    findings.push(...unused);
  }

  // Python specific checks with usage validation
  if (path.endsWith(".py")) {
    const newImports = extractPythonImports(toContent);
    const oldImports = extractPythonImports(fromContent);

    for (const [module, importInfo] of newImports) {
      if (!oldImports.has(module)) {
        // Check if this new import is actually used
        const isUsed = checkPythonImportUsage(toContent, importInfo);

        if (!isUsed) {
          findings.push({
            class: FindingClass.NEW_ORPHAN_HEADER,
            path,
            detail: `New python import '${module}' (line ${importInfo.line}) is not used. Imported names: ${importInfo.importedNames.join(', ')}`,
            severity: "soft",
          });
        }
      }
    }
  }

  // TypeScript/JavaScript specific checks with usage validation
  if (path.endsWith(".ts") || path.endsWith(".js") || path.endsWith(".tsx") || path.endsWith(".jsx")) {
    const newImports = extractTsImports(toContent);
    const oldImports = extractTsImports(fromContent);

    for (const [module, importInfo] of newImports) {
      if (!oldImports.has(module)) {
        // Check if this new import is actually used
        const isUsed = checkTsImportUsage(toContent, importInfo);

        if (!isUsed) {
          findings.push({
            class: FindingClass.NEW_ORPHAN_HEADER,
            path,
            detail: `New ${path.includes('.ts') ? 'TypeScript' : 'JavaScript'} import '${module}' (line ${importInfo.line}) is not used. Imported names: ${importInfo.importedNames.join(', ')}`,
            severity: "soft",
          });
        }
      }
    }
  }

  return findings;
}

/**
 * Extract Python imports from content with detailed information
 */
export function extractPythonImports(content: string | null): Map<string, PythonImportInfo> {
  const imports = new Map<string, PythonImportInfo>();
  if (!content) return imports;

  const lines = content.split('\n');

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();

    // Skip comments
    if (line.startsWith('#')) continue;

    // Pattern: from module import name1, name2, ...
    const fromMatch = line.match(/^from\s+([\w\.]+)\s+import\s+(.+)$/);
    if (fromMatch) {
      const module = fromMatch[1];
      const importedItems = fromMatch[2].split(',').map(item => {
        const cleaned = item.trim();
        // Handle "as" aliases: "name as alias" -> "alias"
        const asMatch = cleaned.match(/(\w+)\s+as\s+(\w+)/);
        return asMatch ? asMatch[2] : cleaned.replace(/\s+as\s+\w+/, '');
      });

      imports.set(module, {
        module,
        importedNames: importedItems,
        line: i + 1,
        type: 'from-import',
      });
    }

    // Pattern: import module1, module2, ...
    const importMatch = line.match(/^import\s+(.+)$/);
    if (importMatch) {
      const modules = importMatch[1].split(',').map(m => m.trim());
      for (const mod of modules) {
        const asMatch = mod.match(/(\S+)\s+as\s+(\w+)/);
        const moduleName = asMatch ? asMatch[1] : mod;
        const alias = asMatch ? asMatch[2] : moduleName.split('.')[0];

        imports.set(moduleName, {
          module: moduleName,
          importedNames: [alias],
          line: i + 1,
          type: 'import',
        });
      }
    }
  }

  return imports;
}

/**
 * Check if a Python import is actually used in the code
 */
export function checkPythonImportUsage(
  content: string,
  importInfo: PythonImportInfo
): boolean {
  const lines = content.split('\n');

  // Skip the import line itself and check the rest
  for (let i = 0; i < lines.length; i++) {
    if (i === importInfo.line - 1) continue;

    const line = lines[i].trim();

    // Skip comments and empty lines
    if (line.startsWith('#') || line.length === 0) continue;

    // Check if any imported name is used
    for (const name of importInfo.importedNames) {
      // Check for usage as: name., name(, name[, name =, etc.
      const usagePattern = new RegExp(`\\b${name}[.\\(\\[\\s=:]`);
      if (usagePattern.test(line)) {
        return true;
      }

      // Check for standalone usage (e.g., as a parameter or return value)
      const standalonePattern = new RegExp(`\\b${name}\\b`);
      if (standalonePattern.test(line)) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Extract TypeScript/JavaScript imports with detailed information
 */
export function extractTsImports(content: string | null): Map<string, TsImportInfo> {
  const imports = new Map<string, TsImportInfo>();
  if (!content) return imports;

  const lines = content.split('\n');

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();

    // Skip comments
    if (line.startsWith('//') || line.startsWith('/*')) continue;

    // Pattern: import { name1, name2 } from 'module'
    const namedMatch = line.match(/import\s+\{([^}]+)\}\s+from\s+['"]([^'"]+)['"]/);
    if (namedMatch) {
      const module = namedMatch[2];
      const importedItems = namedMatch[1].split(',').map(item => {
        const cleaned = item.trim();
        const asMatch = cleaned.match(/(\w+)\s+as\s+(\w+)/);
        return asMatch ? asMatch[2] : cleaned;
      });

      imports.set(module, {
        module,
        importedNames: importedItems,
        line: i + 1,
        type: 'named',
      });
      continue;
    }

    // Pattern: import defaultName from 'module'
    const defaultMatch = line.match(/import\s+(\w+)\s+from\s+['"]([^'"]+)['"]/);
    if (defaultMatch) {
      const name = defaultMatch[1];
      const module = defaultMatch[2];

      imports.set(module, {
        module,
        importedNames: [name],
        line: i + 1,
        type: 'default',
      });
      continue;
    }

    // Pattern: import * as name from 'module'
    const namespaceMatch = line.match(/import\s+\*\s+as\s+(\w+)\s+from\s+['"]([^'"]+)['"]/);
    if (namespaceMatch) {
      const name = namespaceMatch[1];
      const module = namespaceMatch[2];

      imports.set(module, {
        module,
        importedNames: [name],
        line: i + 1,
        type: 'namespace',
      });
    }
  }

  return imports;
}

/**
 * Check if a TypeScript/JavaScript import is actually used
 */
export function checkTsImportUsage(
  content: string,
  importInfo: TsImportInfo
): boolean {
  const lines = content.split('\n');

  // Skip the import line itself
  for (let i = 0; i < lines.length; i++) {
    if (i === importInfo.line - 1) continue;

    const line = lines[i].trim();

    // Skip comments
    if (line.startsWith('//') || line.startsWith('/*')) continue;

    // Check if any imported name is used
    for (const name of importInfo.importedNames) {
      // Check for usage patterns
      const usagePattern = new RegExp(`\\b${name}[.\\(\\[<\\s=:]`);
      if (usagePattern.test(line)) {
        return true;
      }

      // Check standalone usage
      const standalonePattern = new RegExp(`\\b${name}\\b`);
      if (standalonePattern.test(line)) {
        return true;
      }
    }
  }

  return false;
}

interface PythonImportInfo {
  module: string;
  importedNames: string[];
  line: number;
  type: 'import' | 'from-import';
}

interface TsImportInfo {
  module: string;
  importedNames: string[];
  line: number;
  type: 'named' | 'default' | 'namespace';
}

/**
 * Extract #include directives from content using AST-like parsing
 */
export function extractHeaders(content: string | null | undefined, filePath: string): CPPIncludeDirective[] {
  const activeContent = getActiveContent(content);
  if (!activeContent) return [];
  return extractCppIncludes(activeContent, filePath);
}

export function extractNewHeaders(content: string | null | undefined, filePath: string): CPPIncludeDirective[] {
  return extractHeaders(content, filePath);
}

export function extractOldHeaders(content: string | null | undefined, filePath: string): CPPIncludeDirective[] {
  return extractHeaders(content, filePath);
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
    "cassert.h", "ccompare.h", "cstdint.h", "ctypeval.h", "devilink.h",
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
 * Note: Currently not used as it requires building a full dependency graph
 */
// export async function checkImpactedFiles(
//   changedFilePath: string,
//   fromContent: string | null,
//   toContent: string | null,
//   graph: DependencyGraph
// ): Promise<Finding[]> {
//   const findings: Finding[] = [];
//   // Implementation commented out until dependency graph building is added
//   return findings;
// }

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
 * Now scope-aware: checks if header is used within its scope
 */
export function findUnusedHeaders(
  path: string,
  content: string | null,
): Finding[] {
  const findings: Finding[] = [];

  if (!path.endsWith(".cpp") && !path.endsWith(".hpp") && !path.endsWith(".h")) {
    return findings;
  }

  const activeContent = getActiveContent(content);
  if (!activeContent) return findings;

  const includes = extractCppIncludes(activeContent, path);
  const lines = activeContent.split('\n');

  // Check each include directive with scope information
  for (const inc of includes) {
    const baseName = inc.value.split(/[\/\\]/).pop();
    if (!baseName || isSystemHeader(baseName)) {
      continue; // Skip system headers
    }

    // Extract the header name without extension for broader matching
    const headerBase = baseName.replace(/\.(h|hpp|hxx)$/, '');

    // Determine search scope
    let searchLines = lines;
    let scopeContext = "file";

    if (inc.scope && inc.scope.length > 0) {
      // This include is inside a namespace/class - only check that scope
      scopeContext = inc.scope.join(' -> ');

      // Find the scope boundaries (simplified heuristic)
      const scopePattern = inc.scope[inc.scope.length - 1]; // e.g., "class MyClass"
      const scopeStartIdx = lines.findIndex(line => line.includes(scopePattern));

      if (scopeStartIdx !== -1) {
        // Find matching closing brace
        let braceCount = 0;
        let scopeEndIdx = scopeStartIdx;

        for (let i = scopeStartIdx; i < lines.length; i++) {
          const line = lines[i];
          braceCount += (line.match(/\{/g) || []).length;
          braceCount -= (line.match(/\}/g) || []).length;

          if (braceCount === 0 && i > scopeStartIdx) {
            scopeEndIdx = i;
            break;
          }
        }

        searchLines = lines.slice(scopeStartIdx, scopeEndIdx + 1);
      }
    }

    // Check if the header is actually used in the scope
    const isUsed = searchLines.some(line => {
      const trimmed = line.trim();

      // Skip comments and the include directive itself
      if (trimmed.startsWith('//') ||
          trimmed.startsWith('/*') ||
          trimmed.startsWith('*') ||
          trimmed.startsWith('#include')) {
        return false;
      }

      // Check for usage of the header name or base name
      return trimmed.includes(baseName) ||
             trimmed.includes(headerBase) ||
             // Check for typical C++ usage patterns
             new RegExp(`\\b${headerBase}\\b`, 'i').test(trimmed);
    });

    if (!isUsed) {
      const scopeDetail = inc.scope && inc.scope.length > 0
        ? ` (in scope: ${scopeContext})`
        : '';

      findings.push({
        class: FindingClass.UNUSED_HEADER,
        path,
        detail: `Include #include <${inc.value}> appears unused${scopeDetail}`,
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
 * Filters out content that is disabled by preprocessor directives.
 * Enhanced to handle #if 0, #if false, #ifdef, #ifndef with better macro support.
 */
export function getActiveContent(content: string | null | undefined): string | null {
  if (!content) return null;
  const lines = content.split('\n');
  const result: string[] = [];
  const macros = new Map<string, boolean>(); // Track defined macros

  interface PreprocessorState {
    active: boolean;
    hasSeenElse: boolean;
  }
  const stateStack: PreprocessorState[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    // Track #define directives
    const defineMatch = trimmed.match(/^#\s*define\s+(\w+)/);
    if (defineMatch) {
      macros.set(defineMatch[1], true);
      result.push(line); // Keep the define in output
      continue;
    }

    // Track #undef directives
    const undefMatch = trimmed.match(/^#\s*undef\s+(\w+)/);
    if (undefMatch) {
      macros.delete(undefMatch[1]);
      result.push(line);
      continue;
    }

    // Handle #if 0 or #if false (always false)
    if (trimmed.startsWith('#if 0') || trimmed.startsWith('#if false')) {
      stateStack.push({ active: false, hasSeenElse: false });
      continue;
    }

    // Handle #ifdef MACRO (true if defined)
    const ifdefMatch = trimmed.match(/^#\s*ifdef\s+(\w+)/);
    if (ifdefMatch) {
      const isDefined = macros.has(ifdefMatch[1]);
      stateStack.push({ active: isDefined, hasSeenElse: false });
      continue;
    }

    // Handle #ifndef MACRO (true if not defined)
    const ifndefMatch = trimmed.match(/^#\s*ifndef\s+(\w+)/);
    if (ifndefMatch) {
      const isNotDefined = !macros.has(ifndefMatch[1]);
      stateStack.push({ active: isNotDefined, hasSeenElse: false });
      continue;
    }

    // Handle #if defined(MACRO) or #if !defined(MACRO)
    const ifDefinedMatch = trimmed.match(/^#\s*if\s+(!)?defined\s*\(\s*(\w+)\s*\)/);
    if (ifDefinedMatch) {
      const isNegated = ifDefinedMatch[1] === '!';
      const isDefined = macros.has(ifDefinedMatch[2]);
      const active = isNegated ? !isDefined : isDefined;
      stateStack.push({ active, hasSeenElse: false });
      continue;
    }

    // Handle #else
    if (trimmed.startsWith('#else')) {
      if (stateStack.length > 0) {
        const current = stateStack[stateStack.length - 1];
        if (!current.hasSeenElse) {
          current.active = !current.active;
          current.hasSeenElse = true;
        }
      }
      continue;
    }

    // Handle #elif (simplified - treat as else + if)
    const elifMatch = trimmed.match(/^#\s*elif\s+(.+)/);
    if (elifMatch) {
      if (stateStack.length > 0) {
        stateStack.pop();
        // For simplicity, treat elif as starting a new false block
        // A full implementation would evaluate the condition
        stateStack.push({ active: false, hasSeenElse: false });
      }
      continue;
    }

    // Handle #endif
    if (trimmed.startsWith('#endif')) {
      if (stateStack.length > 0) {
        stateStack.pop();
      }
      continue;
    }

    // Only include line if all conditions on the stack are active
    const isActive = stateStack.every(state => state.active);
    if (isActive) {
      result.push(line);
    }
  }

  return result.join('\n');
}

/**
 * Alias for scanFileForDeps
 */
export const scanCppFileChange = scanFileForDeps;
