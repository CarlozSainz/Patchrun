import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { PinnedEval } from "./types.js";
import { verifyLocks } from "./pin.js";

export function loadEval(path: string): PinnedEval {
  return JSON.parse(readFileSync(path, "utf8")) as PinnedEval;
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

  const result = spawnSync(evalDoc.command, {
    cwd: resolve(cwd, evalDoc.cwd),
    encoding: "utf8",
    shell: true,
    env: { ...process.env, CI: "true", PATCHRUN: "1" },
  });

  return {
    lockIntact: true,
    tampered: [],
    exitCode: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}
