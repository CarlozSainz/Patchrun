/**
 * Patchrun Scaling Integration
 * Combines caching, incremental analysis, and parallel testing
 */

import { GraphCache } from "./graph-cache.js";
import { IncrementalAnalyzer } from "./incremental-analyzer.js";
import { ParallelTestRunner, type TestSuite } from "./parallel-tests.js";
import { buildDependencyGraph, type DependencyGraph } from "./dep-types.js";
import type { Finding } from "./types.js";
import { readFileSync, readdirSync } from "fs";
import { join, resolve, extname } from "path";

export interface ScalingOptions {
  /** Project root directory */
  projectRoot: string;
  /** Cache directory (relative to project root) */
  cacheDir?: string;
  /** Maximum concurrent test executions */
  maxTestConcurrency?: number;
  /** File extensions to analyze */
  fileExtensions?: string[];
  /** Force rebuild of dependency graph (ignore cache) */
  forceRebuild?: boolean;
  /** Enable parallel test execution */
  enableParallelTests?: boolean;
  /** Test file patterns */
  testPatterns?: string[];
}

export interface ScalingAnalysisResult {
  /** Findings from the analysis */
  findings: Finding[];
  /** Files that were analyzed */
  filesAnalyzed: string[];
  /** Files that were skipped (cached) */
  filesSkipped: string[];
  /** Test results (if parallel testing was enabled) */
  testResults?: {
    passed: number;
    failed: number;
    duration: number;
    timeSaved: number;
  };
  /** Performance metrics */
  performance: {
    graphBuildTime: number;
    analysisTime: number;
    testTime: number;
    totalTime: number;
    cacheHit: boolean;
  };
  /** Impact summary */
  impactSummary: {
    directlyChanged: number;
    downstreamAffected: number;
    totalAnalyzed: number;
  };
}

export class ScalingManager {
  private options: Required<ScalingOptions>;
  private cache: GraphCache;
  private testRunner: ParallelTestRunner;

  constructor(options: ScalingOptions) {
    this.options = {
      projectRoot: options.projectRoot,
      cacheDir: options.cacheDir || ".patchrun/cache",
      maxTestConcurrency: options.maxTestConcurrency || undefined,
      fileExtensions: options.fileExtensions || ["ts", "tsx", "js", "jsx", "cpp", "hpp", "h", "c", "py"],
      forceRebuild: options.forceRebuild || false,
      enableParallelTests: options.enableParallelTests !== false,
      testPatterns: options.testPatterns || [
        "**/*.test.{ts,js}",
        "**/*.spec.{ts,js}",
        "**/test_*.py",
        "**/*_test.py"
      ],
    };

    this.cache = new GraphCache(this.options.projectRoot, this.options.cacheDir);
    this.testRunner = new ParallelTestRunner(this.options.maxTestConcurrency);
  }

  /**
   * Find all files to analyze in the project recursively
   */
  private async findProjectFiles(): Promise<string[]> {
    const root = resolve(this.options.projectRoot);
    const extensions = new Set(this.options.fileExtensions);
    const files: string[] = [];

    const walk = (dir: string) => {
      try {
        const entries = readdirSync(dir, { withFileTypes: true });
        for (const entry of entries) {
          const fullPath = join(dir, entry.name);
          if (
            entry.name === "node_modules" ||
            entry.name === "dist" ||
            entry.name === "build" ||
            entry.name === ".git" ||
            fullPath.includes(this.options.cacheDir)
          ) {
            continue;
          }

          if (entry.isDirectory()) {
            walk(fullPath);
          } else if (entry.isFile()) {
            const ext = extname(entry.name).slice(1);
            if (extensions.has(ext)) {
              files.push(fullPath);
            }
          }
        }
      } catch (e) {
        // Skip inaccessible directories
      }
    };

    walk(root);
    return files;
  }

  /**
   * Get cache statistics
   */
  getCacheStats() {
    return this.cache.getStats();
  }

