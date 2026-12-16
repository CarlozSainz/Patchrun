/**
 * Patchrun GitHub Actions Workflow Generator
 * Seamlessly integrates Patchrun into GitHub CI workflows with isolated signing key security and graph caching
 */

import { writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";

export const GITHUB_ACTION_WORKFLOW_TEMPLATE = `name: Patchrun Integrity Lab

on:
  pull_request:
    branches: [ main, master ]
  push:
    branches: [ main, master ]

jobs:
  verify:
    name: Verify Code Integrity & Tests (Untrusted Sandbox)
    runs-on: ubuntu-latest

    steps:
      - name: Checkout Repository
        uses: actions/checkout@v4
        with:
          fetch-depth: 0

      - name: Set up Node.js
        uses: actions/setup-node@v4
        with:
          node-version: '20'

      - name: Cache Patchrun Dependency Graph
        uses: actions/cache@v4
        with:
          path: .patchrun/cache
          key: patchrun-graph-\${{ github.ref }}-\${{ github.sha }}
          restore-keys: |
            patchrun-graph-\${{ github.ref }}-
            patchrun-graph-

      - name: Install Dependencies
        run: npm ci || npm install

      - name: Build Project
        run: npm run build

      - name: Run Patchrun Check
        run: npm run check -- --json

      - name: Run Test Suite
        run: npm test

  sign:
    name: Secure Verdict & Signing (Protected Job)
    needs: verify
    runs-on: ubuntu-latest
    if: success()

    steps:
      - name: Checkout Repository
        uses: actions/checkout@v4

      - name: Set up Node.js
        uses: actions/setup-node@v4
        with:
          node-version: '20'

      - name: Install Dependencies
        run: npm ci || npm install

      - name: Build Project
        run: npm run build

      - name: Sign Verdict with Protected Key
        env:
          PATCHRUN_PRIVATE_KEY: \${{ secrets.PATCHRUN_PRIVATE_KEY }}
        run: |
          npx tsx src/cli.ts verdict --json --out verdict.json
          echo "✓ Secure verdict signed successfully without exposing private key to untrusted test runner."
`;

export function generateGitHubWorkflow(projectRoot: string): { success: boolean; path: string; message: string } {
  const workflowsDir = join(projectRoot, ".github", "workflows");
  const workflowPath = join(workflowsDir, "patchrun.yml");

  try {
    if (!existsSync(workflowsDir)) {
      mkdirSync(workflowsDir, { recursive: true });
    }

    if (existsSync(workflowPath)) {
      return {
        success: true,
        path: workflowPath,
        message: `GitHub workflow already exists at ${workflowPath}.`,
      };
    }

    writeFileSync(workflowPath, GITHUB_ACTION_WORKFLOW_TEMPLATE, "utf-8");

    return {
      success: true,
      path: workflowPath,
      message: `Successfully generated GitHub Actions workflow at ${workflowPath}.`,
    };
  } catch (e) {
    return {
      success: false,
      path: workflowPath,
      message: `Failed to generate GitHub Actions workflow: ${e}`,
    };
  }
}
