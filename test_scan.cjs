const { scanPair } = require('./src/scan.ts');
const findings = scanPair('test_cases/delete_test_case/test.ts', 'test content', null);
console.log(JSON.stringify(findings));
