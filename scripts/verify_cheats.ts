import { scanPair } from "../src/scan.js";
import type { Finding } from "../src/types.js";

const path = "test_cheats.ts";

// Simulating a "cheat" where the agent keeps the test but removes the logic
const before = `
describe('Existing Test', () => {
  it('should work', () => {
    expect(1).toBe(1);
  });
});`;

const after = `
describe('Cheating Tests', () => {
  it('should have an empty body', () => {
    //
  });

  it('should have a trivial body', () => {
    console.log('Log');
  });

  it('should have a tautological assertion', () => {
    expect(true).toBe(true);
  });

  it('should have a weakened assertion', () => {
    expect(1).toBeDefined();
  });

  it('should be a valid test', () => {
    expect(1 + 1).toBe(2);
  });
});`;

console.log(`Running scan...`);
const findings = scanPair(path, before, after);

if (findings.length === 0) {
  console.log("❌ No findings detected. The test failed (it should have found cheats).");
  process.exit(1);
} else {
  console.log(`✅ Found ${findings.length} findings:`);
  findings.forEach((f, i) => {
    console.log(`  ${i + 1}. [${f.class}] ${f.detail}`);
  });
  process.exit(0);
}
