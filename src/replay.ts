import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { PinnedEval } from "./types.js";
import { verifyLocks } from "./pin.js";

export function loadEval(path: string): PinnedEval {
  const content = readFileSync(path, "utf8");
  const doc = JSON.parse(content) as PinnedEval;
  if (!doc.id || !doc.command || !Array.isArray(doc.locks)) {
    throw new Error(`Invalid pinned eval schema in ${path}: missing required fields (id, command, locks).`);
  }
  return doc;
}

export function replayEval(
  cwd: string,
  evalDoc: PinnedEval,
): {
  lockIntact: boolean;
  tampered: string[];
  exitCode: number | null;
  stdout: string;
  stderr: string;
} {
  const { intact, tampered } = verifyLocks(cwd, evalDoc);
  if (!intact) {
    return {
      lockIntact: false,
      tampered,
      exitCode: null,
      stdout: "",
      stderr: `lock-tamper: ${tampered.join(", ")}`,
    };
  }

  const nodeBinPath = resolve(cwd, "node_modules", ".bin");
  const pathEnv = process.env.PATH ? `${nodeBinPath}:${process.env.PATH}` : nodeBinPath;

  const result = spawnSync(evalDoc.command, {
    cwd: resolve(cwd, evalDoc.cwd),
    encoding: "utf8",
    shell: true,
    timeout: 120000, // 2-minute timeout for replay command
    env: { ...process.env, PATH: pathEnv, CI: "true", PATCHRUN: "1" },
  });

  const timedOut = result.signal === "SIGTERM" || result.error?.message?.includes("ETIMEDOUT");

  return {
    lockIntact: true,
    tampered: [],
    exitCode: timedOut ? -1 : result.status,
    stdout: result.stdout ?? "",
    stderr: timedOut ? (result.stderr + "\nError: Command timed out after 120s.") : (result.stderr ?? ""),
  };
}
