/**
 * Patchrun GitHub Action Helper Functions
 * Integration with @typescript-eslint/typescript-estree for C++ codebase analysis in CI
 */

import { parse } from "@typescript-eslint/typescript-estree";
import type { ASTNode } from "./dep-types.js";
import { parseCppFileWithPreprocessor, CPPASTNodeTypes } from "./cpp-parsers.js";

/**
 * GitHub Action context for dependency analysis jobs
 */
export interface ActionContext {
  github: {
    repo: string;
    ref: string;
    event?: any;
  };
  options: {
    mode?: "scan" | "graph" | "diff" | "check";
    files?: string[];
    graphPath?: string;
  };
}

/**
 * Extract included headers from C++ source using typescript-estree parsing
 */
export async function extractIncludesFromAction(
  content: string,
): Promise<{
  includes: Array<{ path: string; type: "system" | "path" }>;
}> {
  const includes: any[] = [];

  // Use regex to find all #include statements
  const regex = /#\s*include\s*[<]([^>]+)>/g;
  let match;

  while ((match = regex.exec(content)) !== null) {
    const includePath = match[1];
    
    includes.push({
      path: includePath,
      type: isSystemCppHeader(includePath) ? "system" : "path",
    });
  }

  return { includes };
}

/**
 * Check if a header path represents a system C++ header
 */
function isSystemCppHeader(pathStr: string): boolean {
  const systemHeaders = new Set([
    // Standard library headers
    "algorithm", "cctype", "cmath", "ccompare", "cstdio", "cstdlib",
    "cwchar", "cwctype", "cstring", "clocale", "cstddef", "stdexcept",
    "string", "vector", "map", "iostream", "ostream", "fstream",
    // Windows headers
    "windows.h", "windef.h", "winnetwork.h",
  ]);

  for (const header of systemHeaders) {
    if (pathStr === header || pathStr.startsWith(`${header}.h`)) return true;
  }

  // Windows specific headers
  if (/^windows\.h$/i.test(pathStr) || /^win.*.h/i.test(pathStr)) return true;

  return false;
}

/**
 * Validate C++ syntax using typescript-estree's AST validation
 */
export async function validateCppSyntax(
  content: string,
  filePath: string = "file.ts": unknown,
): Promise<{
  valid: boolean;
  ast?: unknown;
  errors?: any[];
}> {
  try {
    const parsed = await parse(content, {
      loc: "relative" as const,
      range: true,
    });

    return { valid: true };
  } catch (e) {
    return {
      valid: false,
      errors: [String(e)],
    };
  }
}

/**
 * Process GitHub Action input context for dependency analysis
 */
export async function processActionContext(
  context: any,
): Promise<{
  actionResults: { name: string; success: boolean; output?: unknown }[];
}> {
  const results: any[] = [];

  // Get the files to analyze
  const filesToAnalyze = (context.options?.files || []) as string[];

  if (filesToAnalyze.length === 0) {
    return { actionResults: [{ name: "No files specified", success: false }] };
  }

  const outputResults: any[] = [];

  for (const file of filesToAnalyze) {
    try {
      // Parse the file with AST
      const content = await import("fs/promises").then((f) => f.readFile(file, "utf-8"));
      const result = await parse(content, { loc: "relative" as const });

      outputResults.push({
        name: file,
        success: true,
        parsedFiles: 1,
      });
    } catch (e) {
      outputResults.push({
        name: file,
        success: false,
        error: String(e),
      });
    }
  }

  return { actionResults: outputResults };
}

/**
 * Generate dependency analysis report for GitHub Actions output
 */
export function generateActionOutput(
  analysisResults: any[],
): Record<string, unknown> {
  const output: any = {};

  // Summary
  output.summary = {
    totalFiles: analysisResults.length,
    successful: analysisResults.filter((r) => r.success).length,
    failed: analysisResults.filter((r) => !r.success).length,
  };

  // Details
  if (analysisResults.length > 0) {
    output.results = analysisResults;
  }

  return output;
}

/**
 * Get C++ AST node type for dependency tracking
 */
export function getCppASTNodeType(
  nodeType: string,
  includePath: string,
): unknown {
  // Map C++ #include to ESTree ImportDeclaration
  if (nodeType === "IncludeDirective") {
    return {
      type: CPPASTNodeTypes.INCLUDE_DIRECTIVE,
      value: includePath,
    };
  }

  return null;
}

/**
 * Main export for GitHub Action runners
 */
export default async function main() {
  console.log("GitHub Action Helper loaded");
}
