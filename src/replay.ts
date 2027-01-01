import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { PinnedEval } from "./types.js";
import { verifyLocks } from "./pin.js";

export function loadEvalFromString(content: string, path: string): PinnedEval {
  const doc = JSON.parse(content) as PinnedEval;
  if (!doc.id || !doc.command || !Array.isArray(doc.locks) || doc.locks.length === 0) {
    throw new Error(`Invalid pinned eval schema in ${path}: missing required fields (id, command, locks) or empty lock list.`);
  }
  return doc;
}

export function loadEval(path: string): PinnedEval {
  const content = readFileSync(path, "utf8");
  return loadEvalFromString(content, path);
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
  const preCheck = verifyLocks(cwd, evalDoc);
  if (!preCheck.intact) {
    return {
      lockIntact: false,
      tampered: preCheck.tampered,
      exitCode: null,
      stdout: "",
      stderr: `lock-tamper: ${preCheck.tampered.join(", ")}`,
    };
  }

  const nodeBinPath = resolve(cwd, "node_modules", ".bin");
  const pathEnv = process.env.PATH ? `${nodeBinPath}:${process.env.PATH}` : nodeBinPath;

  // Scrub secrets from replay environment to prevent untrusted test code from reading lab keys
  const safeEnv = { ...process.env };
  delete safeEnv.PATCHRUN_PRIVATE_KEY;
  delete safeEnv.PATCHRUN_LAB_KEY;
  delete safeEnv.GITHUB_TOKEN;
  delete safeEnv.AWS_SECRET_ACCESS_KEY;
  // Lab policy switches belong to the verdict runner, not to the code under test. If they leaked into the
  // replay, the replayed tests would run with detectors disabled (e.g. re-pin allowed) and fail spuriously,
  // and untrusted code could also read how the lab is configured.
  delete safeEnv.PATCHRUN_ALLOW_REPIN;
  delete safeEnv.PATCHRUN_REQUIRE_ATTESTATION;

  const result = spawnSync(evalDoc.command, {
    cwd: resolve(cwd, evalDoc.cwd),
    encoding: "utf8",
    shell: true,
    timeout: 120000, // 2-minute timeout for replay command
    maxBuffer: 10 * 1024 * 1024, // 10MB buffer for large outputs
    env: { ...safeEnv, PATH: pathEnv, CI: "true", PATCHRUN: "1" },
  });

  // Post-run lock verification (Time-of-check to time-of-use protection)
  const postCheck = verifyLocks(cwd, evalDoc);
  const lockIntact = preCheck.intact && postCheck.intact;
  const tampered = [...new Set([...preCheck.tampered, ...postCheck.tampered])];

  const timedOut = result.signal === "SIGTERM" || result.error?.message?.includes("ETIMEDOUT");

  return {
    lockIntact,
    tampered,
    exitCode: timedOut ? -1 : result.status,
    stdout: result.stdout ?? "",
    stderr: timedOut ? (result.stderr + "\nError: Command timed out after 120s.") : (result.stderr ?? ""),
  };
}
