/**
 * Patchrun Incremental Analysis System
 * Only analyzes changed files and their downstream dependents
 */

import type { DependencyGraph, Dependency } from "./dep-types.js";
import type { Finding } from "./types.js";
import { scanFileForDeps } from "./dep-scan.js";

export interface IncrementalAnalysisResult {
  /** Files that were actually analyzed */
  filesAnalyzed: string[];
  /** Files that were skipped (cached) */
  filesSkipped: string[];
  /** All findings from the analysis */
  findings: Finding[];
  /** Time saved by using incremental analysis (ms) */
  timeSaved?: number;
  /** Impact summary */
  impactSummary: {
    directlyChanged: number;
    downstreamAffected: number;
    totalAnalyzed: number;
  };
}

export class IncrementalAnalyzer {
  private graph: DependencyGraph;

  constructor(graph: DependencyGraph) {
    this.graph = graph;
  }

  /**
   * Find all files that depend on the given file (downstream dependents)
   * This is a reverse lookup: "who imports this file?"
   */
  findDownstreamDependents(changedFile: string, visited = new Set<string>()): Set<string> {
    if (visited.has(changedFile)) return new Set();
    visited.add(changedFile);

    const dependents = new Set<string>();

    // Look through all edges to find files that depend on changedFile
    for (const edge of this.graph.edges) {
      if (this.pathsMatch(edge.to, changedFile)) {
        dependents.add(edge.from);
      }
    }

    // Recursively find transitive dependents
    const transitiveDependents = new Set<string>(dependents);
    for (const dependent of dependents) {
      const moreDependents = this.findDownstreamDependents(dependent, visited);
      for (const dep of moreDependents) {
        transitiveDependents.add(dep);
      }
    }

    return transitiveDependents;
  }

  /**
   * Find all files that the given file depends on (upstream dependencies)
   */
  findUpstreamDependencies(file: string): Set<string> {
    const dependencies = this.graph.nodes.get(file) || new Set();
    return new Set(dependencies);
  }

  /**
   * Analyze only changed files and their dependents (incremental analysis)
   */
  async analyzeIncremental(
    changedFiles: string[],
    fileContents: Map<string, { before: string | null; after: string | null }>
  ): Promise<IncrementalAnalysisResult> {
    const startTime = Date.now();
    const filesAnalyzed = new Set<string>();
    const allFindings: Finding[] = [];

    // 1. Analyze directly changed files
    for (const file of changedFiles) {
      const content = fileContents.get(file);
      if (!content) continue;

      const findings = scanFileForDeps(file, content.before, content.after, this.graph);
      allFindings.push(...findings);
      filesAnalyzed.add(file);
    }

    // 2. Find downstream dependents for each changed file
    const downstreamFiles = new Set<string>();
    for (const changedFile of changedFiles) {
      const dependents = this.findDownstreamDependents(changedFile);
      for (const dep of dependents) {
        downstreamFiles.add(dep);
      }
    }

    // 3. Analyze downstream dependents
    for (const file of downstreamFiles) {
      if (filesAnalyzed.has(file)) continue; // Already analyzed

      const content = fileContents.get(file);
      if (!content) {
        // File wasn't modified, but we still want to check if changed dependencies affect it
        // For now, we'll skip files without content changes
        continue;
      }

      const findings = scanFileForDeps(file, content.before, content.after, this.graph);
      allFindings.push(...findings);
      filesAnalyzed.add(file);
    }

    const endTime = Date.now();
    const totalFiles = this.graph.nodes.size;
    const analyzedCount = filesAnalyzed.size;
    const skippedCount = totalFiles - analyzedCount;

    // Estimate time saved (rough heuristic: 10ms per file)
    const timeSaved = skippedCount * 10;

    return {
      filesAnalyzed: Array.from(filesAnalyzed),
      filesSkipped: Array.from(this.graph.nodes.keys()).filter(f => !filesAnalyzed.has(f)),
      findings: allFindings,
      timeSaved,
      impactSummary: {
        directlyChanged: changedFiles.length,
        downstreamAffected: downstreamFiles.size,
        totalAnalyzed: analyzedCount,
      },
    };
  }

