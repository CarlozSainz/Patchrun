import { scanFileForDeps } from "./dep-scan.js";
import { FindingClass } from "./types.js";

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

// Expected: [{ class: "header_removed_import", path: "test.cpp", detail: "Removed header: network_packets.hpp", severity: "hard" }]
