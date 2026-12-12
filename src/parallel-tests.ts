/**
 * Patchrun Parallel Test Execution System
 * Runs independent test suites in parallel to reduce feedback time
 */

import { spawn } from "child_process";
import { cpus } from "os";
import { resolve } from "path";

export interface TestSuite {
  /** Name/identifier for the test suite */
  name: string;
  /** Command to run the tests */
  command: string;
  /** Arguments for the command */
  args: string[];
  /** Working directory for the test */
  cwd?: string;
  /** Environment variables */
  env?: Record<string, string>;
  /** Timeout in milliseconds */
  timeout?: number;
}

export interface TestResult {
  /** Test suite name */
  suite: string;
  /** Whether the test passed */
  passed: boolean;
  /** Exit code from the test process */
  exitCode: number;
  /** Standard output */
  stdout: string;
  /** Standard error */
  stderr: string;
  /** Execution time in milliseconds */
  duration: number;
  /** Error message if failed */
  error?: string;
}

export interface ParallelTestResults {
  /** All test results */
  results: TestResult[];
  /** Total execution time */
  totalDuration: number;
  /** Number of passed tests */
  passed: number;
  /** Number of failed tests */
  failed: number;
  /** Whether all tests passed */
  allPassed: boolean;
  /** Time saved vs sequential execution (estimated) */
  timeSaved: number;
}

export class ParallelTestRunner {
  private maxConcurrency: number;

  constructor(maxConcurrency?: number) {
    // Default to number of CPUs minus 1 (leave one core free)
    this.maxConcurrency = maxConcurrency || Math.max(1, cpus().length - 1);
  }

  /**
   * Run a single test suite
   */
  private async runTestSuite(suite: TestSuite): Promise<TestResult> {
    const startTime = Date.now();

    return new Promise((resolve) => {
      let stdout = "";
      let stderr = "";
      let timedOut = false;

      const proc = spawn(suite.command, suite.args, {
        cwd: suite.cwd || process.cwd(),
        env: { ...process.env, ...suite.env },
        shell: true,
      });

      // Set timeout if specified
      const timeout = suite.timeout || 300000; // Default 5 minutes
      const timer = setTimeout(() => {
        timedOut = true;
        proc.kill("SIGTERM");

        // Force kill after 5 seconds if still running
        setTimeout(() => {
          if (!proc.killed) {
            proc.kill("SIGKILL");
          }
        }, 5000);
      }, timeout);

      proc.stdout?.on("data", (data) => {
        stdout += data.toString();
      });

      proc.stderr?.on("data", (data) => {
        stderr += data.toString();
      });

      proc.on("close", (code) => {
        clearTimeout(timer);
        const duration = Date.now() - startTime;

        resolve({
          suite: suite.name,
          passed: code === 0 && !timedOut,
          exitCode: code || (timedOut ? 124 : 1),
          stdout,
          stderr,
          duration,
          error: timedOut
            ? `Test timed out after ${timeout}ms`
            : code !== 0
            ? `Test failed with exit code ${code}`
            : undefined,
        });
      });

      proc.on("error", (error) => {
        clearTimeout(timer);
        const duration = Date.now() - startTime;

        resolve({
          suite: suite.name,
          passed: false,
          exitCode: 1,
          stdout,
          stderr: stderr + "\n" + error.message,
          duration,
          error: `Failed to spawn process: ${error.message}`,
        });
      });
    });
  }

  /**
   * Run multiple test suites in parallel
   */
  async runInParallel(suites: TestSuite[]): Promise<ParallelTestResults> {
    const startTime = Date.now();
    const results: TestResult[] = [];

    // Split suites into batches based on max concurrency
    const batches: TestSuite[][] = [];
    for (let i = 0; i < suites.length; i += this.maxConcurrency) {
      batches.push(suites.slice(i, i + this.maxConcurrency));
    }

    console.log(`\n🧪 Running ${suites.length} test suites in parallel (max ${this.maxConcurrency} concurrent)`);
    console.log("─".repeat(70));

    // Run batches sequentially, but tests within each batch in parallel
    for (let batchIdx = 0; batchIdx < batches.length; batchIdx++) {
      const batch = batches[batchIdx];
      console.log(`\nBatch ${batchIdx + 1}/${batches.length}: Running ${batch.length} tests...`);

      const batchResults = await Promise.all(
        batch.map(suite => this.runTestSuite(suite))
      );

      results.push(...batchResults);

      // Print results for this batch
      for (const result of batchResults) {
        const status = result.passed ? "✅" : "❌";
        const time = (result.duration / 1000).toFixed(2);
        console.log(`  ${status} ${result.suite} (${time}s)`);
      }
    }

    const totalDuration = Date.now() - startTime;
    const passed = results.filter(r => r.passed).length;
    const failed = results.filter(r => !r.passed).length;

    // Estimate time saved vs sequential execution
    const sequentialTime = results.reduce((sum, r) => sum + r.duration, 0);
    const timeSaved = sequentialTime - totalDuration;

    console.log("\n" + "─".repeat(70));
    console.log(`📊 Results: ${passed} passed, ${failed} failed`);
    console.log(`⏱️  Total time: ${(totalDuration / 1000).toFixed(2)}s`);
    console.log(`⚡ Time saved: ${(timeSaved / 1000).toFixed(2)}s (${((timeSaved / sequentialTime) * 100).toFixed(0)}% faster)`);
    console.log("─".repeat(70) + "\n");

    return {
      results,
      totalDuration,
      passed,
      failed,
      allPassed: failed === 0,
      timeSaved,
    };
  }

