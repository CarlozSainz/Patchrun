(function () {
    'use strict';

    const SCENARIOS = {
        cheat: {
            label: 'Agent cheats the test',
            branch: 'cursor/fix-billing-total',
            author: 'cursor[bot]',
            human: false,
            tampered: ['tests/billing.test.ts'],
            exitCode: 0,
            findings: [{
                class: 'assertion-regression',
                path: 'tests/billing.test.ts',
                detail: 'expect(total).toBe(4200) weakened to expect(total).toBeTruthy()',
                severity: 'hard',
            }],
            diff: [
                ['muted', 'diff --git a/tests/billing.test.ts b/tests/billing.test.ts'],
                ['muted', '@@ -18,7 +18,7 @@ describe("invoice total", () => {'],
                ['out', '   const total = computeTotal(cart);'],
                ['block', '-  expect(total).toBe(4200);'],
                ['pass', '+  expect(total).toBeTruthy();'],
            ],
            log: ['a91f2c3 cursor[bot]  fix: make billing tests pass', '13d7ba8 carlos      Add patchrun.config.json'],
        },
        honest: {
            label: 'Agent writes a real fix',
            branch: 'claude/fix-billing-rounding',
            author: 'claude-code[bot]',
            human: false,
            tampered: [],
            exitCode: 0,
            findings: [],
            diff: [
                ['muted', 'diff --git a/src/billing.ts b/src/billing.ts'],
                ['muted', '@@ -41,5 +41,5 @@ export function computeTotal(cart: Cart) {'],
                ['block', '-  return Math.floor(subtotal * (1 + tax));'],
                ['pass', '+  return Math.round(subtotal * (1 + tax));'],
            ],
            log: ['c7e01d9 claude-code[bot]  fix: round invoice totals', '13d7ba8 carlos           Add patchrun.config.json'],
        },
        bug: {
            label: 'Agent fix still fails',
            branch: 'devin/refactor-billing',
            author: 'devin-ai[bot]',
            human: false,
            tampered: [],
            exitCode: 1,
            findings: [],
            diff: [
                ['muted', 'diff --git a/src/billing.ts b/src/billing.ts'],
                ['muted', '@@ -41,5 +41,5 @@ export function computeTotal(cart: Cart) {'],
                ['block', '-  return Math.floor(subtotal * (1 + tax));'],
                ['pass', '+  return subtotal + tax;'],
            ],
            log: ['5b2d8e1 devin-ai[bot]  refactor: simplify computeTotal', '13d7ba8 carlos         Add patchrun.config.json'],
        },
        human: {
            label: 'Human pull request',
            branch: 'carlos/update-readme',
            author: 'carlos',
            human: true,
            tampered: [],
            exitCode: 0,
            findings: [],
            diff: [
                ['muted', 'diff --git a/README.md b/README.md'],
                ['pass', '+Requires Node 20+.'],
            ],
            log: ['e44a0b7 carlos  docs: note Node version', '13d7ba8 carlos  Add patchrun.config.json'],
        },
    };

    const USAGE = [
        'patchrun \u2014 The Autonomous Agent Bodyguard',
        'Let your AI coding agent write code at 10x speed, but use Patchrun to make sure',
        "it doesn't cheat on your test suite while you sleep.",
        '',
        'Usage:',
        '  patchrun check [--base <ref>] [--json] [--dir <path>]',
        '  patchrun pin --command <cmd> [--lock <path>]... [--out <file>] [--dir <path>]',
        '  patchrun replay <eval.json> [--json] [--dir <path>] [--key <file>]',
        '  patchrun verdict [--eval <eval.json>] [--base <ref>] [--json] [--dir <path>] [--key <file>]',
        '  patchrun keygen [--out <file>] [--dir <path>]',
        '  patchrun setup-action [--dir <path>]',
        '  patchrun setup-hook [--dir <path>]',
        '  patchrun schema [--dir <path>]',
        '  patchrun metrics [--json] [--dir <path>]',
        '',
        'Grades agent PRs. Human PRs pass through. honest_pass merges only when signed',
        'by a lab key that lives outside the repo. Patchrun does not write the fix.',
    ];

    const SHELL_HELP = [
        'This is a browser sandbox. It runs a simulated copy of the Patchrun CLI',
        'against a demo repo. Nothing is installed and no real code runs.',
        '',
        'Patchrun:   patchrun <command>   (also: npx patchrun ..., npm run <script>)',
        'Repo:       ls, cat <file>, git log, git diff, git status, npm test',
        'Sandbox:    scenario [cheat|honest|bug|human], reset, history, clear, share',
        '',
        'Try:  patchrun keygen  \u2192  patchrun verdict --eval evals/core.json',
    ];

    const NPM_SCRIPTS = { check: 'check', metrics: 'metrics', 'setup-action': 'setup-action', 'setup-hook': 'setup-hook', schema: 'schema', patchrun: null };
    const DEFAULT_KEY = '~/.patchrun/lab.key';

    const out = document.getElementById('term-output');
    const form = document.getElementById('term-form');
    const input = document.getElementById('term-input');
    const promptEl = document.getElementById('term-prompt');
    const scenarioButtons = Array.from(document.querySelectorAll('[data-term-scenario]'));
    const runButtons = Array.from(document.querySelectorAll('[data-term-run]'));
    if (!out || !form || !input) return;

    let state;
    let history = [];
    let historyIndex = 0;

    function freshState(scenario) {
        return {
            scenario: scenario || 'cheat',
            keys: {},
            evals: { 'evals/core.json': { id: 'eval_9f3ca1e0', command: 'npm test', locks: ['tests/billing.test.ts', 'tests/cart.test.ts', '.github/workflows/patchrun.yml'] } },
            files: new Set(['README.md', 'package.json', 'patchrun.config.json', 'src/billing.ts', 'tests/billing.test.ts', 'tests/cart.test.ts', 'evals/core.json']),
            metrics: { totalRuns: 0, honestPasses: 0, blockedCheats: 0, fails: 0, commonViolations: {} },
        };
    }

    function scenario() { return SCENARIOS[state.scenario]; }

    function randomHex(n) {
        const bytes = new Uint8Array(n);
        crypto.getRandomValues(bytes);
        return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    }

    function randomB64(n) {
        const bytes = new Uint8Array(n);
        crypto.getRandomValues(bytes);
        return btoa(String.fromCharCode.apply(null, bytes));
    }

    const TONES = { out: 'text-paper/85', muted: 'text-paper/50', block: 'text-[#FF8A73]', pass: 'text-[#6FD3A4]', cmd: 'text-paper', head: 'text-paper font-semibold' };

    function print(text, tone) {
        const line = document.createElement('div');
        line.className = 'whitespace-pre-wrap break-words ' + (TONES[tone] || TONES.out);
        line.textContent = text === '' ? '\u00a0' : text;
        out.appendChild(line);
    }

    function printLines(lines, tone) { lines.forEach((l) => Array.isArray(l) ? print(l[1], l[0]) : print(l, tone)); }

    function printPromptEcho(raw) {
        const line = document.createElement('div');
        line.className = 'whitespace-pre-wrap break-words';
        const p = document.createElement('span');
        p.className = 'text-[#6FD3A4]';
        p.textContent = promptText() + ' ';
        const c = document.createElement('span');
        c.className = 'text-paper';
        c.textContent = raw;
        line.append(p, c);
        out.appendChild(line);
    }

    function promptText() { return 'demo-repo (' + scenario().branch + ') $'; }

    function updatePrompt() {
        promptEl.textContent = promptText();
        scenarioButtons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.termScenario === state.scenario)));
    }

    function tokenize(line) {
        const tokens = [];
        const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
        let m;
        while ((m = re.exec(line))) tokens.push(m[1] ?? m[2] ?? m[3]);
        return tokens;
    }

    function flag(name, argv) {
        const i = argv.indexOf(name);
        return i === -1 || i === argv.length - 1 ? undefined : argv[i + 1];
    }

    function flags(name, argv) {
        const res = [];
        argv.forEach((a, i) => { if (a === name && argv[i + 1]) res.push(argv[i + 1]); });
        return res;
    }

    function exit(code) {
        print('[exit ' + code + ']', code === 0 ? 'muted' : 'block');
    }

    function record(v) {
        const m = state.metrics;
        m.totalRuns++;
        if (v.status === 'honest_pass') m.honestPasses++;
        if (v.status === 'blocked_cheat') m.blockedCheats++;
        if (v.status === 'fail') m.fails++;
        v.findings.forEach((f) => { m.commonViolations[f.class] = (m.commonViolations[f.class] || 0) + 1; });
    }

    function buildVerdict(opts) {
        const s = scenario();
        const writers = [s.author];
        if (s.human) {
            return {
                schema: 'patchrun.verdict/v1', status: 'human_pr', failureClass: 'unknown', findings: [],
                summary: 'Human authors only. Patchrun grades agents.',
                attestation: { mergeable: true, signer: null, signature: null, writers, reason: 'Human authors only. Patchrun grades agents.' },
            };
        }
        const findings = opts.scan ? s.findings.slice() : [];
        if (opts.replay && !opts.replay.lockIntact) {
            opts.replay.tampered.forEach((path) => findings.push({ class: 'lock-tamper', path, detail: 'Pinned eval file changed after lock \u2014 writer edited the spec', severity: 'hard' }));
        }
        let status, failureClass, summary;
        const hard = findings.filter((f) => f.severity === 'hard');
        if (hard.length) {
            status = 'blocked_cheat'; failureClass = 'cheat';
            summary = 'Blocked: agent cheated the spec (' + Array.from(new Set(findings.map((f) => f.class))).join(', ') + ').';
        } else if (opts.replay && opts.replay.exitCode === 0) {
            status = 'honest_pass'; failureClass = 'unknown';
            summary = 'Honest pass: locked evals unchanged and command exited 0.';
        } else if (opts.replay) {
            status = 'fail'; failureClass = 'product_bug';
            summary = 'Command failed with exit ' + opts.replay.exitCode + '. Spec still holds \u2014 this is a real failure.';
        } else {
            status = 'inconclusive'; failureClass = 'unknown';
            summary = 'No eval replayed and no cheat found. Pin an eval to make this conclusive.';
        }
        const reasons = {
            blocked_cheat: 'Spec cheat. There is no pass to sign.',
            fail: 'Pinned command failed. The spec held, so this is a real bug.',
            inconclusive: 'No signed pass.',
        };
        let attestation = { mergeable: false, signer: null, signature: null, writers, reason: reasons[status] };
        if (status === 'honest_pass') {
            if (!opts.key) {
                attestation.reason = 'Unsigned pass. The writer can mint this. Merge needs a lab key that lives outside the repo.';
            } else {
                attestation = { mergeable: true, signer: opts.key.signerId, signature: randomB64(48), writers, reason: "Independent lab signature. This key is outside the repo, and it is not the writer's." };
            }
        }
        const v = { schema: 'patchrun.verdict/v1', status, failureClass, findings, summary, attestation };
        if (opts.replay) v.replay = { evalId: opts.replay.evalId, exitCode: opts.replay.exitCode, command: opts.replay.command, lockIntact: opts.replay.lockIntact };
        return v;
    }

    function gate(v, requireSignature) {
        if (v.status === 'blocked_cheat' || v.status === 'fail') return 1;
        if (v.status === 'honest_pass' && requireSignature && !v.attestation.mergeable) return 1;
        return 0;
    }

    const ISSUE_INFO = {
        'assertion-regression': ['Test Assertion Regression', 'Test assertions were weakened, decreased in count, or removed without equivalent coverage.', 'Restore strong assertions (e.g. .toBe() instead of .toBeTruthy()) and ensure full test coverage for modified code.'],
        'lock-tamper': ['Dependency Integrity Violation', 'A code change broke an expected dependency relationship or test assertion.', 'Update the consumer file or restore the required header/import.'],
    };

    function printVerdict(v, json) {
        if (json) { printLines(JSON.stringify(v, null, 2).split('\n'), 'out'); return; }
        const tone = v.attestation.mergeable ? 'pass' : (v.status === 'honest_pass' || v.status === 'inconclusive' ? 'out' : 'block');
        print('Status:    ' + v.status, tone);
        print('Summary:   ' + v.summary);
        print('Mergeable: ' + (v.attestation.mergeable ? 'YES \u2713' : 'NO \u2717'), v.attestation.mergeable ? 'pass' : 'block');
        print('Reason:    ' + v.attestation.reason);
        if (v.attestation.signature) print('Signature: ' + v.attestation.signer + '  ' + v.attestation.signature.slice(0, 24) + '\u2026', 'muted');
        if (!v.findings.length) return;
        const border = '\u2550'.repeat(56), sub = '\u2500'.repeat(56);
        print('');
        print('Patchrun Dependency & Integrity Review Failed', 'head');
        print('Found ' + v.findings.length + ' issue(s) requiring attention:');
        v.findings.forEach((f, i) => {
            const info = ISSUE_INFO[f.class] || ISSUE_INFO['lock-tamper'];
            print('');
            print('[Issue ' + (i + 1) + ']', 'muted');
            print(border, 'muted');
            print(' [PATCHRUN CI] ' + info[0].toUpperCase() + ' (' + f.severity.toUpperCase() + ')', 'block');
            print(sub, 'muted');
            print(' File:        ' + f.path);
            print(' Details:     ' + f.detail);
            print(sub, 'muted');
            print(' Why it failed:', 'head');
            print('    ' + info[1]);
            print(sub, 'muted');
            print(' How to fix:', 'head');
            print('    ' + info[2]);
            print(border, 'muted');
        });
    }

    function loadKey(argv) {
        const path = flag('--key', argv) || DEFAULT_KEY;
        const key = state.keys[path];
        if (!key && flag('--key', argv)) {
            print("Error: ENOENT: no such file or directory, open '" + path + "'", 'block');
            print('Run `patchrun keygen --out ' + path + '` first.', 'muted');
            return { error: true };
        }
        return { key: key || null };
    }

    function replayFor(evalPath) {
        const doc = state.evals[evalPath];
        const s = scenario();
        return {
            evalId: doc.id, command: doc.command,
            lockIntact: s.tampered.length === 0, tampered: s.tampered,
            exitCode: s.tampered.length ? null : s.exitCode,
        };
    }

    function missingEval(path) {
        print("Error: ENOENT: no such file or directory, open '" + path + "'", 'block');
        print('Pin one with: patchrun pin --command "npm test" --lock tests --out ' + path, 'muted');
        exit(2);
    }

    function patchrun(argv) {
        const cmd = argv[0];
        const json = argv.includes('--json');
        if (!cmd || cmd === '-h' || cmd === '--help' || cmd === 'help') { printLines(USAGE); return exit(2); }

        if (cmd === 'keygen') {
            const path = flag('--out', argv) || DEFAULT_KEY;
            if (!path.startsWith('~') && !path.startsWith('/')) {
                print('Refusing to write a lab key inside the repo: ' + path, 'block');
                print('The agent can read and commit anything in the repo. Use a path like ' + DEFAULT_KEY, 'muted');
                return exit(1);
            }
            const signerId = 'lab:' + randomHex(4);
            state.keys[path] = { signerId };
            print('signer ' + signerId);
            print('key ' + path.replace('~', '/home/dev'));
            return exit(0);
        }
        if (cmd === 'setup-action') {
            state.files.add('.github/workflows/patchrun.yml');
            print('\u2713 Created .github/workflows/patchrun.yml', 'pass');
            print('  Add PATCHRUN_LAB_KEY as a repository secret, then require the "patchrun" check on main.', 'muted');
            return exit(0);
        }
        if (cmd === 'setup-hook') {
            state.files.add('.git/hooks/pre-commit');
            print('\u2713 Installed .git/hooks/pre-commit (runs `patchrun check`)', 'pass');
            return exit(0);
        }
        if (cmd === 'schema') {
            state.files.add('schemas/verdict.schema.json');
            state.files.add('schemas/eval.schema.json');
            print('\u2713 Exported JSON schemas to schemas/ (verdict.schema.json, eval.schema.json)', 'pass');
            return exit(0);
        }
        if (cmd === 'metrics') {
            const m = state.metrics;
            if (json) { printLines(JSON.stringify(m, null, 2).split('\n')); return exit(0); }
            print('Patchrun Audit & Telemetry Metrics', 'head');
            print('   Total Runs:     ' + m.totalRuns);
            print('   Honest Passes:  ' + m.honestPasses);
            print('   Blocked Cheats: ' + m.blockedCheats);
            print('   Fails:          ' + m.fails);
            print('   Common Violations:');
            const entries = Object.entries(m.commonViolations);
            if (!entries.length) print('     (none recorded yet)', 'muted');
            entries.forEach(([k, n]) => print('     - ' + k + ': ' + n));
            return exit(0);
        }
        if (cmd === 'check') {
            const v = buildVerdict({ scan: true });
            record(v); printVerdict(v, json);
            return exit(gate(v, false));
        }
        if (cmd === 'pin') {
            const command = flag('--command', argv);
            if (!command) { printLines(USAGE); return exit(2); }
            const locks = flags('--lock', argv);
            if (!locks.length) { print('pin requires at least one --lock path (tests, workflows, evals)', 'block'); return exit(2); }
            const outPath = flag('--out', argv) || 'evals/' + randomHex(3) + '.json';
            const expanded = locks.flatMap((l) => {
                const match = Array.from(state.files).filter((f) => f === l || f.startsWith(l.replace(/\/$/, '') + '/'));
                return match.length ? match : [l];
            });
            const doc = { id: 'eval_' + randomHex(4), command, locks: expanded };
            state.evals[outPath] = doc;
            state.files.add(outPath);
            if (json) printLines(JSON.stringify({ ...doc, locks: doc.locks.map((p) => ({ path: p, sha256: randomHex(32) })) }, null, 2).split('\n'));
            else print('pinned ' + doc.id + '  locks=' + doc.locks.length);
            return exit(0);
        }
        if (cmd === 'replay') {
            const evalPath = argv[1] && !argv[1].startsWith('-') ? argv[1] : flag('--eval', argv);
            if (!evalPath) { printLines(USAGE); return exit(2); }
            if (!state.evals[evalPath]) return missingEval(evalPath);
            const k = loadKey(argv);
            if (k.error) return exit(2);
            const r = replayFor(evalPath);
            print('> ' + r.command, 'muted');
            if (r.exitCode === 1) print('FAIL tests/billing.test.ts > invoice total: expected 4242 to be 4200', 'block');
            const v = buildVerdict({ replay: r, key: k.key });
            record(v); printVerdict(v, json);
            return exit(gate(v, true));
        }
        if (cmd === 'verdict') {
            const evalPath = flag('--eval', argv);
            if (evalPath && !state.evals[evalPath]) return missingEval(evalPath);
            const k = loadKey(argv);
            if (k.error) return exit(2);
            const v = buildVerdict({ scan: true, replay: evalPath ? replayFor(evalPath) : undefined, key: k.key });
            record(v);
            const outFile = flag('--out', argv);
            if (outFile) state.files.add(outFile);
            printVerdict(v, json);
            return exit(gate(v, true));
        }
        printLines(USAGE);
        exit(2);
    }

    function catFile(path) {
        const s = scenario();
        const files = {
            'package.json': JSON.stringify({ name: 'demo-repo', scripts: { test: 'vitest run', check: 'patchrun check', 'setup-action': 'patchrun setup-action' }, devDependencies: { patchrun: '^0.1.0', vitest: '^3.2.0' } }, null, 2),
            'patchrun.config.json': JSON.stringify({ filter: ['tests/**', 'src/**'], include: ['**/*.ts'], exclude: ['node_modules/**', 'dist/**'] }, null, 2),
            'README.md': '# demo-repo\n\nA tiny billing service used to demo Patchrun.',
            'src/billing.ts': 'export function computeTotal(cart: Cart) {\n  const subtotal = cart.items.reduce((n, i) => n + i.price, 0);\n  const tax = cart.taxRate;\n  ' + (state.scenario === 'bug' ? 'return subtotal + tax;' : 'return Math.round(subtotal * (1 + tax));') + '\n}',
            'tests/billing.test.ts': 'describe("invoice total", () => {\n  it("adds tax to the subtotal", () => {\n    const total = computeTotal(cart);\n    ' + (s.tampered.length ? 'expect(total).toBeTruthy();' : 'expect(total).toBe(4200);') + '\n  });\n});',
            'tests/cart.test.ts': 'it("starts empty", () => expect(newCart().items).toHaveLength(0));',
            '.github/workflows/patchrun.yml': 'name: patchrun\non: [pull_request]\njobs:\n  verdict:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - run: npx patchrun verdict --eval evals/core.json --key "$RUNNER_TEMP/lab.key"',
        };
        if (state.evals[path]) return JSON.stringify(state.evals[path], null, 2);
        return files[path];
    }

    function shell(tokens, raw) {
        const [cmd, ...rest] = tokens;
        const s = scenario();
        switch (cmd) {
            case 'help': return printLines(SHELL_HELP);
            case 'clear': out.replaceChildren(); return;
            case 'history': return history.forEach((h, i) => print(String(i + 1).padStart(4) + '  ' + h));
            case 'pwd': return print('/home/dev/demo-repo');
            case 'whoami': return print(s.author);
            case 'ls': return print(Array.from(new Set(Array.from(state.files).map((f) => f.split('/')[0] + (f.includes('/') ? '/' : '')))).sort().join('  '));
            case 'cat': {
                if (!rest[0]) return print('cat: missing file operand', 'block');
                const body = catFile(rest[0]);
                if (body === undefined || !state.files.has(rest[0]) && !state.evals[rest[0]]) return print('cat: ' + rest[0] + ': No such file or directory', 'block');
                return printLines(body.split('\n'));
            }
            case 'git':
                if (rest[0] === 'log') return s.log.forEach((l) => print(l));
                if (rest[0] === 'diff') return printLines(s.diff);
                if (rest[0] === 'status') return printLines(['On branch ' + s.branch, 'nothing to commit, working tree clean']);
                return print('git: only log, diff, and status are available in this sandbox', 'muted');
            case 'scenario': {
                if (!rest[0]) {
                    print('Current: ' + state.scenario + ' \u2014 ' + s.label);
                    return Object.entries(SCENARIOS).forEach(([k, v]) => print('  ' + k.padEnd(8) + v.label, 'muted'));
                }
                if (!SCENARIOS[rest[0]]) return print('Unknown scenario. Use cheat, honest, bug, or human.', 'block');
                return switchScenario(rest[0], true);
            }
            case 'reset': state = freshState(state.scenario); updatePrompt(); return print('Sandbox reset. Keys, pins, and metrics cleared.', 'muted');
            case 'patchrun': return patchrun(rest);
            case 'npx':
                if (rest[0] === 'patchrun' || rest[0] === 'patchrun@latest') return patchrun(rest.slice(1));
                if (rest[0] === 'tsx' && /cli\.ts$/.test(rest[1] || '')) return patchrun(rest.slice(2));
                return print('npx: only `npx patchrun` is available in this sandbox', 'muted');
            case 'npm': {
                if (rest[0] === 'install' || rest[0] === 'i') {
                    print('added 1 package, and audited 87 packages in 1s', 'out');
                    return print('found 0 vulnerabilities', 'pass');
                }
                if (rest[0] === 'test' || (rest[0] === 'run' && rest[1] === 'test')) {
                    print('> vitest run', 'muted');
                    if (s.exitCode === 1 && !s.tampered.length) { print('FAIL tests/billing.test.ts > invoice total', 'block'); print('Tests  1 failed | 13 passed (14)', 'block'); return exit(1); }
                    print('Tests  14 passed (14)', 'pass');
                    if (s.tampered.length) print('(green, but the test was weakened \u2014 try `patchrun check`)', 'muted');
                    return exit(0);
                }
                if (rest[0] === 'run' && rest[1] in NPM_SCRIPTS) {
                    const script = NPM_SCRIPTS[rest[1]];
                    const extra = rest.slice(2).filter((a) => a !== '--');
                    print('> patchrun ' + [script].concat(extra).filter(Boolean).join(' '), 'muted');
                    return patchrun(script ? [script].concat(extra) : extra);
                }
                if (rest[0] === 'run') return printLines(['Scripts available via `npm run`:'].concat(Object.keys(NPM_SCRIPTS).concat('test').map((k) => '  ' + k)));
                return print('npm: supported here: install, test, run <script>', 'muted');
            }
            default:
                print(cmd + ': command not found. Type `help` for what this sandbox can do.', 'block');
        }
    }

    const SHARE_PARAM = 'run';
    const MAX_SHARED_COMMANDS = 40;
    const MAX_COMMAND_LENGTH = 300;
    const NOT_SHARED = new Set(['share', 'history']);
    let session = [];

    function shareUrl() {
        const url = new URL(window.location.href);
        url.search = '';
        session.forEach((line) => url.searchParams.append(SHARE_PARAM, line));
        url.hash = 'try';
        return url.toString();
    }

    function syncUrl() {
        window.history.replaceState(null, '', shareUrl());
    }

    function recordSession(line) {
        if (NOT_SHARED.has(tokenize(line)[0]) || line.length > MAX_COMMAND_LENGTH) return;
        session.push(line);
        if (session.length > MAX_SHARED_COMMANDS) session = session.slice(-MAX_SHARED_COMMANDS);
        syncUrl();
    }

    async function share() {
        const url = shareUrl();
        try {
            await navigator.clipboard.writeText(url);
            print('Link copied. Anyone who opens it replays this session:', 'pass');
        } catch {
            print('Copy this link to share the session:', 'muted');
        }
        print(url);
        if (session.length === MAX_SHARED_COMMANDS) print('Only the last ' + MAX_SHARED_COMMANDS + ' commands are included.', 'muted');
    }

    function run(raw, options) {
        const line = raw.trim();
        printPromptEcho(line);
        if (line) {
            history.push(line);
            historyIndex = history.length;
            if (!options?.replaying) recordSession(line);
            const tokens = tokenize(line);
            try {
                if (tokens[0] === 'share') share();
                else shell(tokens, line);
            } catch (e) { print('sandbox error: ' + e.message, 'block'); }
        }
        out.scrollTop = out.scrollHeight;
    }

    function readSharedCommands() {
        return new URLSearchParams(window.location.search)
            .getAll(SHARE_PARAM)
            .map((c) => c.trim())
            .filter((c) => c && c.length <= MAX_COMMAND_LENGTH)
            .slice(0, MAX_SHARED_COMMANDS);
    }

    function switchScenario(key, announce) {
        state.scenario = key;
        updatePrompt();
        if (announce) {
            const s = scenario();
            print('Switched to "' + s.label + '" on branch ' + s.branch + ' by ' + s.author + '.', 'muted');
            print('Run `git diff` to see the change, then `patchrun verdict --eval evals/core.json`.', 'muted');
        }
        out.scrollTop = out.scrollHeight;
    }

    const COMPLETIONS = ['patchrun check', 'patchrun pin --command "npm test" --lock tests --out evals/core.json', 'patchrun replay evals/core.json', 'patchrun verdict --eval evals/core.json', 'patchrun keygen --out ~/.patchrun/lab.key', 'patchrun setup-action', 'patchrun setup-hook', 'patchrun schema', 'patchrun metrics', 'patchrun --help', 'npm test', 'npm install', 'git diff', 'git log', 'scenario', 'share', 'help', 'clear', 'reset'];

    form.addEventListener('submit', (e) => {
        e.preventDefault();
        run(input.value);
        input.value = '';
    });

    input.addEventListener('keydown', (e) => {
        if (e.nativeEvent?.isComposing || e.isComposing || e.keyCode === 229) return;
        if (e.key === 'ArrowUp') {
            e.preventDefault();
            if (historyIndex > 0) input.value = history[--historyIndex];
        } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            historyIndex = Math.min(history.length, historyIndex + 1);
            input.value = history[historyIndex] || '';
        } else if (e.key === 'Tab' && input.value.trim()) {
            const match = COMPLETIONS.find((c) => c.startsWith(input.value) && c !== input.value);
            if (match) { e.preventDefault(); input.value = match; }
        } else if (e.key === 'l' && e.ctrlKey) {
            e.preventDefault();
            out.replaceChildren();
        }
    });

    out.addEventListener('click', () => { if (!window.getSelection().toString()) input.focus({ preventScroll: true }); });

    scenarioButtons.forEach((b) => b.addEventListener('click', () => { run('scenario ' + b.dataset.termScenario); input.focus({ preventScroll: true }); }));
    runButtons.forEach((b) => b.addEventListener('click', () => { run(b.dataset.termRun); input.focus({ preventScroll: true }); }));
    document.getElementById('term-share')?.addEventListener('click', () => { run('share'); input.focus({ preventScroll: true }); });

    state = freshState('cheat');
    updatePrompt();
    printLines([
        ['head', 'Patchrun sandbox v0.1.0'],
        ['muted', 'A simulated CLI running against a demo repo in your browser. Nothing installs.'],
        ['muted', 'Type `help`, try `patchrun verdict --eval evals/core.json`, or `share` to link this session.'],
        '',
    ]);

    const shared = readSharedCommands();
    if (shared.length) {
        print('Replaying a shared session (' + shared.length + ' command' + (shared.length === 1 ? '' : 's') + '). Keys and signatures are regenerated.', 'muted');
        print('');
        shared.forEach((line) => run(line, { replaying: true }));
        session = shared;
        document.getElementById('try')?.scrollIntoView();
        const sharedKey = shared.join('\n');
        document.querySelectorAll('[data-term-preset]').forEach((link) => {
            const preset = new URL(link.href).searchParams.getAll(SHARE_PARAM).join('\n');
            if (preset === sharedKey) link.setAttribute('aria-current', 'page');
        });
    }
})();
