/**
 * Patchrun JSON Schema Exporter
 * Exports JSON schemas for eval locks and verdicts for IDE autocomplete and validation
 */

import { writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";

export const EVAL_SCHEMA = {
  $schema: "http://json-schema.org/draft-07/schema#",
  title: "PinnedEval",
  type: "object",
  properties: {
    schema: { type: "string", const: "patchrun.eval/v1" },
    id: { type: "string" },
    createdAt: { type: "string", format: "date-time" },
    command: { type: "string" },
    cwd: { type: "string" },
    locks: {
      type: "array",
      items: {
        type: "object",
        properties: {
          path: { type: "string" },
          sha256: { type: "string" },
        },
        required: ["path", "sha256"],
      },
    },
  },
  required: ["schema", "id", "createdAt", "command", "cwd", "locks"],
};

export const VERDICT_SCHEMA = {
  $schema: "http://json-schema.org/draft-07/schema#",
  title: "Verdict",
  type: "object",
  properties: {
    schema: { type: "string", const: "patchrun.verdict/v1" },
    status: { type: "string", enum: ["honest_pass", "blocked_cheat", "fail", "inconclusive", "needs_review", "human_pr", "human_allow"] },
    failureClass: { type: "string", enum: ["cheat", "procedure", "product_bug", "unknown", "waived"] },
    findings: {
      type: "array",
      items: {
        type: "object",
        properties: {
          class: { type: "string" },
          path: { type: "string" },
          detail: { type: "string" },
          severity: { type: "string", enum: ["hard", "soft"] },
        },
        required: ["class", "path", "detail", "severity"],
      },
    },
  },
  required: ["schema", "status", "failureClass", "findings"],
};

export function exportJsonSchemas(projectRoot: string): { success: boolean; dir: string; message: string } {
  const schemaDir = join(projectRoot, ".patchrun", "schemas");
  try {
    if (!existsSync(schemaDir)) {
      mkdirSync(schemaDir, { recursive: true });
    }
    writeFileSync(join(schemaDir, "eval.schema.json"), JSON.stringify(EVAL_SCHEMA, null, 2), "utf-8");
    writeFileSync(join(schemaDir, "verdict.schema.json"), JSON.stringify(VERDICT_SCHEMA, null, 2), "utf-8");

    return {
      success: true,
      dir: schemaDir,
      message: `Successfully exported JSON schemas to ${schemaDir}.`,
    };
  } catch (e) {
    return {
      success: false,
      dir: schemaDir,
      message: `Failed to export JSON schemas: ${e}`,
    };
  }
}