  /**
   * Get impact analysis for a set of changed files
   * Shows what files would be affected without actually scanning them
   */
  getImpactAnalysis(changedFiles: string[]): {
    directChanges: string[];
    downstreamAffected: string[];
    upstreamDependencies: Map<string, Set<string>>;
    totalImpact: number;
  } {
    const downstreamAffected = new Set<string>();
    const upstreamDependencies = new Map<string, Set<string>>();

    for (const file of changedFiles) {
      // Find downstream (what depends on this file)
      const dependents = this.findDownstreamDependents(file);
      for (const dep of dependents) {
        downstreamAffected.add(dep);
      }

      // Find upstream (what this file depends on)
      const dependencies = this.findUpstreamDependencies(file);
      upstreamDependencies.set(file, dependencies);
    }

    return {
      directChanges: changedFiles,
      downstreamAffected: Array.from(downstreamAffected),
      upstreamDependencies,
      totalImpact: changedFiles.length + downstreamAffected.size,
    };
  }

  /**
   * Check if two paths match (handles different path formats)
   */
  private pathsMatch(path1: string, path2: string): boolean {
    // Normalize paths for comparison
    const normalize = (p: string) => {
      return p.replace(/\\/g, "/")
        .replace(/^\.\//, "")
        .replace(/\/$/, "")
        .toLowerCase();
    };

    const norm1 = normalize(path1);
    const norm2 = normalize(path2);

    // Exact match
    if (norm1 === norm2) return true;

    // Check if one is a basename match (file.h matches path/to/file.h)
    const base1 = norm1.split("/").pop() || "";
    const base2 = norm2.split("/").pop() || "";

    return base1 === base2 || norm1.endsWith(base2) || norm2.endsWith(base1);
  }

  /**
   * Build a minimal subgraph for a set of files
   * Useful for focused analysis
   */
  buildSubgraph(files: string[]): DependencyGraph {
    const fileSet = new Set(files);
    const subNodes = new Map<string, Set<string>>();
    const subEdges: Dependency[] = [];

    for (const file of files) {
      const deps = this.graph.nodes.get(file);
      if (deps) {
        subNodes.set(file, new Set(deps));
      }
    }

    for (const edge of this.graph.edges) {
      if (fileSet.has(edge.from) || fileSet.has(edge.to)) {
        subEdges.push(edge);
      }
    }

    return {
      nodes: subNodes,
      edges: subEdges,
      version: this.graph.version + "-subgraph",
      metadata: {
        ...this.graph.metadata,
        filesProcessed: files.length,
      },
    };
  }

  /**
   * Visualize dependency impact (for debugging/logging)
   */
  visualizeImpact(changedFiles: string[]): string {
    const impact = this.getImpactAnalysis(changedFiles);
    const lines: string[] = [];

    lines.push("📊 Dependency Impact Analysis");
    lines.push("─".repeat(60));
    lines.push(`Direct changes: ${impact.directChanges.length} files`);
    lines.push(`Downstream affected: ${impact.downstreamAffected.length} files`);
    lines.push(`Total impact: ${impact.totalImpact} files`);
    lines.push("");

    for (const file of changedFiles) {
      lines.push(`\n📝 ${file}`);

      const upstream = impact.upstreamDependencies.get(file);
      if (upstream && upstream.size > 0) {
        lines.push(`  ⬆️  Depends on: ${Array.from(upstream).slice(0, 3).join(", ")}${upstream.size > 3 ? "..." : ""}`);
      }

      const downstream = Array.from(impact.downstreamAffected).filter(f => {
        return this.graph.edges.some(e =>
          this.pathsMatch(e.to, file) && this.pathsMatch(e.from, f)
        );
      });

      if (downstream.length > 0) {
        lines.push(`  ⬇️  Affects: ${downstream.slice(0, 3).join(", ")}${downstream.length > 3 ? ` +${downstream.length - 3} more` : ""}`);
      }
    }

    return lines.join("\n");
  }
}
