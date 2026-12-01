#!/usr/bin/env node
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { scopeFrom, type Actor } from "./authors.js";
import { changedFiles, fileAt, listCommits, resolveBase, workingFile } from "./git.js";
import { pinEval } from "./pin.js";
import { loadEval, replayEval } from "./replay.js";
import { scanChanges } from "./scan.js";
import { scanFileForDeps, analyzeFileForDependencies } from "./dep-scan.js";
import { defaultKeyPath, keygen, loadLabKey } from "./sign.js";
import { buildVerdict } from "./verdict.js";
import type { Finding, Verdict } from "./types.js";

function usage(): never {
  console.error(`patchrun — independent CI lab for agent-written code

Usage:
  patchrun check [--base <ref>] [--json] [--dir <path>]
  patchrun pin --command <cmd> [--lock <path>]... [--out <file>] [--dir <path>]
  patchrun replay <eval.json> [--json] [--dir <path>] [--key <file>]
  patchrun verdict [--eval <eval.json>] [--base <ref>] [--json] [--dir <path>] [--key <file>]
  patchrun keygen [--out <file>] [--dir <path>]

Grades agent PRs. Human PRs pass through. honest_pass merges only when signed
by a lab key that lives outside the repo. Patchrun does not write the fix.
`);
  process.exit(2);
}

function arg(flag: string, argv: string[]): string | undefined {
  const i = argv.indexOf(flag);
  if (i === -1 || i === argv.length - 1) return undefined;
  return argv[i + 1];
}

function args(flag: string, argv: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === flag && argv[i + 1]) out.push(argv[i + 1]!);
  }
  return out;
}

function printVerdict(v: Verdict, json: boolean): void {
  if (json) {
    console.log(JSON.stringify(v, null, 2));
    return;
  }
  console.log(v.status);
  console.log(v.summary);
  console.log(v.attestation.mergeable ? "mergeable" : "not mergeable");
  console.log(v.attestation.reason);
  for (const f of v.findings) {
    console.log(`  [${f.severity}] ${f.class}  ${f.path}  ${f.detail}`);
  }
}

async function callMockLab(data: any): Promise<any> {
  const response = await fetch('http://localhost:3000/v1/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  if (!response.ok) {
    throw new Error(`Mock Lab error: ${response.statusText}`);
  }
  return response.json();
}

function actorFromEnv(): Actor | undefined {
  const login = process.env.PATCHRUN_ACTOR;
  if (!login) return undefined;
  return { login, type: process.env.PATCHRUN_ACTOR_TYPE };
}

function collectScope(cwd: string, base: string) {
  return scopeFrom(listCommits(cwd, base), actorFromEnv());
}

function gate(verdict: Verdict, requireSignature: boolean): number {
  if (verdict.status === "blocked_cheat" || verdict.status === "fail") return 1;
  if (verdict.status === "honest_pass" && requireSignature && !verdict.attestation.mergeable) return 1;
  return 0;
}

function signatureRequired(): boolean {
  return process.env.PATCHRUN_REQUIRE_ATTESTATION !== "0";
}

function collectFindings(cwd: string, base: string): Finding[] {
  const files = changedFiles(cwd, base).map((path) => ({
    path,
    before: fileAt(cwd, base, path),
    after: workingFile(cwd, path),
  }));
  const testFindings = scanChanges(files);
  const depAnalysis = files.map(f => analyzeFileForDependencies(f.path, f.before, f.after));
  const depFindings = depAnalysis.flatMap(analysis =>
    analysis.changes.map(violation => ({
      class: violation.finding.class as any,
      path: violation.finding.path,
      detail: violation.finding.detail,
      severity: violation.finding.severity as "hard" | "soft",
    }))
  );
  return [...testFindings, ...depFindings];
}

