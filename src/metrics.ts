/**
 * Patchrun Audit Metrics & Telemetry
 * Tracks verification history, agent cheat attempts, and success rates
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Verdict } from "./types.js";

export interface AuditRecord {
  timestamp: string;
  status: string;
  failureClass: string;
  findingsCount: number;
}

export interface AuditMetricsSummary {
  totalRuns: number;
  honestPasses: number;
  blockedCheats: number;
  fails: number;
  commonViolations: { [violationClass: string]: number };
  records: AuditRecord[];
}

export class AuditMetrics {
  private metricsPath: string;

  constructor(projectRoot: string) {
    const externalDir = process.env.PATCHRUN_METRICS_DIR || (process.env.PATCHRUN_EXTERNAL_METRICS === "1" ? join(process.env.HOME ?? "~", ".patchrun") : null);
    const cacheDir = externalDir ? resolve(externalDir) : join(projectRoot, ".patchrun");
    if (!existsSync(cacheDir)) {
      mkdirSync(cacheDir, { recursive: true });
    }
    this.metricsPath = join(cacheDir, "metrics.json");
  }

  recordVerdict(verdict: Verdict): void {
    const summary = this.loadSummary();
    summary.totalRuns++;

    if (verdict.status === "honest_pass") summary.honestPasses++;
    else if (verdict.status === "blocked_cheat") summary.blockedCheats++;
    else if (verdict.status === "fail") summary.fails++;

    for (const f of verdict.findings) {
      summary.commonViolations[f.class] = (summary.commonViolations[f.class] || 0) + 1;
    }

    summary.records.unshift({
      timestamp: new Date().toISOString(),
      status: verdict.status,
      failureClass: verdict.failureClass,
      findingsCount: verdict.findings.length,
    });

    if (summary.records.length > 100) {
      summary.records = summary.records.slice(0, 100);
    }

    writeFileSync(this.metricsPath, JSON.stringify(summary, null, 2), "utf-8");
  }

  loadSummary(): AuditMetricsSummary {
    if (!existsSync(this.metricsPath)) {
      return {
        totalRuns: 0,
        honestPasses: 0,
        blockedCheats: 0,
        fails: 0,
        commonViolations: {},
        records: [],
      };
    }
    try {
      return JSON.parse(readFileSync(this.metricsPath, "utf-8")) as AuditMetricsSummary;
    } catch {
      return {
        totalRuns: 0,
        honestPasses: 0,
        blockedCheats: 0,
        fails: 0,
        commonViolations: {},
        records: [],
      };
    }
  }
}
