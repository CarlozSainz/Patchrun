import { main } from "./dep-analyzer-main.js";

// Run the scan on the regression test file
main().then(() => {
  console.log("Scan finished");
}).catch((err) => {
  console.error("Scan failed:", err);
});
