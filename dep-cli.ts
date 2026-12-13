#!/usr/bin/env node
/**
 * Patchrun Dependency Analyzer CLI
 * Command-line interface for detecting and reporting C++ dependency issues
 */

import { parseArgs } from "./dep-index.js";
import { scanFileForDeps } from "./dep-scan.js";
import { DependencyGraph } from "./dep-types.js";
import { extractHeaders } from "./dep-scan.js";

/**
 * Build a dependency graph for a set of files
 */
export async function buildDependencyGraph(files: string[]): Promise<DependencyGraph> {
  const nodes = new Map<string, Set<string>>();

  for (const file of files) {
    try {
      const content = await fs.readFile(file, "utf-8");
      const headers = extractHeaders(content);

      for (const header of headers) {
        const name = header.split('/').pop();
        if (name) {
          if (!nodes.has(file)) {
            nodes.set(file, new Set());
          }
          nodes.get(file)!.add(name);
        }
      }
    } catch (e) {
      // skip
    }
  }

  return { nodes };
}
import * as fs from "fs/promises";
import { execSync } from "child_process";

const VERSION = "1.0.0";

/**
 * Main CLI entry point
 */
export async function main() {
  try {
    const args = process.argv.slice(2);
    const parsed = parseArgs(args);

    console.log(`Patchrun Dep Analyzer v${VERSION}\n`);

    switch (parsed.mode) {
      case "scan":
        await handleScan(parsed);
        break;
      case "graph":
        await handleGraph(parsed);
        break;
      case "diff":
        await handleDiff(parsed);
        break;
      case "check":
        await handleCheck(parsed);
        break;
      default:
        printUsage();
        process.exit(1);
    }
  } catch (e) {
    console.error(`Error: ${e}`);
    process.exit(1);
  }
}

/**
 * Print usage/help message
 */
function printUsage() {
  console.log(`
Patchrun Dep Analyzer v${VERSION}
\n
Usage:
  $ patchrun dep <command> [options]
\n
Commands:
  scan <file>           Scan a file for dependency issues
  graph                 Build and analyze dependency graph
  diff <file1> <file2> Compare two versions of the same file
  check                 Check current project dependencies
\n
Options:
  --mode <mode>         Operation mode (scan, graph, diff, check)
  --files <path>...     Files to analyze (required for scan)
  --graph               Graph file to build (required for graph)
  --output <file>       Output report file (default: stdout)
  --include-extensions   Additional file extensions to scan
\n
Examples:
  $ patchrun dep scan src/main.cpp src/core.hpp
  $ patchrun dep graph deps.json
  $ patchrun dep diff old-version new-changes
  $ patchrun dep check
\n
For more information, see https://github.com/patchrun/deps-analyzer
`);
}

/**
 * Handle scan mode - analyze specific files
 */
async function handleScan(parsed: any) {
  const { mode } = parsed;

  if (mode !== "scan") {
    printUsage();
    return;
  }

  console.log("Running dependency scan...\n");

  // Collect all files to scan
  const filesToScan = [];

  if ("files" in parsed) {
    for (const f of parsed.files) {
      filesToScan.push(f);
    }
  }

  if (filesToScan.length === 0) {
    console.log("No files specified. Use --files to specify files to scan.");
    return;
  }

  for (const file of filesToScan) {
    console.log(`Scanning ${file}...`);
    try {
      const content = await fs.readFile(file, "utf-8");
      const verdict = analyzeFileVerdict(file, null, content);
      console.log(formatCiDisplay(verdict));
    } catch (e) {
      console.error(`Error reading ${file}:`, String(e));
    }
  }
}

/**
 * Handle graph mode - build dependency graph
 */
