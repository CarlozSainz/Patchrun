/**
 * Patchrun Repository Configuration Manager
 * Loads and validates patchrun.config.json
 */

import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

export interface PatchrunConfig {
  filter?: string;
  include?: string[];
  exclude?: string[];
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
      filter: "cheat",
      include: ["src/**/*.test.ts", "src/**/*.ts", "src/**/*.cpp"],
      exclude: [
        "**/node_modules/**",
        "**/dist/**",
        "**/cypress/**",
        "**/.{idea,git,cache,output,temp}/**",
        "**/{karma,rollup,webpack,vite,vitest,jest,ava,babel,nyc,cypress,tsup,build,eslint,prettier}.config.*"
      ],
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
    return {
      filter: "cheat",
      include: ["src/**/*.test.ts", "src/**/*.ts", "src/**/*.cpp"],
      exclude: [
        "**/node_modules/**",
        "**/dist/**",
        "**/cypress/**",
        "**/.{idea,git,cache,output,temp}/**",
        "**/{karma,rollup,webpack,vite,vitest,jest,ava,babel,nyc,cypress,tsup,build,eslint,prettier}.config.*"
      ],
      rules: {},
      ignorePaths: ["node_modules", "dist", "build", ".git"],
      requireSignature: true,
    };
  }
}
