/**
 * Patchrun Git Pre-commit Hook Generator
 * Installs local git pre-commit hook to catch integrity violations before commit
 */

import { writeFileSync, existsSync, chmodSync } from "node:fs";
import { join } from "node:path";

export const PRE_COMMIT_HOOK_SCRIPT = `#!/bin/sh
# Patchrun Pre-commit Integrity Hook
# Prevents committing code with integrity violations or spec cheats

echo "🔍 Running Patchrun Integrity Check..."
npx patchrun check

if [ $? -ne 0 ]; then
  echo "❌ Patchrun check failed! Commit blocked due to integrity/dependency violations."
  exit 1
fi

echo "✓ Patchrun check passed!"
exit 0
`;

export function generateGitPreCommitHook(projectRoot: string): { success: boolean; path: string; message: string } {
  const hookPath = join(projectRoot, ".git", "hooks", "pre-commit");

  try {
    if (!existsSync(join(projectRoot, ".git"))) {
      return {
        success: false,
        path: hookPath,
        message: "Not a git repository (.git folder not found).",
      };
    }

    writeFileSync(hookPath, PRE_COMMIT_HOOK_SCRIPT, "utf-8");
    chmodSync(hookPath, "755");

    return {
      success: true,
      path: hookPath,
      message: `Successfully installed Git pre-commit hook at ${hookPath}.`,
    };
  } catch (e) {
    return {
      success: false,
      path: hookPath,
      message: `Failed to install Git pre-commit hook: ${e}`,
    };
  }
}
