import * as readline from 'readline';
import type { Finding } from './types.js';
import { applyFix } from './fixer.js';

/**
 * Displays a finding to the user and asks for an action.
 *
 * @param finding - The finding to review
 * @param onAction - Callback function called when the user selects an action
 */
export async function reviewFinding(
  finding: Finding,
  onAction: (action: 'fix' | 'waive' | 'ignore') => Promise<void>
): Promise<void> {
  console.log(`\n--- Reviewing Finding: ${finding.class} ---`);
  console.log(`Location: ${finding.path}`);
  console.log(`Detail: ${finding.detail}`);
  console.log('');

  if (finding.before) {
    console.log('Before:');
    console.log(`\n${finding.before}`);
  }

  if (finding.after) {
    console.log('After:');
    console.log(`\n${finding.after}`);
  }

  console.log('\n---------------------------');

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  return new Promise((resolve) => {
    const ask = () => {
      rl.question('Select an action (fix, waive, ignore): ', (answer) => {
        const action = answer.toLowerCase() as 'fix' | 'waive' | 'ignore';
        if (action === 'fix') {
          rl.close();
          try {
            const fixed = await applyFix(finding);
            console.log('\nApplied Fix:');
            console.log(`\n${fixed}`);
            console.log('');
            onAction('fix').then(() => resolve());
          } catch (err) {
            console.error('Failed to apply fix:', err);
            resolve();
          }
        } else if (action === 'waive') {
          rl.close();
          console.log('\nPlease provide a reason for waiving this finding:');
          rl.question('', (reason) => {
            console.log(`Reason recorded: ${reason}`);
            onAction('waive').then(() => resolve());
          });
        } else if (action === 'ignore') {
          rl.close();
          console.log('Finding ignored.');
          onAction('ignore').then(() => resolve());
        } else {
          console.log('Invalid option. Please choose: fix, waive, or ignore.');
          ask();
        }
      });
    };

    ask();
  });
}
