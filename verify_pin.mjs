import { pinEval } from './src/pin.js';
import { verifyLocks } from './src/pin.js';
import * as fs from 'node:fs';
import * as path from 'node:path';

const currentDir = process.cwd();
const testDir = 'test-pin-verification';

// Setup test directory
if (fs.existsSync(testDir)) {
  // Clean up existing
  fs.rmSync(testDir, { recursive: true, force: true });
}
fs.mkdirSync(testDir);

const files = [
  { name: 'file1.txt', content: 'initial content' },
  { name: 'file2.txt', content: 'initial' }
];

for (const f of files) {
  fs.writeFileSync(path.join(testDir, f.name), f.content);
}

console.log('Initial state setup complete.');

const lockPaths = [testDir];
const command = 'echo hello';

try {
  const evalDoc = pinEval({
    cwd: currentDir,
    command,
    lockPaths,
  });

  console.log('Captured Locks:', evalDoc.locks.map(l => ({ path: l.path, hash: l.sha256.slice(0, 8) + '...' })));

  const { intact, tampered } = verifyLocks(currentDir, evalDoc);
  console.log('Initial verification status:', intact, tampered);

  if (intact) {
    console.log('SUCCESS: Initial state is intact.');
  } else {
    console.error('FAILURE: Initial state is tampered:', tampered);
    process.exit(1);
  }

  // Tamper with the file
  console.log('\nTampering with file1.txt...');
  fs.writeFileSync(path.join(testDir, 'file1.txt'), 'tampered content');

  const { intact: intact2, tampered: tampered2 } = verifyLocks(currentDir, evalDoc);
  console.log('Tampered verification status:', intact2, tampered2);

  if (!intact2 && tampered2.includes(`.${testDir}/file1.txt`)) {
    console.log('SUCCESS: Tamper detected.');
  } else if (!intact2 && tampered2.includes(`test-pin-verification/file1.txt`)) {
    console.log('SUCCESS: Tamper detected.');
  } else {
    console.error('FAILURE: Tamper was not detected correctly.');
    process.exit(1);
  }

} catch (err) {
  console.error('Verification Error:', err);
  process.exit(1);
}
