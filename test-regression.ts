import { analyzeFileVerdict } from "./dep-verdict.js";
import { scanFileForDeps, checkImpactedFiles } from "./dep-scan.js";

const before = `
#include "Source.h"
#include "Other.h"
`;
const after = `
#include "Source.h"
// Removed Other.h
`;

// Mock a graph where main.cpp depends on Other.h
const mockGraph = {
  nodes: new Map([
    ["main.cpp", new Set(["Source.h", "Other.h"])],
    ["Source.h", new Set()],
    ["Other.h", new Set()]
  ]),
  edges: [
    { from: "main.cpp", to: "Source.h", kind: "header_include", symbol: "Source.h" },
    { from: "main.cpp", to: "Other.h", kind: "header_include", symbol: "Other.h" }
  ],
  version: "1.0.0"
};

console.log("Running analysis...");
const verdict = analyzeFileVerdict("main.cpp", before, after, mockGraph);
console.log(verdict.summary);
if (verdict.hasViolations) {
  verdict.violations.forEach(v => {
    console.log(` - [${v.severity}] ${v.detail}`);
  });
}