  /**
   * Get or build the dependency graph (with caching)
   */
  private async getOrBuildGraph(files: string[]): Promise<{ graph: DependencyGraph; fromCache: boolean; buildTime: number }> {
    const startTime = Date.now();

    // Check if cache is valid
    if (!this.options.forceRebuild && this.cache.isCacheValid(files)) {
      console.log("✓ Using cached dependency graph");
      const graph = this.cache.load();

      if (graph) {
        return {
          graph,
          fromCache: true,
          buildTime: Date.now() - startTime,
        };
      }
    }

    console.log("🔄 Building fresh dependency graph...");
    const graph = await buildDependencyGraph(files);
    this.cache.save(graph, files);

    return {
      graph,
      fromCache: false,
      buildTime: Date.now() - startTime,
    };
  }

  /**
   * Preview impact of changed files before full analysis
   */
  async previewImpact(changedFiles: string[]) {
    const allFiles = await this.findProjectFiles();
    const graphResult = await this.getOrBuildGraph(allFiles);
    const analyzer = new IncrementalAnalyzer(graphResult.graph);
    let downstreamCount = 0;
    for (const file of changedFiles) {
      const dependents = analyzer.findDownstreamDependents(file);
      downstreamCount += dependents.size;
    }
    return {
      directChanges: changedFiles.length,
      downstreamAffected: downstreamCount,
      totalImpact: changedFiles.length + downstreamCount,
    };
  }

  /**
   * Run full scaling-optimized analysis
   */
  async analyze(
    changedFiles: string[],
    fileContents?: Map<string, { before: string | null; after: string | null }>,
    testSuites?: TestSuite[]
  ): Promise<ScalingAnalysisResult> {
    const totalStartTime = Date.now();

    // 1. Find all project files
    const allFiles = await this.findProjectFiles();

    // 2. Get or build dependency graph (cached)
    const graphResult = await this.getOrBuildGraph(allFiles);
    const graph = graphResult.graph;

    // Build fileContents if not provided
    const contentsMap = fileContents || new Map<string, { before: string | null; after: string | null }>();
    for (const file of changedFiles) {
      if (!contentsMap.has(file)) {
        try {
          const content = readFileSync(file, "utf-8");
          contentsMap.set(file, { before: null, after: content });
        } catch {
          contentsMap.set(file, { before: null, after: "" });
        }
      }
    }

    // 3. Perform incremental analysis
    const analysisStartTime = Date.now();
    const incrementalAnalyzer = new IncrementalAnalyzer(graph);
    const incrementalResult = await incrementalAnalyzer.analyzeIncremental(changedFiles, contentsMap);
    const analysisTime = Date.now() - analysisStartTime;

    // 4. Run parallel tests (if enabled)
    let testTime = 0;
    let testResultsSummary: ScalingAnalysisResult["testResults"] = undefined;

    if (this.options.enableParallelTests && testSuites && testSuites.length > 0) {
      const testStartTime = Date.now();
      console.log(`🚀 Running ${testSuites.length} test suites in parallel...`);
      const testResults = await this.testRunner.runAll(testSuites);
      testTime = Date.now() - testStartTime;

      const passed = testResults.filter(r => r.passed).length;
      const failed = testResults.filter(r => !r.passed).length;
      const duration = testResults.reduce((sum, r) => sum + r.duration, 0);
      const timeSaved = Math.max(0, duration - testTime);

      testResultsSummary = {
        passed,
        failed,
        duration,
        timeSaved,
      };
    }

    const totalTime = Date.now() - totalStartTime;

    return {
      findings: incrementalResult.findings,
      filesAnalyzed: incrementalResult.filesAnalyzed,
      filesSkipped: incrementalResult.filesSkipped,
      testResults: testResultsSummary,
      performance: {
        graphBuildTime: graphResult.buildTime,
        analysisTime,
        testTime,
        totalTime,
        cacheHit: graphResult.fromCache,
      },
      impactSummary: incrementalResult.impactSummary,
    };
  }
}
