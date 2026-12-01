import { scanFileForDeps } from "./dep-scan.js";

const file = "hft_lob/src/test_regression.py";
const content = `import non_existent_module
`;

console.log(`Running scan on: ${file}`);

const results = scanFileForDeps(file, null, content);

console.log(`Found ${results.length} issues:`);
results.forEach((finding, i) => {
  console.log(`  [${i+1}] Class: ${finding.class}`);
  console.log(`      Detail: ${finding.detail}`);
  console.log(`      Path: ${finding.path}`);
});
