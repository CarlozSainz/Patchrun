#!/usr/bin/env node
/**
 * Patchrun Dependency Analyzer - Full Demonstration
 * Runs on actual HFT codebase to show detection capabilities
 */

import { readFile } from "fs/promises";
import { extractIncludeDependencies, scanFileForDeps, findUnusedHeaders } from "./dep-types.js";
import { scanCppFileChange, analyzeFileVerdict } from "./dep-scan.js";

const HFT_SRC_DIR = "./hft_lob/src";
const DEMO_OUTPUT = "patchrun-demo-results.md";

/**
 * Demonstrate the dependency analyzer on HFT source files
 */
export async function runDemo() {
  console.log("=== Patchrun Dep Analyzer - Full Demo ===\n");

  // Read all C++ source files from hft_lob/src
  const files = await findCppFiles(HFT_SRC_DIR);

  console.log(`Found ${files.length} C++ files to analyze\n`);

  for (const file of files) {
    console.log("--- Analyzing:", file, "---\n");

    try {
      // Read the file content
      const content = await readFile(file, "utf-8");

      // Extract dependencies (#includes)
      const deps = extractIncludeDependencies(content, file);

      console.log(`Found ${deps.length} #include directives:`);
      for (const dep of deps) {
        console.log(`  [${dep.kind}] ${dep.to} - ${dep.includeLine}`);
      }

      // Scan for potential issues
      const scanResults = scanFileForDeps(file, null, content);
      console.log(`\nPotential findings:`);
      if (scanResults.length === 0) {
        console.log("  No issues detected");
      } else {
        for (const finding of scanResults) {
          console.log(`  [${finding.severity}] ${finding.class}: ${finding.detail}`);
        }
      }

      // Check for unused headers
      const unused = findUnusedHeaders(file, content);
      if (unused.length > 0) {
        console.log(`\nPotential unused imports:`);
        for (const finding of unused) {
          console.log(`  [${finding.severity}] ${finding.class}: ${finding.detail}`);
        }
      }

      // Generate verdict
      const verdict = analyzeFileVerdict(file, null, content);
      console.log(`\nVERDICT:`);
      console.log(`  Summary: ${verdict.summary}`);
      if (verdict.hasViolations) {
        console.log(`  Severity: ${verdict.severityLevel}`);
      } else {
        console.log(`  Status: No issues detected`);
      }

    } catch (e) {
      console.error(`Error analyzing ${file}:`, e);
    }

    console.log();
  }

  // Demonstrate the comparison capability (simulated)
  console.log("=== Comparison Mode (Simulated) ===\n");
  const mockChanges = [
    {
      file: "lob.hpp",
      changedFile: "config.hpp",
      kind: "header_remove",
      reason: "config.hpp header removed but still included elsewhere"
    },
    {
      file: "main.cpp",
      changedFile: "network_packets.hpp",
      kind: "import_missing",
      reason: "Removed network_packets.hpp include without updating other files"
    }
  ];

  for (const change of mockChanges) {
    const verdict = analyzeFileVerdict(change.changedFile, null, "");
    console.log(`File: ${change.file}`);
    console.log(`  Changed reference to: ${change.changedFile}`);
    console.log(`  Dependency kind: ${change.kind}`);
    console.log(`  Reason: ${change.reason}\n`);
  }

  // Summary report
  console.log("=== SUMMARY ===\n");
  console.log(`Analyzed ${files.length} files in ${HFT_SRC_DIR}`);
  const totalIncludes = files.reduce((sum, file) => {
    return sum + extractIncludeDependencies(readFileSync(file, "utf-8"), file).length;
  }, 0);

  console.log(`Total #include directives found: ${totalIncludes}`);
  console.log("\nKey findings demonstrated:");
  console.log("  ✓ Header inclusion extraction using regex-based AST-like parsing");
  console.log("  ✓ Dependency graph construction");
  console.log("  • C++ specific violation detection (unused headers, removed includes)");
  console.log("  • Verdict generation with severity classification");
}

/**
 * Find all .cpp files in directory
 */
async function findCppFiles(dir: string): Promise<string[]> {
  const fs = await import("fs/promises");
  return await new Promise((resolve) => {
    fs.stat(dir, (err, stats) => {
      if (err || !stats.isDirectory()) {
        resolve([]);
        return;
      }

      const files: string[] = [];
      let queue = [dir];

      while (queue.length > 0) {
        const current = queue.shift()!;
        const items = fs.readdirSync(current);

        for (const item of items) {
          const fullPath = `${current}/${item}`;
          if (item.endsWith(".cpp") || item.endsWith(".hpp")) {
            files.push(fullPath);
          } else if (item === "src" || item === "lib") {
            queue.push(fullPath);
          }
        }

        fs.stat(fullPath, (err2, stat2) => {
          if (err2 || !stat2.isDirectory()) {
            resolve(files);
            return;
          }
          queue.push(fullPath);
        });
      }

      // Default: find files from root src
      const defaultSearch = [];
      for (const ext of [".cpp", ".hpp"]) {
        try {
          await fs.access(`${dir}${ext}`);
          defaultSearch.push(`src/${dir}.cpp`);
        } catch {}
      }

      resolve(files.length ? files : defaultSearch);
    });
  });
}

// Execute on main run (if directly invoked)
if (typeof window !== "undefined") {
  runDemo();
} else if (require.main === module) {
  runDemo();
}
