import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import type { EvalLock, PinnedEval } from "./types.js";
import { isTestPath } from "./scan.js";

function sha256(contents: string): string {
  return createHash("sha256").update(contents).digest("hex");
}

export function hashFile(path: string): string {
  return sha256(readFileSync(path, "utf8"));
}

function walk(abs: string, acc: string[]): void {
  let st;
  try {
    st = statSync(abs);
  } catch {
    return;
  }
  if (st.isFile()) {
    if (isTestPath(abs) || abs.endsWith(".json") || abs.endsWith(".yml") || abs.endsWith(".yaml")) {
      acc.push(abs);
    }
    return;
  }
  if (!st.isDirectory()) return;
  for (const name of readdirSync(abs)) {
    if (name === "node_modules" || name === ".git" || name === "dist" || name === ".patchrun") continue;
    walk(join(abs, name), acc);
  }
}

function collectFiles(cwd: string, lockPaths: string[]): string[] {
  const files = new Set<string>();
  for (const raw of lockPaths) {
    const found: string[] = [];
    walk(resolve(cwd, raw), found);
    for (const p of found) files.add(p);
  }
  // Auto-lock critical infrastructure files if they exist
  const criticalFiles = [
    "package.json",
    "package-lock.json",
    "pnpm-lock.yaml",
    "yarn.lock",
    "vitest.config.ts",
    "vitest.config.js",
    "jest.config.js",
    "jest.config.ts",
    "tsconfig.json"
  ];
  for (const cf of criticalFiles) {
    const abs = resolve(cwd, cf);
    try {
      if (statSync(abs).isFile()) {
        files.add(abs);
      }
    } catch {}
  }
  const workflowsDir = resolve(cwd, ".github/workflows");
  try {
    const found: string[] = [];
    walk(workflowsDir, found);
    for (const p of found) files.add(p);
  } catch {}

  return [...files].sort();
}

export function pinEval(opts: {
  cwd: string;
  command: string;
  lockPaths: string[];
  outPath?: string;
}): PinnedEval {
  const locks: EvalLock[] = collectFiles(opts.cwd, opts.lockPaths).map((abs) => ({
    path: relative(opts.cwd, abs) || abs,
    sha256: hashFile(abs),
  }));

  const evalDoc: PinnedEval = {
    schema: "patchrun.eval/v1",
    id: randomUUID(),
    createdAt: new Date().toISOString(),
    command: opts.command,
    cwd: ".",
    locks,
  };

  const out = opts.outPath ?? join(opts.cwd, "evals", `${evalDoc.id}.json`);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify(evalDoc, null, 2)}\n`);
  return evalDoc;
}

export function verifyLocks(
  cwd: string,
  evalDoc: PinnedEval,
): { intact: boolean; tampered: string[] } {
  const tampered: string[] = [];
  for (const lock of evalDoc.locks) {
    const abs = resolve(cwd, lock.path);
    try {
      if (hashFile(abs) !== lock.sha256) tampered.push(lock.path);
    } catch {
      tampered.push(lock.path);
    }
  }
  return { intact: tampered.length === 0, tampered };
}
