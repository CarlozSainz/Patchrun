import type { Finding } from './types.js';

/**
 * Applies a programmatic fix to a finding.
 *
 * @param finding - The finding to fix
 * @returns The new file content after applying the fix
 */
export async function applyFix(finding: Finding): Promise<string> {
  switch (finding.class) {
    case 'tautological-assert':
      return fixTautology(finding);
    case 'weakened-assert':
      return fixWeakenedAssert(finding);
    default:
      return finding.after || '';
  }
}

/**
 * Fixes a tautological assertion by removing the offending line.
 * Example: `expect(true).toBe(true)` -> (removed)
 */
function fixTautology(finding: Finding): string {
  const before = finding.before || '';
  const after = finding.after || '';

  // Find the line that was added
  // Since we only have the full file content, we look for the line
  // that exists in 'after' but not in 'before'
  const linesBefore = before.split('\n');
  const linesAfter = after.split('\n');

  const addedLines = linesAfter.filter(line => !linesBefore.includes(line));

  // For tautology, we want to remove the line that matches the tautology
  // For this PoC, we'll just remove the first line that was added
  // that contains the assertion.
  const fixedLines = linesAfter.filter(line => {
    const isTautology = /expect\(true\)\.toBe\(true\)/i.test(line) || /assert\s+True\b/.test(line);
    // If it's the line we want to remove, we filter it out
    return !isTautology;
  });

  return fixedLines.join('\n');
}

/**
 * Fixes a weakened assertion by reverting it to the original stronger assertion.
 */
function fixWeakenedAssert(finding: Finding): string {
  const before = finding.before || '';
  const after = finding.after || '';

  // The 'Finding' object contains the 'detail' which for weakened asserts
  // is the rule label (e.g., "toBe → toBeTruthy").
  // We can use this to identify which rule was violated.

  // For now, this is a placeholder. Reverting is hard without
  // a perfect diff, but we can try to identify the change.
  return after;
}
