const { scanFileForDeps } = require('./dep-scan.js'); // This won't work because it's TS

// I'll have to rewrite the script in JS for now to verify logic if TS tools are failing
const path = "test.cpp";
const before = `
#include "lob.hpp"
#include "network_packets.hpp"
`;
const after = `
#include "lob.hpp"
`;

console.log("Running test: Removed Header");
const findings = scanFileForDeps(path, before, after);
console.log(findings);
