# Patchrun Dependency Analyzer

**AST-based dependency graph analysis for C++ codebases.** Detects when an agent changes code without updating dependents, or removes unused includes.

This extends Patchrun's core verification framework with **static dependency analysis** using TypeScript ESTree-inspired parsing strategies applied to C++ source files.

## Core Capabilities

- **AST-Based Include Extraction**: Uses regex-matching AST-like parsing to track `#include` dependencies
- **Dependency Graph Construction**: Builds complete include-graphs across a repository
- **Violation Detection**: Identifies:
  - Removed headers while other files still reference them
  - New orphans not used by anyone
  - Broken cross-file references
  - Unused includes in changed files

## How It Works

The analyzer treats C++ includes as a dependency relationship. When File A includes File B, we record an edge: A → B (B depends on A). We then scan code changes for:

1. **Import removals**: Headers removed that other files still import
2. **Orphan creation**: New headers not included by any file
3. **Broken exports**: Symbols changed but consumers not updated

### AST-Based Parsing Strategy

For C++ files, we use regex-based "AST-like" parsing:

```typescript
// Match #include directives at AST level
const includeRegex = /#\s*include\s*[<]([^>]+)>/gm;

for (const match of matches) {
  // Each match is an ImportNode equivalent in C++ context
  const fullInclude = match[0];
  const headerPath = match[1];
  
  // Create dependency edge
  graph.addEdge(headerPath);
}
```

While true AST parsing (like TypeScript's `@typescript-eslint/typescript-estree`) would parse the structure hierarchically, C++ doesn't have native AST nodes. We use a hybrid approach: **AST-like string matching** that treats includes as structural units with position tracking.

## Installation

```bash
# Install Patchrun dependency analyzer
npm install patchrun

# Use tsx to run the analyzer
npx tsx src/dep-cli.ts --mode check

# Build TypeScript types
npm run build
```

Requires Node 20+.

## CLI Usage

```bash
# Full analysis mode (default)
patchrun dep-analyzer check

# Scan specific files for dependency issues
patchrun dep-analyzer scan src/main.cpp hft_lob.hpp

# Build a complete dependency graph
patchrun dep-analyzer graph --deps deps.json

# Compare two file versions
patchrun dep-analyzer diff old-version new-version

# Analyze entire project
patchrun dep-analyzer check --mode=check --files=src/*.cpp
```

## Analysis Modes

| Mode | Description | Use Case |
|------|-------------|----------|
| `scan` | Scan single files for issues | Quick checks on changed files |
| `graph` | Build complete dependency graph | Before major refactor to track edges |
| `diff` | Compare two file versions | After agent PR, detect broken deps |
| `check` | Full project analysis | Continuous CI integration |

## Demonstration with HFT Codebase

Run on the actual HFT source files:

```bash
# Analyze hft_lob/src/ for dependencies
npx tsx src/dep-cli.ts --mode check --files=hft_lob/src/*.cpp
```

Expected output includes:

- All `#include` directives tracked per file
- Any unused headers detected (via simple usage pattern matching)
- Cross-file dependency warnings if any broken references exist

### Example: Analyzing server.cpp

File structure:
```cpp
#include "httplib.h"   // HTTP server library
#include "lob.hpp"     // Order book logic
#include "spsc_queue.hpp"  // Synchronization primitive
#include "thread_manager.hpp"  // Thread management
#include "network_packets.hpp"  // Network protocols
```

The analyzer extracts these as dependency edges:
- `server.cpp` → `httplib.h` (HEADER_INCLUDE)
- `server.cpp` → `lob.hpp` (HEADER_INCLUDE)
- `server.cpp` → `spsc_queue.hpp` (HEADER_INCLUDE)
- etc.

If `network_packets.hpp` is later removed without updating server.cpp, we flag:
```json
{
  "class": "header_removed_import",
  "severity": "hard",
  "detail": "Removed include: network_packets.hpp"
}
```

## Output Format

```json
{
  "schema": "patchrun.dep-analyzer/v1",
  "status": {
    "hasViolations": true,
    "severityLevel": "high",
    "summary": "Found 2 potential dependency issues"
  },
  "findings": [
    {
      "class": "unused_header",
      "path": "hft_lob/src/network_packets.hpp",
      "detail": "Include #include <network_packets.hpp> appears unused",
      "severity": "soft"
    }
  ],
  "recommendations": [
    "Review hft_lob/src/network_packets.hpp for necessity"
  ]
}
```

## Integration with Patchrun Verdict System

The dependency analyzer integrates seamlessly with the existing verdict system:

```yaml
# GitHub Action workflow
- name: Dependency Check
  uses: patchrun/deps-analyzer@v1
  with:
    base: main
    mode: check
    deps_files: |
      hft_lob/src/main.cpp
      hft_lob/src/server.cpp

- name: Combined Verdict
  if: steps.dep.outputs.hasViolations == 'true'
  shell: bash
  run: echo "Dependency violations detected - PR blocked"
```

Full integration allows blocking a merge when:
1. Agent code changes break build dependencies
2. Headers removed without updating consumers
3. New orphaned includes added unnecessarily

## Technical Architecture

### Core Modules

- `dep-types.ts`: Data models and AST node definitions
- `dep-scan.ts`: Regex-based extraction logic, violation detection
- `dep-verdict.ts`: Severity computation and verdict generation
- `dep-cli.ts`: CLI interface for all modes
- `demo-dep-analyzer.ts`: Full demonstration script

### File Extensions Handled

- `.cpp`, `.hpp` - C++ source files
- `.h` - C++ header-only files

### AST Node Types (Mapped from C++)

| C++ Pattern | ESTree Equivalent | Notes |
|-------------|-------------------|-------|
| `#include <file>` | ImportDeclaration | No native equivalent in ESTree |
| `typedef X Y` | Identifier | Maps to type name reference |
| `struct S {...}` | ObjectExpression | C++ struct becomes object literal |

## Security Considerations

The dependency analyzer helps prevent:

- **Broken builds**: Removing headers without updating all consumers
- **Orphaned code**: Adding files not included anywhere
- **Unexpected circular dependencies**: Detecting new cycles introduced

## License

MIT - Same as Patchrun core.
