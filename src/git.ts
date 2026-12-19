import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

function git(args: string[], cwd: string): string {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

export function gitOk(args: string[], cwd: string): boolean {
  try {
    git(args, cwd);
    return true;
  } catch {
    return false;
  }
}

export function resolveBase(cwd: string, explicit?: string): string {
  if (explicit && gitOk(["rev-parse", "--verify", explicit], cwd)) return explicit;
  if (gitOk(["rev-parse", "--verify", "origin/main"], cwd)) return "origin/main";
  if (gitOk(["rev-parse", "--verify", "main"], cwd)) return "main";
  if (gitOk(["rev-parse", "--verify", "HEAD^"], cwd)) return "HEAD^";
  return "HEAD";
}

export interface CommitMeta {
  sha: string;
  authorName: string;
  authorEmail: string;
  body: string;
}

export function listCommits(cwd: string, base: string): CommitMeta[] {
  let out: string;
  try {
    out = git(["log", "--format=%H%x1f%an%x1f%ae%x1f%B%x1e", `${base}..HEAD`], cwd);
  } catch {
    try {
      out = git(["log", "--format=%H%x1f%an%x1f%ae%x1f%B%x1e", `origin/main..HEAD`], cwd);
    } catch {
      return [];
    }
  }
  return out
    .split("\x1e")
    .map((row) => row.trim())
    .filter(Boolean)
    .map((row) => {
      const [sha = "", authorName = "", authorEmail = "", body = ""] = row.split("\x1f");
      return { sha, authorName, authorEmail, body };
    });
}

export function changedFiles(cwd: string, base: string): string[] {
  let out: string;
  try {
    out = git(["diff", "--name-only", `${base}...HEAD`], cwd);
  } catch {
    try {
      out = git(["diff", "--name-only", `origin/main...HEAD`], cwd);
    } catch {
      try {
        out = git(["diff", "--name-only", `HEAD^...HEAD`], cwd);
      } catch {
        return [];
      }
    }
  }
  return out
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
}

export function fileAt(cwd: string, ref: string, path: string): string | null {
  try {
    return git(["show", `${ref}:${path}`], cwd);
  } catch {
    return null;
  }
}

export function workingFile(cwd: string, path: string): string | null {
  try {
    return readFileSync(join(cwd, path), "utf8");
  } catch {
    try {
      return git(["show", `HEAD:${path}`], cwd);
    } catch {
      return null;
    }
  }
}

export function gitHead(cwd: string): string {
  try {
    return git(["rev-parse", "HEAD"], cwd).trim();
  } catch {
    return "";
  }
}

