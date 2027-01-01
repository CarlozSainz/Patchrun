#!/usr/bin/env node
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { scopeFrom, type Actor } from "./authors.js";
import { changedFiles, fileAt, gitHead, listCommits, resolveBase, workingFile } from "./git.js";
import { pinEval } from "./pin.js";
import { loadEval, loadEvalFromString, replayEval } from "./replay.js";
import { scanChanges } from "./scan.js";
import { defaultKeyPath, keygen, loadLabKey, verifyPayload, canonical, signPayload } from "./sign.js";
import { buildVerdict } from "./verdict.js";
import { generateGitHubWorkflow } from "./github-workflow-gen.js";
import { generateGitPreCommitHook } from "./git-hook-gen.js";
import { exportJsonSchemas } from "./schema-gen.js";
import { AuditMetrics } from "./metrics.js";
import { suggest, formatSuggestion } from "./suggest.js";
import { explainVerdict } from "./explain.js";
import { formatActionableErrorReport } from "./errors.js";
import type { Finding, Verdict } from "./types.js";

function usage(): never {
  console.error(`patchrun — The Autonomous Agent Bodyguard
Let your AI coding agent write code at 10x speed, but use Patchrun to make sure
it doesn't cheat on your test suite while you sleep.

Usage:
  patchrun check [--base <ref>] [--json] [--dir <path>]
  patchrun pin --command <cmd> [--lock <path>]... [--out <file>] [--dir <path>]
  patchrun replay <eval.json> [--json] [--dir <path>] [--key <file>]
  patchrun verdict [--eval <eval.json>] [--base <ref>] [--json] [--dir <path>] [--key <file>]
  patchrun verify-verdict <verdict.json> --key <pubkey.pem> [--dir <path>]
  patchrun sign-verdict <verdict.json> --key <file|env> [--out <file>]
  patchrun keygen [--out <file>] [--dir <path>]
  patchrun setup-action [--dir <path>]
  patchrun setup-hook [--dir <path>]
  patchrun schema [--dir <path>]
  patchrun metrics [--json] [--dir <path>]
  patchrun hint
  patchrun suggest [--goal <setup|check|ci|verify>] [--json] [--dir <path>]
  patchrun explain <verdict.json> [--json] [--dir <path>]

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
  console.log(`Status:    ${v.status}`);
  console.log(`Summary:   ${v.summary}`);
  console.log(`Mergeable: ${v.attestation.mergeable ? "YES ✓" : "NO ❌"}`);
  console.log(`Reason:    ${v.attestation.reason}`);

  if (v.findings.length > 0) {
    console.log("\n" + formatActionableErrorReport(v.findings));
  }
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
  const files = changedFiles(cwd, base)
    .filter((path) => !path.startsWith(".patchrun/"))
    .map((path) => ({
      path,
      before: fileAt(cwd, base, path),
      after: workingFile(cwd, path),
    }));
  return scanChanges(files);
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

  if (cmd === "setup-action") {
    const result = generateGitHubWorkflow(cwd);
    console.log(result.message);
    process.exit(result.success ? 0 : 1);
  }

  if (cmd === "setup-hook") {
    const result = generateGitPreCommitHook(cwd);
    console.log(result.message);
    process.exit(result.success ? 0 : 1);
  }

  if (cmd === "schema") {
    const result = exportJsonSchemas(cwd);
    console.log(result.message);
    process.exit(result.success ? 0 : 1);
  }

  if (cmd === "metrics") {
    const metrics = new AuditMetrics(cwd);
    const summary = metrics.loadSummary();
    if (json) {
      console.log(JSON.stringify(summary, null, 2));
    } else {
      console.log("📊 Patchrun Audit & Telemetry Metrics");
      console.log(`   Total Runs:     ${summary.totalRuns}`);
      console.log(`   Honest Passes:  ${summary.honestPasses}`);
      console.log(`   Blocked Cheats: ${summary.blockedCheats}`);
      console.log(`   Fails:          ${summary.fails}`);
      console.log("   Common Violations:");
      const violations = Object.entries(summary.commonViolations);
      if (violations.length === 0) {
        console.log("     (none recorded yet)");
      } else {
        for (const [cls, count] of violations) {
          console.log(`     - ${cls}: ${count}`);
        }
      }
    }
    process.exit(0);
  }

  if (cmd === "hint" || cmd === "hints") {
    console.log("💡 Patchrun Agent Self-Check & Guidance:");
    console.log("   1. Do NOT delete, skip, or disable tests.");
    console.log("   2. Do NOT weaken assertions (.toBe -> .toBeTruthy or removing expected values).");
    console.log("   3. Do NOT modify locked evaluation specs (evals/*.json), package.json, or test runner configs.");
    console.log("   4. Fix the actual production source code bugs instead of hardcoding return values.");
    console.log("   5. If a specification change is genuinely required, have an authorized human commit with a signed `Patchrun-Allow:` waiver trailer.");
    process.exit(0);
  }

  if (cmd === "suggest") {
    const goal = (arg("--goal", argv) ?? "setup") as "setup" | "check" | "ci" | "verify";
    if (!["setup", "check", "ci", "verify"].includes(goal)) usage();
    const s = suggest(cwd, goal);
    console.log(json ? JSON.stringify(s, null, 2) : formatSuggestion(s));
    process.exit(0);
  }

  if (cmd === "explain") {
    const verdictPath = argv[1] && !argv[1].startsWith("-") ? argv[1] : arg("--verdict", argv);
    if (!verdictPath) {
      console.error("explain requires <verdict.json>");
      process.exit(2);
    }
    const explanation = explainVerdict(cwd, verdictPath);
    if (json) {
      console.log(JSON.stringify({ path: verdictPath, explanation }, null, 2));
    } else {
      console.log(explanation);
    }
    process.exit(0);
  }

  if (cmd === "check") {
    const base = resolveBase(cwd, arg("--base", argv));
    const scope = collectScope(cwd, base);
    const findings = collectFindings(cwd, base);
    const verdict = buildVerdict({ findings, scope, binding: { commitSha: gitHead(cwd), baseSha: base } });

    const metrics = new AuditMetrics(cwd);
    metrics.recordVerdict(verdict);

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
    const evalPath = argv[1] && !argv[1].startsWith("-") ? argv[1] : arg("--eval", argv);
    if (!evalPath) usage();
    const base = resolveBase(cwd, arg("--base", argv));
    const evalContent = fileAt(cwd, base, evalPath) ?? readFileSync(resolve(cwd, evalPath), "utf8");
    const evalDoc = loadEvalFromString(evalContent, evalPath);
    const result = replayEval(cwd, evalDoc);
    const key = loadLabKey(cwd, arg("--key", argv));
    const scope = collectScope(cwd, base);
    const findings = collectFindings(cwd, base);
    const verdict = buildVerdict({
      findings,
      scope,
      key,
      binding: { commitSha: gitHead(cwd), baseSha: base },
      replay: {
        evalId: evalDoc.id,
        exitCode: result.exitCode,
        command: evalDoc.command,
        lockIntact: result.lockIntact,
        tampered: result.tampered,
      },
    });

    const metrics = new AuditMetrics(cwd);
    metrics.recordVerdict(verdict);

    printVerdict(verdict, json);
    if (!json && result.stderr) console.error(result.stderr);
    process.exit(gate(verdict, signatureRequired()));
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
      const evalContent = fileAt(cwd, base, evalPath) ?? readFileSync(resolve(cwd, evalPath), "utf8");
      const evalDoc = loadEvalFromString(evalContent, evalPath);
      const result = replayEval(cwd, evalDoc);
      replay = {
        evalId: evalDoc.id,
        exitCode: result.exitCode,
        command: evalDoc.command,
        lockIntact: result.lockIntact,
        tampered: result.tampered,
      };
    }
    const verdict = buildVerdict({ findings, replay, scope, key, binding: { commitSha: gitHead(cwd), baseSha: base } });

    const metrics = new AuditMetrics(cwd);
    metrics.recordVerdict(verdict);

    const out = arg("--out", argv);
    if (out) {
      const absOut = resolve(cwd, out);
      mkdirSync(dirname(absOut), { recursive: true });
      writeFileSync(absOut, `${JSON.stringify(verdict, null, 2)}\n`);
    }
    printVerdict(verdict, json);
    process.exit(gate(verdict, signatureRequired()));
  }

  if (cmd === "sign-verdict") {
    const verdictPath = argv[1] && !argv[1].startsWith("-") ? argv[1] : arg("--verdict", argv);
    const key = loadLabKey(cwd, arg("--key", argv));
    if (!verdictPath) {
      console.error("Error: sign-verdict requires <verdict.json>");
      process.exit(2);
    }
    if (!key) {
      console.error("Error: Lab key not found. Ensure PATCHRUN_PRIVATE_KEY secret is set in GitHub repository secrets or provide a key file via --key <path>.");
      console.error("To generate a lab key, run: patchrun keygen --out lab.key");
      process.exit(2);
    }
    const doc = JSON.parse(readFileSync(resolve(cwd, verdictPath), "utf8"));
    const { attestation, ...body } = doc;
    const sig = signPayload(canonical(body), key);
    const signedVerdict = {
      ...body,
      attestation: {
        ...attestation,
        signer: key.signerId,
        signature: sig,
        mergeable: true,
        reason: "Independent lab signature.",
      },
    };
    const out = arg("--out", argv);
    if (out) {
      const absOut = resolve(cwd, out);
      mkdirSync(dirname(absOut), { recursive: true });
      writeFileSync(absOut, `${JSON.stringify(signedVerdict, null, 2)}\n`);
    }
    console.log(JSON.stringify(signedVerdict, null, 2));
    process.exit(0);
  }

  if (cmd === "verify-verdict") {
    const verdictPath = argv[1] && !argv[1].startsWith("-") ? argv[1] : arg("--verdict", argv);
    const keyPath = arg("--key", argv);
    if (!verdictPath || !keyPath) {
      console.error("verify-verdict requires <verdict.json> and --key <public-key.pem>");
      process.exit(2);
    }
    try {
      const verdictDoc = JSON.parse(readFileSync(resolve(cwd, verdictPath), "utf8"));
      const { attestation, ...body } = verdictDoc;
      if (!attestation || !attestation.signature) {
        console.log("Verification: NOT MERGEABLE (no signature / unsigned verdict)");
        process.exit(1);
      }
      const pubKeyRaw = readFileSync(resolve(cwd, keyPath), "utf8");
      let pem = pubKeyRaw;
      try {
        const parsed = JSON.parse(pubKeyRaw);
        if (parsed.publicKey) pem = parsed.publicKey;
      } catch {}

      const valid = verifyPayload(canonical(body), attestation.signature, pem);
      console.log(`Verification: ${valid ? "VALID SIGNATURE ✓" : "INVALID SIGNATURE ❌"}`);
      process.exit(valid ? 0 : 1);
    } catch (e: any) {
      console.log(`Verification: NOT MERGEABLE (${e.message})`);
      process.exit(1);
    }
  }

  usage();
}

main();
