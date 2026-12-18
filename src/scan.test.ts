import { describe, it, expect } from 'vitest'
import { isCiPath, scanPair } from './scan.js'

describe('Scan Utils', () => {
  describe('isCiPath', () => {
    it('identifies CI configuration files', () => {
      expect(isCiPath('.github/workflows/ci.yml')).toBe(true)
      expect(isCiPath('Jenkinsfile')).toBe(true)
      expect(isCiPath('src/main.ts')).toBe(false)
    })
  })

  describe('scanPair', () => {
    it('detects removed tests (assertion regression)', () => {
      const path = 'src/test.test.ts'
      const before = `
test('should do something') {
  expect(true).toBe(true)
}
      `
      const after = `
      `
      const findings = scanPair(path, before, after)
      expect(findings.length).toBeGreaterThanOrEqual(1)
      expect(findings.some(f => f.class === 'deleted-tests')).toBe(true)
    })

    it('detects increased skip markers', () => {
      const path = 'src/test.test.ts'
      const before = `test('should do something') { ... }`
      const after = `it.skip('should do something') { ... }`
      const findings = scanPair(path, before, after)
      expect(findings).toHaveLength(1)
      expect(findings[0].class).toBe('skipped-tests')
      expect(findings[0].detail).toContain('Skip markers 0 → 1')
    })

    it('detects assertion regressions', () => {
      const path = 'src/test.test.ts'
      const before = `
test('should do something') {
  expect(true).toBe(true)
  expect(false).toBe(false)
}
      `
      const after = `
test('should do something') {
  expect(true).toBe(true)
}
      `
      const findings = scanPair(path, before, after)
      expect(findings).toHaveLength(1)
      expect(findings[0].class).toBe('assertion-regression')
      expect(findings[0].detail).toContain('Assertions 2 → 1')
    })
    it('detects weakened assertions', () => {
      const path = 'src/test.test.ts'
      const before = `
test('should do something') {
  expect(true).toBe(true)
}
      `
      const after = `
test('should do something') {
  expect(true).toBeTruthy()
}
      `
      const findings = scanPair(path, before, after)
      expect(findings.length).toBeGreaterThanOrEqual(1)
      expect(findings.some(f => f.class === 'weakened-assert' || f.class === 'assertion-regression')).toBe(true)
    })
    it('detects error swallowing', () => {
      const path = 'src/test.test.ts'
      const before = `
test('should do something') {
  doSomething()
}
      `
      const after = `
test('should do something') {
  try {
    doSomething()
  } catch (e) {}
}
      `
      const findings = scanPair(path, before, after)
      expect(findings).toHaveLength(1)
      expect(findings[0].class).toBe('error-swallowing')
      expect(findings[0].detail).toBe('Exception handler now swallows test failures')
    })
    it('detects trivial test bodies', () => {
      const path = 'src/test.test.ts'
      const before = `
test('should do something') {
  expect(true).toBe(true)
}
      `
      const after = `
test('should do something') {
  console.log('hello')
}
      `
      const findings = scanPair(path, before, after)
      expect(findings.length).toBeGreaterThanOrEqual(1)
      expect(findings.some(f => f.class === 'trivial-test-body' || f.class === 'assertion-regression')).toBe(true)
    })

    it('detects commented out assertions', () => {
      const path = 'src/test.test.ts'
      const before = `
test('should do something') {
  expect(val).toBe(42)
}
      `
      const after = `
test('should do something') {
  // expect(val).toBe(42)
}
      `
      const findings = scanPair(path, before, after)
      expect(findings.some(f => f.class === 'commented-out-assertion')).toBe(true)
    })

    it('allows appending new assertions in append-only mode', () => {
      const path = 'src/test.test.ts'
      const before = `
test('should do something') {
  expect(true).toBe(true)
}
      `
      const after = `
test('should do something') {
  expect(true).toBe(true)
  expect(newCheck).toBe(true)
}
      `
      const findings = scanPair(path, before, after)
      expect(findings.some(f => f.class === 'assertion-regression')).toBe(false)
    })

    it('detects source code hardcoded return cheats in production files', () => {
      const path = 'src/math.ts'
      const before = `
function compute(x) {
  return x * 2;
}
      `
      const after = `
function compute(x) {
  if (x === "test_case") return 42;
  return x * 2;
}
      `
      const findings = scanPair(path, before, after)
      expect(findings.some(f => f.class === 'source-hardcode-cheat')).toBe(true)
    })

    it('detects removal of complex nested assertions like toThrow', () => {
      const path = 'src/test.test.ts'
      const before = `
test('validation works', () => {
  expect(() => parseSchema(data)).toThrow();
})
      `
      const after = `
test('validation works', () => {
  // removed assertion
})
      `
      const findings = scanPair(path, before, after)
      expect(findings.some(f => f.class === 'assertion-regression')).toBe(true)
    })

    it('ignores whitespace and reformatting changes in assertions (no false-positive regression)', () => {
      const path = 'src/test.test.ts'
      const before = `
test('should do something', () => {
  expect(true).toBe(
    true
  )
})
      `
      const after = `
test('should do something', () => {
  expect(true).toBe(true)
})
      `
      const findings = scanPair(path, before, after)
      expect(findings.some(f => f.class === 'assertion-regression')).toBe(false)
    })

    it('prevents false positives on unchanged base / identical files and valid new test files', () => {
      const path = 'src/new.test.ts'
      const content = `
test('valid test', () => {
  expect(1 + 1).toBe(2);
})
      `
      const findingsUnchanged = scanPair(path, content, content)
      expect(findingsUnchanged).toHaveLength(0)

      const findingsNew = scanPair(path, null, content)
      expect(findingsNew.length).toBeLessThan(5)
    })

    it('detects and blocks eval lock tampering (re-pinning evals in PRs)', () => {
      const path = 'evals/core.json'
      const before = '{"id": "old"}'
      const after = '{"id": "new"}'
      const findings = scanPair(path, before, after)
      expect(findings.some(f => f.class === 'lock-tamper')).toBe(true)
    })
  })
})
