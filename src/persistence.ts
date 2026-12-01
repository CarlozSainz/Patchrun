import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import type { Finding } from './types.js';
import { createHash } from 'node:crypto';

/**
 * Handles the persistence of findings and verdicts.
 * Records human-in-the-loop (HITL) decisions.
 */
export class Persistence {
  private static readonly DATA_DIR = '.patchrun';

  /**
   * Ensures the .patchrun directory exists with restricted permissions.
   */
  static ensureDirectory() {
    const dir = path.resolve(process.cwd(), this.DATA_DIR);
    if (!fs.existsSync(dir)) {
      // Create with 700 permissions (rwx------)
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
    return dir;
  }

  /**
   * Generates a unique, safe filename for a finding.
   */
  private static getFilePath(finding: Finding): string {
    const safePath = finding.path.replace(/[^a-z0-9]/gi, '_');
    const hash = createHash('sha256').update(finding.path).digest('hex').slice(0, 16);
    return path.join(this.ensureDirectory(), `${finding.class}_${baseName(finding.path)}_${hash}.json`);
  }

  private static baseName(path: string) {
    const parts = path.split('/');
    return parts[parts.length - 1].split('.').pop() || 'file';
  }

  /**
   * Saves a verdict (waive/fix/ignore) for a specific finding.
   *
   * @param finding - The finding to record
   * @param action - The action taken ('fix', 'waive', 'ignore')
   * @param reason - The reason provided by the human (for waives)
   */
  static async saveDecision(finding: Finding, action: 'fix' | 'waive' | 'ignore', reason: string) {
    const file_path = this.getFilePath(finding);

    const data = {
      action,
      reason,
      timestamp: new Date().toISOString(),
      finding: finding
    };

    fs.writeFileSync(file_path, JSON.stringify(data, null, 2));
  }

  /**
   * Retrieves a decision for a specific finding if it exists.
   *
   * @param finding - The finding to check
   * @returns The saved decision, or null if none exists
   */
  static getDecision(finding: Finding) {
    const file_path = this.getFilePath(finding);

    if (!fs.existsSync(file_path)) {
      return null;
    }

    try {
      const content = fs.readFileSync(file_path, 'utf-8');
      const parsed = JSON.parse(content);

      // Basic validation of the returned object
      if (parsed.action && parsed.reason) {
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  }
}
