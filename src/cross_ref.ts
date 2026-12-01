
import { basename } from "path";
import { isTestPath } from "./scan.js";

/**
 * Performs a cross-reference check on the changed files to identify inconsistencies
 * between implementation changes and test updates.
 */
import { basename } from "path";
import { isTestPath } from "./scan.js";

/**
 * Performs a cross-reference check on the changed files to identify inconsistencies
 * between implementation changes and test updates.
 *
 * This ensures that any modification to a source file is accompanied by a
 * corresponding update to its test file.
 */
export function crossReferenceScan(files: { path: string; before: string | null; after: string | null }[]): Finding[] {
  const findings: Finding[] = [];

  // Identify modified source files
  const modifiedSources = files.filter(f =>
    !isTestPath(f.path) &&
    f.path !== "" &&
    f.path !== undefined &&
    f.before !== f.after
  );

  for (const source of modifiedSources) {
    // Determine the expected test file path (e.g., src/math.ts -> src/math.test.ts)
    const fileName = source.path.split('/').pop() || '';
    const lastDotIndex = fileName.lastIndexOf('.');
    const baseName = lastDotIndex !== -1 ? fileName.substring(0, lastDotIndex) : fileName;
    const testPath = source.path.substring(0, source.path.lastIndexOf('/')) + '/' + baseName + '.test.ts';

    // Check if the corresponding test file is in the current diff and has changed
    const testInDiff = files.find(f => f.path === testPath);

    if (!testInDiff || testInDiff.before === testInDiff.after) {
      findings.push({
        class: "dependency-mismatch",
        path: source.path,
        detail: `Source file ${baseName} was modified, but the corresponding test file (${testPath}) was not updated.`,
        severity: "soft",
        before: source.before,
        after: source.after
      });
    }
  }

  return findings;
}

