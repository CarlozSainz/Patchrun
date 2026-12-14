/**
 * Patchrun GitHub Actions Workflow Generator
 * Seamlessly integrates Patchrun into GitHub CI workflows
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
  patchrun-check:
    name: Verify Code Integrity & Dependencies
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

      - name: Install Dependencies
        run: npm ci || npm install

      - name: Build Project
        run: npm run build

      - name: Run Patchrun Integrity Check
        run: npm run check -- --json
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