async function handleGraph(parsed: any) {
  const { mode } = parsed;

  if (mode !== "graph") {
    printUsage();
    return;
  }

  console.log("Building dependency graph...\n");

  const files = await findCppFiles();
  const graph = await buildDependencyGraph(files);

  console.log("=== DEPENDENCY GRAPH ===");

  // Print nodes and their dependencies
  for (const [file, deps] of graph.nodes) {
    const dependents = findDependents(graph, file);
    console.log(`${file} -> ${Array.from(deps).join(', ')}`);
    if (dependents.length > 0) {
      console.log(`  <- depends: ${dependents.join(', ')}`);
    }
  }

  console.log(`\n=== CONNECTIVITY ANALYSIS ===");

  const isConnected = checkGraphConnectivity(graph);
  console.log(`Connectivity Status: ${isConnected ? "CONNECTED" : "DISCONNECTED"}`);

  const islands = findIslandFiles(graph);
  if (islands.length > 0) {
    console.log(`Isolated Files: ${islands.join(', ')}`);
  } else {
    console.log("No isolated files detected.");
  }
}

/**
 * Finds files that depend on the given file
 * @param graph The dependency graph
 * @param fileName The name of the file to check
 * @returns Array of file paths that depend on the given file
 */
function findDependents(graph: DependencyGraph, fileName: string): string[] {
  const dependents: string[] = [];
  for (const [path, deps] of graph.nodes) {
    if (deps.has(fileName)) {
      dependents.push(path);
    }
  }
  return dependents;
}

/**
 * Checks if the dependency graph is fully connected from the main entry point
 * @param graph The dependency graph
 * @param entryPoint The file to start the search from (default: "main.cpp")
 * @returns boolean - true if all nodes are reachable
 */
function checkGraphConnectivity(graph: DependencyGraph, entryPoint: string = "main.cpp"): boolean {
  const reachable = findReachableNodes(graph, entryPoint);
  const allNodes = Array.from(graph.nodes.keys());

  if (!graph.nodes.has(entryPoint)) {
    return false;
  }

  return reachable.size === allNodes.length;
}

/**
 * Finds all reachable files in the graph from a starting point
 */
function findReachableNodes(graph: DependencyGraph, startNode: string): Set<string> {
  const visited = new Set<string>();
  const queue = [startNode];

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (!visited.has(current)) {
      visited.add(current);
      const dependencies = graph.nodes.get(current);
      if (dependencies) {
        for (const dep of dependencies) {
          if (!visited.has(dep)) {
            queue.push(dep);
          }
        }
      }
    }
  }
  return visited;
}

/**
 * Finds files that are not reachable from the main entry point
 */
function findIslandFiles(graph: DependencyGraph, entryPoint: string = "main.cpp"): string[] {
  const reachable = findReachableNodes(graph, entryPoint);
  const allNodes = Array.from(graph.nodes.keys());
  return allNodes.filter(node => !reachable.has(node));
}

/**
 * Handle diff mode - compare two file versions
 */
async function handleDiff(parsed: any) {
  const files = parsed.diff || [];
  \n
  if (files.length < 2) {
    printUsage();
    return;
  }
  \n
  const [file1, file2] = files;
  \n
  console.log(`Comparing ${file1} vs ${file2}...\n`);
  \n
  // Read both files
  let content1, content2;
  \n
  try {
    content1 = await fs.readFile(file1, "utf-8");
    content2 = await fs.readFile(file2, "utf-8");
  } catch (e) {
    console.log(`Error reading ${file2}: ${e}\n`);
    return;
  }
  \n
  const changes = compareFileVersions(file1, content1, content2);
  \n
  if (changes.length === 0) {
    console.log("No dependency-related changes detected");
    return;
  }
  \n
  console.log(`\nFound ${changes.length} change(s):\n`);
  for (const change of changes) {
    console.log(`  [${change.severity}] ${change.path}`);
    console.log(`    Detail: ${change.detail}`);
  }
}

/**
 * Handle check mode - check current project
 */
async function handleCheck(parsed: any) {
  const { mode } = parsed;
  \n
  if (mode !== "check") {
    printUsage();
    return;
  }
  \n
  console.log("Checking current project dependencies...\n");
  \n
  // Find C++ files in project
  const cppFiles = await findCppFiles();
  console.log(`Found ${cppFiles.length} C++ files\n`);
  \n
    // Build dependency graph for the whole project
  const graph = await buildDependencyGraph(cppFiles);
  console.log(`Built dependency graph with ${graph.nodes.size} files`);
  \n
  // Connectivity Analysis
  const isConnected = checkGraphConnectivity(graph);
  console.log(`Connectivity Status: ${isConnected ? "CONNECTED" : "DISCONNECTED"}`);

  const islands = findIslandFiles(graph);
  if (islands.length > 0) {
    console.log(`Isolated Files: ${islands.join(', ')}`);
  } else {
    console.log("No isolated files detected.");
  }
  \n
  // Scan each file for issues
  const allFindings: any[] = [];
  \n
  for (const file of cppFiles) {
    try {
      const contents = await fs.readFile(file, "utf-8");
      const verdict = analyzeFileVerdict(file, null, contents, graph);
      if (verdict.hasViolations) {
        console.log(`\nFile: ${file}`);
        console.log(verdict.summary);
        console.log(`  Recommendations:`);
        if (Array.isArray(verdict.recommendations)) {
          for (const rec of verdict.recommendations) {
            console.log(`  - ${rec}`);
          }
        } else {
          console.log(`  - ${verdict.recommendations}`);
        }
      }
      allFindings.push(...verdict.violations);
    } catch (e) {
      // Skip unread files
    }
  }
  \n
  console.log(`\n=== Project Health Summary ===`);
  console.log(`Total Findings: ${allFindings.length}`);
  if (allFindings.length > 0) {
    const grouped = allFindings.reduce((acc, finding) => {
      const type = finding.class;
      if (!acc[type]) acc[type] = [];
      acc[type].push(finding);
      return acc;
    }, {} as Record<string, any[]>);

    for (const [type, items] of Object.entries(grouped)) {
      console.log(`${type}: ${items.length}`);
      for (const item of items) {
        console.log(`  - ${item.path}: ${item.detail}`);
      }
    }
  } else {
    console.log("No violations found in the project.");
  }
  \n
}

/**
 * Analyze a sample file for demonstration
 */
function analyzeSampleFile() {
  return {
    path: "example.cpp",
    before: null,
    after: `#include <iostream>
#include <vector>
#include <algorithm>
\n
struct Order {
    int id;
    double price;
};
\n
class OrderBook {
public:
    void addOrder(Order order);
private:
    std::vector<Order> orders;
};`,
    };
  }
}

/**
 * Read JSON graph file if exists, otherwise return empty structure
 */
async function readGraphFile() {
  try {
    const jsonPath = "./deps.json";
    return await fs.readFile(jsonPath, "utf-8");
  } catch (e) {
    console.log(`Graph file not found (${jsonPath}), returning default structure`);
    return {};
  }
}

/**
 * Find all C++ files in project
 */
async function findCppFiles() {
  const files = [];
  try {
    const fs = await import("fs/promises");
    const result = await fs.readdir("./src", { recursive: true });
    for (const item of result) {
      if (item.endsWith(".cpp") || item.endsWith(".hpp") || item.endsWith(".h")) {
        if (!item.includes('node_modules') && !item.includes('dist')) {
          files.push(item);
        }
      }
    }
  } catch (e) {
    // Fallback for environments where recursive readdir isn't supported
    const fallbackFiles = ["./src/main.cpp", "./src/server.cpp"];
    for (const file of fallbackFiles) {
      try {
        await fs.access(file);
        files.push(file);
      } catch {}
    }
  }
  return files;
}

/**
 * Handle errors gracefully
 */
function handleErrors(error: any) {
  console.error(`Error: ${error.message}`);
  process.exit(1);
}

// Execute main when run directly
main().catch(handleErrors);