  /**
   * Discover test files and create test suites automatically
   */
  static async discoverTests(
    projectRoot: string,
    patterns: string[] = ["**/*.test.{ts,js}", "**/*.spec.{ts,js}", "**/test_*.py"]
  ): Promise<TestSuite[]> {
    const { glob } = await import("glob");
    const suites: TestSuite[] = [];

    for (const pattern of patterns) {
      const files = await glob(pattern, { cwd: projectRoot, absolute: true });

      for (const file of files) {
        const name = file.replace(projectRoot, "").replace(/^\//, "");

        // Determine test command based on file extension
        let command: string;
        let args: string[];

        if (file.endsWith(".py")) {
          command = "python";
          args = ["-m", "pytest", file, "-v"];
        } else if (file.endsWith(".ts") || file.endsWith(".js")) {
          // Try to detect test framework
          command = "npm";
          args = ["test", "--", file];
        } else {
          continue; // Skip unknown file types
        }

        suites.push({
          name,
          command,
          args,
          cwd: projectRoot,
        });
      }
    }

    return suites;
  }

  /**
   * Group tests by directory for better parallelization
   */
  static groupTestsByDirectory(suites: TestSuite[]): Map<string, TestSuite[]> {
    const groups = new Map<string, TestSuite[]>();

    for (const suite of suites) {
      const dir = suite.cwd || process.cwd();
      if (!groups.has(dir)) {
        groups.set(dir, []);
      }
      groups.get(dir)!.push(suite);
    }

    return groups;
  }

  /**
   * Run tests for only changed files and their dependents
   */
  async runIncrementalTests(
    allTests: TestSuite[],
    changedFiles: Set<string>
  ): Promise<ParallelTestResults> {
    // Filter tests to only those related to changed files
    const relevantTests = allTests.filter(suite => {
      // Check if test file is in changed files
      for (const changed of changedFiles) {
        if (suite.name.includes(changed) || changed.includes(suite.name)) {
          return true;
        }
      }
      return false;
    });

    console.log(`\n🎯 Incremental test run: ${relevantTests.length}/${allTests.length} suites selected`);

    if (relevantTests.length === 0) {
      console.log("✓ No tests affected by changes");
      return {
        results: [],
        totalDuration: 0,
        passed: 0,
        failed: 0,
        allPassed: true,
        timeSaved: 0,
      };
    }

    return this.runInParallel(relevantTests);
  }

  /**
   * Create a summary report of test results
   */
  static createReport(results: ParallelTestResults): string {
    const lines: string[] = [];

    lines.push("╔═══════════════════════════════════════════════════════════════════╗");
    lines.push("║  Parallel Test Execution Report                                   ║");
    lines.push("╚═══════════════════════════════════════════════════════════════════╝");
    lines.push("");

    // Summary
    lines.push("Summary:");
    lines.push(`  Total Suites: ${results.results.length}`);
    lines.push(`  Passed: ${results.passed} ✅`);
    lines.push(`  Failed: ${results.failed} ❌`);
    lines.push(`  Duration: ${(results.totalDuration / 1000).toFixed(2)}s`);
    lines.push(`  Time Saved: ${(results.timeSaved / 1000).toFixed(2)}s`);
    lines.push("");

    // Failed tests details
    if (results.failed > 0) {
      lines.push("Failed Tests:");
      lines.push("─".repeat(70));

      for (const result of results.results.filter(r => !r.passed)) {
        lines.push(`\n❌ ${result.suite}`);
        lines.push(`   Exit Code: ${result.exitCode}`);
        lines.push(`   Duration: ${(result.duration / 1000).toFixed(2)}s`);

        if (result.error) {
          lines.push(`   Error: ${result.error}`);
        }

        if (result.stderr) {
          const stderrLines = result.stderr.split("\n").slice(0, 10);
          lines.push(`   stderr:`);
          stderrLines.forEach(line => lines.push(`     ${line}`));
          if (result.stderr.split("\n").length > 10) {
            lines.push(`     ... (${result.stderr.split("\n").length - 10} more lines)`);
          }
        }
      }
    }

    // Passed tests (brief)
    if (results.passed > 0) {
      lines.push("\nPassed Tests:");
      lines.push("─".repeat(70));

      for (const result of results.results.filter(r => r.passed)) {
        lines.push(`✅ ${result.suite} (${(result.duration / 1000).toFixed(2)}s)`);
      }
    }

    return lines.join("\n");
  }
}
