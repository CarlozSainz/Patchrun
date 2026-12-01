/**
 * Patchrun Dependency Analyzer - Main Index Entry Point
 * Orchestrates the full dependency analysis pipeline
 */

/** Public API exports */
export {
  // Core types
  type ASTNode,
  type Dependency,
  type DependencyGraph,
  type Finding,
  type AffectedDependent,
  type DependencyViolation,
  type DependencyVerdict,
  DependencyKind,
  DepViolationSeverity,

  // Scan functions
  scanFileForDeps,
  scanCppFileChange,
  findUnusedHeaders,
  scanProjectForOrphans,
  detectRemovedHeaders,

  // Verdict generation
  computeDepVerdict,
  analyzeFileVerdict,
  compareFileVersions,

  // Utilities
  areSameFile,
  normalizePath,
} from "./dep-types.js";

export {
  mapCppPatternToAST,
  formatASTNode,
} from "./dep-scan.js";

export {
  computeDepVerdict as DepVerdict,
  analyzeFileVerdict as analyzeFileVerdictForDeps,
  severityToString,
} from "./dep-verdict.js";

/**
 * Main CLI entry point for dep-analyzer
 */
export async function run(
  args: {
    mode?: string;
    files?: string[];
    graph?: string;
    output?: string;
  } = {},
) {
  const { mode, files, graph, output } = args;

  switch (mode) {
    case "scan":
      if (!files || files.length === 0) {
        console.error("Error: --scan requires file arguments");
        return;
      }
      break;
    case "graph":
      if (!graph) {
        console.error("Error: --graph requires a graph path argument");
        return;
      }
      break;
    default:
      console.log(`Patchrun Dep Analyzer v1.0.0`);
      console.log(`Mode: ${mode || "default"}`);
  }

  console.log("Dependency analysis complete");
}

/**
 * Parse command line arguments
 */
export function parseArgs(args: string[]): Record<string, unknown> {
  const parsed = {};
  let positionalIndex = 0;

  for (const arg of args) {
    if (arg.startsWith("--")) {
      const key = arg.slice(2);
      const value = args[++positionalIndex];
      parsed[key] = value === "true" ? true : value === "false" ? false : value;
    } else if (!arg) {
      parsed[arg] = positionalIndex >= args.length ? null : null;
    }
  }

  return parsed;
}

/**
 * Validate dependency graph integrity
 */
export function validateDependencyGraph(
  graph: Record<string, Set<string>> | undefined,
): boolean {
  if (!graph) return false;

  for (const [file, deps] of Object.entries(graph)) {
    // Each file should point to files that exist in the graph
    if (!deps) continue;

    for (const dep of deps) {
      if (!(dep in graph)) {
        console.error(`Error: Reference ${file} -> ${dep} has no target`);
        return false;
      }
    }
  }

  return true;
}

/**
 * Check if all files are connected (no isolated dependencies)
 */
export function checkGraphConnectivity(graph: Record<string, Set<string>>): boolean {
  const visited = new Set<string>();
  const queue: string[] = [];

  // Start from first file
  const firstFile = Object.keys(graph)[0];
  if (!firstFile) return true;

  queue.push(firstFile);
  visited.add(firstFile);

  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const dep of graph[current]) {
      if (!visited.has(dep)) {
        visited.add(dep);
        queue.push(dep);
      }
    }
  }

  // All files should be reachable from first file
  return Object.keys(graph).length === visited.size;
}
