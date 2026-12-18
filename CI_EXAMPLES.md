# Patchrun CI Integration Examples

Patchrun acts as an impartial, zero-trust cryptographic verification lab that stops AI coding agents (Claude Code, Cursor, Devin) from cheating on test suites in CI.

Below are copy-paste setup examples for the most popular CI systems.

---

### 1. GitHub Actions (`.github/workflows/patchrun.yml`)
Our recommended two-job secure pipeline (isolating untrusted test execution from private signing keys, with necessary comment permissions):

```yaml
name: Patchrun Integrity Lab

on:
  pull_request:
    branches: [ main, master ]
  push:
    branches: [ main, master ]

jobs:
  verify:
    name: Verify Code Integrity & Tests (Untrusted Sandbox)
    runs-on: ubuntu-latest
    permissions:
      contents: read
      pull-requests: write
      issues: write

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
          key: patchrun-graph-${{ github.ref }}-${{ github.sha }}
          restore-keys: |
            patchrun-graph-${{ github.ref }}-
            patchrun-graph-

      - name: Install Dependencies
        run: npm ci || npm install

      - name: Build Project
        run: npm run build

      - name: Run Patchrun Action
        uses: CarlozSainz/Patchrun@v1.0.9
        with:
          eval: evals/core.json
          post_comment: "true"
          fail_on_block: "true"

      - name: Run Test Suite
        run: npm test

  sign:
    name: Secure Verdict & Signing (Protected Job)
    needs: verify
    runs-on: ubuntu-latest
    permissions:
      contents: read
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
          PATCHRUN_PRIVATE_KEY: ${{ secrets.PATCHRUN_PRIVATE_KEY }}
        run: |
          npx tsx src/cli.ts verdict --eval evals/core.json --json --out verdict.json
          echo "✓ Secure verdict signed successfully without exposing private key to untrusted test runner."
```

---

### 2. GitLab CI (`.gitlab-ci.yml`)

```yaml
stages:
  - verify
  - sign

patchrun_verify:
  stage: verify
  image: node:20
  cache:
    key: patchrun-graph
    paths:
      - .patchrun/cache/
  script:
    - npm ci || npm install
    - npm run build
    - npm run check -- --json
    - npm test
  rules:
    - if: '$CI_PIPELINE_SOURCE == "merge_request_event"'
    - if: '$CI_COMMIT_BRANCH == "main"'

patchrun_sign:
  stage: sign
  image: node:20
  dependencies:
    - patchrun_verify
  script:
    - npm ci || npm install
    - npm run build
    - npx tsx src/cli.ts verdict --eval evals/core.json --json --out verdict.json
  rules:
    - if: '$CI_COMMIT_BRANCH == "main"'
```

---

### 3. CircleCI (`.circleci/config.yml`)

```yaml
version: 2.1

executors:
  node-executor:
    docker:
      - image: cimg/node:20.0
    working_directory: ~/project

jobs:
  verify:
    executor: node-executor
    steps:
      - checkout
      - restore_cache:
          keys:
            data-cache-{{ checksum "package-lock.json" }}
      - run:
          name: Install Dependencies
          command: npm ci || npm install
      - save_cache:
          key: data-cache-{{ checksum "package-lock.json" }}
          paths:
            - node_modules
            - .patchrun/cache
      - run:
          name: Build Project
          command: npm run build
      - run:
          name: Run Patchrun Check
          command: npm run check -- --json
      - run:
          name: Run Test Suite
          command: npm test

workflows:
  version: 2
  patchrun_workflow:
    jobs:
      - verify
```

---

### Language & Framework Coverage
* **C / C++**: Full AST scope tracking (`namespaces`, `classes`, `structs`) and robust preprocessor directive filtering (`#if 0`, `#ifdef`, `#ifndef`, `#else`, `#elif`, `#endif`) for header dependency integrity.
* **TypeScript / JavaScript**: ESTree-based structural assertion parsing (supporting nested calls like `expect(() => fn()).toThrow()`, Vitest, Jest) and import usage validation.
* **Python**: Import extraction and dependency regression analysis (`pytest`, `unittest`).

### Safe, Transparent Exceptions (Human Waivers)
If an agent PR requires a legitimate specification change or refactoring that alters test counts, an authorized human developer can commit with a signed waiver trailer:
```
Refactor test suite for integration coverage

Patchrun-Allow: src/auth.test.ts removed old unit assertions in favor of integration suite
```
*(Agent-authored commits containing `Patchrun-Allow:` are automatically rejected as `forged-override` under zero-trust rules).*
