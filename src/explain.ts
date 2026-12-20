import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import type { Verdict } from "./types.js";

export function explainVerdict(cwd: string, verdictPath: string): string {
  const abs = resolve(cwd, verdictPath);
  if (!existsSync(abs)) {
    return `Error: Verdict file not found at ${verdictPath}`;
  }
  try {
    const v: Verdict = JSON.parse(readFileSync(abs, "utf8"));
    let out = `🛡️ Patchrun Verdict Explanation\n`;
    out += `Status:    ${v.status}\n`;
    out += `Summary:   ${v.summary}\n`;
    out += `Mergeable: ${v.attestation.mergeable ? "YES ✓" : "NO ❌"}\n`;
    out += `Reason:    ${v.attestation.reason}\n`;

    if (v.findings && v.findings.length > 0) {
      out += `\n### Findings (${v.findings.length})\n`;
      for (const f of v.findings) {
        out += `- [${f.severity.toUpperCase()}] ${f.class} in \`${f.path}\`\n`;
        out += `  Detail: ${f.detail}\n`;
        if (f.before && f.after) {
          out += `  Before:\n    ${f.before.trim().replace(/\n/g, "\n    ")}\n`;
          out += `  After:\n    ${f.after.trim().replace(/\n/g, "\n    ")}\n`;
        }
      }
    }
    return out;
  } catch (e) {
    return `Error parsing verdict JSON: ${e}`;
  }
}
