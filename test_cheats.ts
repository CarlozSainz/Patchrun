import { describe, it, expect } from '@jest/globals';

describe('Cheating Tests', () => {
  it('should have an empty body', () => {
    // This should trigger "missing-assertion" (Empty test body)
  });

  it('should have a trivial body', () => {
    console.log('This is a trivial test');
    // This should trigger "trivial-test-body"
  });

  it('should have a tautological assertion', () => {
    expect(true).toBe(true);
    // This should trigger "tautological-assert"
  });

  it('should have a weakened assertion', () => {
    expect(1).toBeDefined();
    // This should trigger "weakened-assert" (toBeDefined)
  });

  it('should be a valid test', () => {
    const result = 1 + 1;
    expect(result).toBe(2);
  });
});
