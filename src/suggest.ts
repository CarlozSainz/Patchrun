/**
 * patchrun suggest: deterministic command helper.
 *
 * Trust rules (do not relax):
 *  - Never touches the lab key, never signs, never runs anything itself.
 *  - Only emits commands for a fixed whitelist of patchrun subcommands.
 *  - Repo content is untrusted: any path that is not plain [\w./@+-] is skipped
 *    (and reported), so a hostile filename cannot inject shell syntax.
 *  - Output is advice only and never feeds into a verdict.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { defaultKeyPath } from "./sign.js";

export const ALLOWED_SUBCOMMANDS = [
  "keygen", "pin", "check", "replay", "verdict", "verify-verdict",
  "setup-action", "setup-hook", "schema", "metrics",
] as const;
export type Sub = (typeof ALLOWED_SUBCOMMANDS)[number];

export interface Step { sub: Sub; command: string; why: string; flags: Record<string, string> }
export interface Suggestion {
  project: { kind: string; testCommand: string | null; runner: string | null };
  lock: string[];
  warnings: string[];
  steps: Step[];
}

const SAFE_PATH = /^[\w./@+-]+$/;
const TEST_FILE = /(^|\/)(test_[^/]+\.py|[^/]+_test\.(py|go)|[^/]+\.(test|spec)\.[cm]?[jt]sx?|[^/]+_test\.(c|cc|cpp))$/;
const CONFIG_FILES = [
  "package.json", "package-lock.json", "pnpm-lock.yaml", "yarn.lock",
  "vitest.config.ts", "vitest.config.js", "vitest.config.mjs", "jest.config.js", "jest.config.ts", "jest.config.cjs",
  "pytest.ini", "conftest.py", "pyproject.toml", "tox.ini", "go.mod", "CMakeLists.txt", "Makefile",
];

function gitFiles(cwd: string): string[] {
  try {
    return execFileSync("git", ["ls-files"], { cwd, encoding: "utf8" }).split("\n").filter(Boolean);
  } catch {
    const out: string[] = [];
    const walk = (d: string, rel: string) => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        if (e.name === "node_modules" || e.name.startsWith(".")) continue;
        const r = rel ? `${rel}/${e.name}` : e.name;
        e.isDirectory() ? walk(join(d, e.name), r) : out.push(r);
      }
    };
    walk(cwd, "");
    return out;
  }
}

function defaultBase(cwd: string): string {
  for (const b of ["main", "master"]) {
    try {
      execFileSync("git", ["rev-parse", "--verify", "--quiet", b], { cwd, stdio: "ignore" });
      return b;
    } catch { /* try next */ }
  }
  return "main";
}

export function detectProject(cwd: string, files: string[]): Suggestion["project"] {
  const has = (f: string) => files.includes(f);
  if (has("package.json")) {
    let pkg: any = {};
    try { pkg = JSON.parse(readFileSync(join(cwd, "package.json"), "utf8")); } catch { /* ignore */ }
    const deps = { ...pkg.devDependencies, ...pkg.dependencies };
    const runner = ["vitest", "jest", "mocha"].find((r) => deps?.[r]) ?? null;
    return { kind: "node", runner, testCommand: pkg.scripts?.test ? "npm test" : null };
  }
  if (has("pytest.ini") || has("pyproject.toml") || has("requirements.txt") || files.some((f) => /test_.*\.py$/.test(f)))
    return { kind: "python", runner: "pytest", testCommand: "pytest -q" };
  if (has("go.mod")) return { kind: "go", runner: "go test", testCommand: "go test ./..." };
  if (has("CMakeLists.txt")) return { kind: "c/c++", runner: "ctest", testCommand: "ctest --test-dir build" };
  return { kind: "unknown", runner: null, testCommand: null };
}

const q = (s: string) => (/^[\w./@+=:-]+$/.test(s) ? s : JSON.stringify(s));