function main(): void {
  const argv = process.argv.slice(2);
  const cmd = argv[0];
  if (!cmd || cmd === "-h" || cmd === "--help") usage();

  const json = argv.includes("--json");
  const cwd = resolve(arg("--dir", argv) ?? process.cwd());

  if (cmd === "keygen") {
    const out = resolve(arg("--out", argv) ?? defaultKeyPath());
    const key = keygen(out, cwd);
    console.log(`signer ${key.signerId}`);
    console.log(`key ${key.path}`);
    process.exit(0);
  }

  if (cmd === "check") {
    const base = resolveBase(cwd, arg("--base", argv));
    const scope = collectScope(cwd, base);
    const findings = collectFindings(cwd, base);
    const verdict = buildVerdict({ findings, scope });
    printVerdict(verdict, json);
    process.exit(gate(verdict, false));
  }

  if (cmd === "pin") {
    const command = arg("--command", argv);
    if (!command) usage();
    const lockPaths = args("--lock", argv);
    if (lockPaths.length === 0) {
      console.error("pin requires at least one --lock path (tests, workflows, evals)");
      process.exit(2);
    }
    const evalDoc = pinEval({
      cwd,
      command,
      lockPaths,
      outPath: arg("--out", argv),
    });
    if (json) console.log(JSON.stringify(evalDoc, null, 2));
    else console.log(`pinned ${evalDoc.id}  locks=${evalDoc.locks.length}`);
    process.exit(0);
  }

  if (cmd === "replay") {
    (async () => {
      const evalPath = argv[1] && !argv[1].startsWith("-") ? argv[1] : arg("--eval", argv);
      if (!evalPath) usage();
      const evalDoc = loadEval(resolve(cwd, evalPath));
      const result = replayEval(cwd, evalDoc);
      const key = loadLabKey(cwd, arg("--key", argv));

      const localVerdict = buildVerdict({
        findings: [],
        scope: collectScope(cwd, resolveBase(cwd, arg("--base", argv))),
        key,
        replay: {
          evalId: evalDoc.id,
          exitCode: result.exitCode,
          command: evalDoc.command,
          lockIntact: result.lockIntact,
          tampered: result.tampered,
        },
      });

      const remoteVerdict = await callMockLab({
        project_id: "default",
        test_id: evalDoc.id,
        execution_metadata: {
          exit_code: result.exitCode,
          stdout: result.stdout,
          stderr: result.stderr,
        },
        execution_logs: result.stdout + result.stderr,
        file_integrity_map: {}
      });

      const finalVerdict = {
        ...localVerdict,
        attestation: remoteVerdict.attestation
      };

      printVerdict(finalVerdict, json);
      if (!json && result.stderr) console.error(result.stderr);
      process.exit(gate(finalVerdict, signatureRequired()));
    })();
  }

  if (cmd === "verdict") {
    const base = resolveBase(cwd, arg("--base", argv));
    const scope = collectScope(cwd, base);
    const findings = collectFindings(cwd, base);
    const evalPath = arg("--eval", argv);
    const key = loadLabKey(cwd, arg("--key", argv));
    let replay:
      | {
          evalId: string;
          exitCode: number | null;
          command: string;
          lockIntact: boolean;
          tampered?: string[];
        }
      | undefined;
    if (evalPath) {
      const evalDoc = loadEval(resolve(cwd, evalPath));
      const result = replayEval(cwd, evalDoc);
      replay = {
        evalId: evalDoc.id,
        exitCode: result.exitCode,
        command: evalDoc.command,
        lockIntact: result.lockIntact,
        tampered: result.tampered,
      };
    }
    const verdict = buildVerdict({ findings, replay, scope, key });
    const out = arg("--out", argv);
    if (out) writeFileSync(out, `${JSON.stringify(verdict, null, 2)}\n`);
    printVerdict(verdict, json);
    process.exit(gate(verdict, signatureRequired()));
  }

  usage();
}

try {
  main();
} catch (err) {
  const message = err instanceof Error ? err.message : String(err);
  console.error(message);
  process.exit(1);
}
```
