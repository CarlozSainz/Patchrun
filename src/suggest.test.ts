import { describe, it, expect, beforeEach } from "vitest";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { suggest, formatSuggestion, ALLOWED_SUBCOMMANDS } from "./suggest.js";

function repo(files: Record<string, string>): string {
  const d = mkdtempSync(join(tmpdir(), "pr-suggest-"));
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: d });
  for (const [f, c] of Object.entries(files)) {
    mkdirSync(join(d, f, ".."), { recursive: true });
    writeFileSync(join(d, f), c);
  }
  execFileSync("git", ["add", "-A"], { cwd: d });
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "i"], { cwd: d });
  return d;
}
const NODE = JSON.stringify({ scripts: { test: "vitest run" }, devDependencies: { vitest: "3" } });

describe("patchrun suggest", () => {
  beforeEach(() => { process.env.HOME = mkdtempSync(join(tmpdir(), "pr-home-")); });

  it("detects node + vitest and locks tests and config", () => {
    const s = suggest(repo({ "package.json": NODE, "src/a.test.js": "x" }));
    expect(s.project).toMatchObject({ kind: "node", runner: "vitest", testCommand: "npm test" });
    expect(s.lock).toEqual(expect.arrayContaining(["package.json", "src/a.test.js"]));
  });
  it("skips hostile file names instead of putting them in a command", () => {
    const s = suggest(repo({ "package.json": NODE, "a.test.js": "x", "x; rm -rf ~.test.js": "x" }));
    expect(s.lock).not.toContain("x; rm -rf ~.test.js");
    expect(s.warnings.join(" ")).toMatch(/unsafe file name/);
    expect(s.steps.map((t) => t.command).join("\n")).not.toMatch(/rm -rf/);
  });
  it("only ever emits whitelisted subcommands that start with patchrun", () => {
    for (const goal of ["setup", "check", "ci", "verify"] as const) {
      for (const st of suggest(repo({ "package.json": NODE, "a.test.js": "x" }), goal).steps) {
        expect(ALLOWED_SUBCOMMANDS).toContain(st.sub);
        expect(st.command.startsWith(`patchrun ${st.sub}`)).toBe(true);
      }
    }
  });
  it("never suggests Patchrun-Allow or weakening locked tests", () => {
    const out = formatSuggestion(suggest(repo({ "package.json": NODE, "a.test.js": "x" })));
    expect(out).not.toMatch(/Patchrun-Allow|sign-verdict/i);
  });
  it("detects python and handles repos with no tests", () => {
    expect(suggest(repo({ "requirements.txt": "pytest", "tests/test_a.py": "x" })).project.kind).toBe("python");
    expect(suggest(repo({ "README.md": "hi" })).warnings.join(" ")).toMatch(/no test command/);
  });
  it("skips pin when an eval already exists", () => {
    const s = suggest(repo({ "package.json": NODE, "a.test.js": "x", "evals/core.json": "{}" }));
    expect(s.steps.some((t) => t.sub === "pin")).toBe(false);
  });
});