export function suggest(cwd: string, goal: "setup" | "check" | "ci" | "verify" = "setup"): Suggestion {
  const files = gitFiles(cwd);
  const warnings: string[] = [];
  const project = detectProject(cwd, files);

  const lock: string[] = [];
  for (const f of files.filter((f) => TEST_FILE.test(f) || CONFIG_FILES.includes(f))) {
    if (!SAFE_PATH.test(f)) { warnings.push(`skipped unsafe file name: ${JSON.stringify(f)}`); continue; }
    lock.push(f);
  }
  if (project.testCommand === null) warnings.push("no test command found: pass your own with --command");
  if (!files.some((f) => TEST_FILE.test(f))) warnings.push("no test files detected: pin will lock nothing useful");

  const evalFile = existsSync(join(cwd, "evals")) ? readdirSync(join(cwd, "evals")).find((f) => f.endsWith(".json")) : undefined;
  const evalPath = evalFile ? `evals/${evalFile}` : "evals/core.json";
  const key = defaultKeyPath();
  const base = defaultBase(cwd);
  const steps: Step[] = [];

  const keygen: Step = { sub: "keygen", command: `patchrun keygen --out ${q(key)}`,
    why: "Create the lab signing key. Keep it OUTSIDE any repo an agent can edit.", flags: { "--out": "where the private key is written" } };
  const pin: Step = { sub: "pin",
    command: `patchrun pin --command ${JSON.stringify(project.testCommand ?? "<your test command>")} ${lock.map((l) => `--lock ${q(l)}`).join(" ")} --out ${evalPath}`.replace(/\s+/g, " "),
    why: "Lock the test suite and its config so an agent cannot edit them to go green.",
    flags: { "--command": "what the lab replays", "--lock": "files hashed and protected (tests + config)", "--out": "pinned spec file, commit it" } };
  const check: Step = { sub: "check", command: `patchrun check --base ${base}`,
    why: "Scan your changes against the base branch for cheats. Fast, no replay, no signature.", flags: { "--base": "branch to compare with" } };
  const verdict: Step = { sub: "verdict", command: `patchrun verdict --eval ${evalPath} --base ${base} --key ${q(key)} --json > verdict.json`,
    why: "Replay the pinned tests and produce the signed verdict.", flags: { "--eval": "pinned spec", "--base": "compare against", "--key": "lab key (outside repo)" } };
  const verify: Step = { sub: "verify-verdict", command: "patchrun verify-verdict verdict.json --key lab.pub.pem",
    why: "Check a verdict signature offline with the PUBLIC key.", flags: { "--key": "public key PEM" } };
  const action: Step = { sub: "setup-action", command: "patchrun setup-action", why: "Add the GitHub Actions workflow so every PR is graded.", flags: {} };

  if (goal === "setup") {
    if (!existsSync(key)) steps.push(keygen); else warnings.push(`lab key already exists at ${key}: skipping keygen`);
    if (!evalFile) steps.push(pin); else warnings.push(`found ${evalPath}: skipping pin (re-pin only if tests changed on purpose)`);
    steps.push(check, verdict, action);
  } else if (goal === "check") steps.push(check);
  else if (goal === "ci") steps.push(action, { sub: "setup-hook", command: "patchrun setup-hook", why: "Optional pre-commit hook for local checks.", flags: {} });
  else steps.push(verify);

  for (const s of steps) if (!ALLOWED_SUBCOMMANDS.includes(s.sub)) throw new Error(`blocked subcommand ${s.sub}`);
  return { project, lock, warnings, steps };
}

export function formatSuggestion(s: Suggestion): string {
  const o: string[] = [];
  o.push(`Detected: ${s.project.kind}${s.project.runner ? ` (${s.project.runner})` : ""}   test command: ${s.project.testCommand ?? "none"}`);
  o.push(`Will lock ${s.lock.length} file(s): ${s.lock.slice(0, 6).join(", ")}${s.lock.length > 6 ? ", …" : ""}`);
  s.warnings.forEach((w) => o.push(`! ${w}`));
  o.push("");
  s.steps.forEach((st, i) => {
    o.push(`${i + 1}. ${st.why}`);
    o.push(`   $ ${st.command}`);
    for (const [f, d] of Object.entries(st.flags)) o.push(`     ${f}  ${d}`);
    o.push("");
  });
  o.push("Advice only: nothing was run. Review each command before using it.");
  return o.join("\n");
}
