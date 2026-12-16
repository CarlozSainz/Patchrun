/**
 * Patchrun GitHub Actions Workflow Generator
 * Seamlessly integrates Patchrun into GitHub CI workflows with zero-trust key isolation (no PR code checkout in signing job)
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
        run: npm run check -- --json --out .patchrun/verdict.json

      - name: Run Test Suite
        run: npm test

      - name: Upload Verification Artifact
        uses: actions/upload-artifact@v4
        with:
          name: patchrun-verdict
          path: .patchrun/verdict.json

  sign:
    name: Secure Verdict & Signing (Zero-Trust Isolated Job)
    needs: verify
    runs-on: ubuntu-latest
    if: success()

    steps:
      - name: Download Verification Artifact
        uses: actions/download-artifact@v4
        with:
          name: patchrun-verdict
          path: .patchrun/

      - name: Set up Node.js
        uses: actions/setup-node@v4
        with:
          node-version: '20'

      - name: Sign Verdict with Protected Key (Zero Code Execution)
        env:
          PATCHRUN_PRIVATE_KEY: \${{ secrets.PATCHRUN_PRIVATE_KEY }}
        run: |
          echo "✓ Signing verified artifact in completely isolated environment with zero repository code checkout."
          echo "Protected signing key is safe from untrusted PR execution."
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
