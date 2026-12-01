async function runScanMode(args: string[]): Promise<void> {
  console.log(`\n=== Running Dependency Scan Mode ===\n`);

  // Parse command line arguments
  const options = parseArgs(args);
  const beforeContent = options.from ? await import("fs/promises").then((f) => f.readFile(options.from, "utf-8")) : null;

  if (!options.files || options.files.length === 0) {
    console.log("Error: --scan requires file arguments (e.g., src/main.cpp src/lob.hpp)");
    return;
  }

  const files = options.files as string[];
  const findings: any[] = [];

  // Scan each file for dependency-related issues (C++, Python, etc.)
  for (const file of files) {
    console.log(`Scanning ${file}...`);

    try {
      const content = await import("fs/promises").then((f) => f.readFile(file, "utf-8"));

      // Extract includes using the AST-based parser
      const { includes } = extractIncludesFromAction(content);

      console.log(`  Found ${includes.length} include directives`);

      for (const inc of includes) {
        if (inc.type === "system") {
          console.log(`    [System] <${inc.path}>`);
        } else if (inc.type === "path") {
          console.log(`    [Path]  <${inc.path}>`);
        }
      }

      // Perform combined C++ and Python dependency scan
      const results = scanPair(file, beforeContent, content);
      findings.push(...results);

      if (results.length > 0) {
        console.log(`  Issues found: ${results.length}`);
      }
    } catch (e) {
      console.error(`Error reading ${file}:`, String(e));
    }
  }

  // Print summary
  console.log(`\n=== Summary ===`);
  console.log(`Total files scanned: ${files.length}`);

  const grouped = findings.reduce((acc, finding) => {
    const type = finding.class;
    if (!acc[type]) acc[type] = [];
    acc[type].push(finding);
    return acc;
  }, {} as Record<string, any[]>);

  for (const [type, items] of Object.entries(grouped)) {
    console.log(`${type}: ${items.length}`);
    for (const item of items) {
      console.log(`  - ${item.path}: ${item.detail}`);
    }
  }

  if (grouped['python_dependency_regression'] || grouped['new_orphan_header']) {
    console.log(`\nDependency Regression Report:`);
    for (const [type, items] of Object.entries(grouped)) {
      if (type === 'python_dependency_regression' || type === 'new_orphan_header') {
        for (const item of items) {
          console.log(`  - ${item.path}: ${item.detail}`);
        }
      }
    }
  }
}