/**
 * Patchrun Repository Configuration Manager
 * Loads and validates patchrun.config.json
 */

import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

export interface PatchrunConfig {
  rules?: {
    [key: string]: "error" | "warn" | "off";
  };
  ignorePaths?: string[];
  requireSignature?: boolean;
  webhookUrl?: string;
}

export function loadConfig(cwd: string = process.cwd()): PatchrunConfig {
  const configPath = resolve(cwd, "patchrun.config.json");
  if (!existsSync(configPath)) {
    return {
      rules: {},
      ignorePaths: ["node_modules", "dist", "build", ".git"],
      requireSignature: true,
    };
  }

  try {
    const raw = readFileSync(configPath, "utf-8");
    return JSON.parse(raw) as PatchrunConfig;
  } catch (e) {
    console.error("Error reading patchrun.config.json, using defaults:", e);
    return {};
  }
}
