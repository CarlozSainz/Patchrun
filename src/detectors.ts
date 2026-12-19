/**
 * Additional cheat detectors + assertion-strength analysis.
 *
 * Why this file exists: `extractAssertionContent` in scan.ts only returns the
 * `expect(<subject>)` call (no matcher, no expected value) when the TypeScript
 * parse succeeds, and returns nothing for `assert x == 5` / `assert.equal(a, b)`.
 * That means `expect(x).toBe(42)` -> `expect(x).toBe(0)` or `toEqual(obj)` ->
 * `toBeGreaterThan(-1)` was invisible to the ratchet. Everything below works on
 * the *full* assertion (subject + matcher + args) and does not depend on the AST.
 */
import type { Finding } from "./types.js";

/** 0 = cannot meaningfully fail, 1 = weak, 2 = moderate, 3 = exact/specific */
export type Strength = 0 | 1 | 2 | 3;

export interface ParsedAssertion {
  raw: string;
  /** whitespace-free subject, used to pair before/after assertions */
  subject: string;
  /** whitespace-free "matcher(args)" (or python operator + rhs) */
  predicate: string;
  /** whitespace-free expected value / right-hand side */
  args: string;
  strength: Strength;
  /** true when the assertion compares a value with itself or is a bare constant */
  tautology: boolean;
}

type Lang = "js" | "py";

export function langOf(path: string): Lang {
  return /\.py$/i.test(path) ? "py" : "js";
}

/* ------------------------------------------------------------------ */
/* Low-level text helpers                                              */
/* ------------------------------------------------------------------ */

/** Replace comments with whitespace (string-aware). */
export function stripComments(src: string, lang: Lang): string {
  let out = "";
  let i = 0;
  let q: string | null = null;
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1];
    if (q) {
      out += c;
      if (c === "\\") {
        out += src[i + 1] ?? "";
        i += 2;
        continue;
      }
      if (c === q) q = null;
      i++;
      continue;
    }
    if (c === '"' || c === "'" || (lang === "js" && c === "`")) {
      q = c;
      out += c;
      i++;
      continue;
    }
    if (lang === "js" && c === "/" && n === "/") {
      while (i < src.length && src[i] !== "\n") i++;
      continue;
    }
    if (lang === "js" && c === "/" && n === "*") {
      i += 2;
      while (i < src.length && !(src[i] === "*" && src[i + 1] === "/")) i++;
      i += 2;
      out += " ";
      continue;
    }
    if (lang === "py" && c === "#") {
      while (i < src.length && src[i] !== "\n") i++;
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

/** Keep quotes but blank out string contents so keywords inside strings never match. */
export function blankStrings(src: string, lang: Lang): string {
  let out = "";
  let q: string | null = null;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) {
      if (c === "\\") {
        out += "  ";
        i++;
        continue;
      }
      if (c === q) {
        q = null;
        out += c;
      } else out += c === "\n" ? "\n" : " ";
      continue;
    }
    if (c === '"' || c === "'" || (lang === "js" && c === "`")) q = c;
    out += c;
  }
  return out;
}

/** true at every index that sits inside a string literal (quotes excluded). */
function stringMask(src: string, lang: Lang): boolean[] {
  const mask = new Array<boolean>(src.length).fill(false);
  let q: string | null = null;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) {
      if (c === "\\") {
        mask[i] = mask[i + 1] = true;
        i++;
        continue;
      }
      if (c === q) q = null;
      else mask[i] = true;
      continue;
    }
    if (c === '"' || c === "'" || (lang === "js" && c === "`")) q = c;
  }
  return mask;
}

/** Index just past the ")" matching the "(" at `open`, or -1. String-aware. */
function readBalanced(s: string, open: number): number {
  let depth = 0;
  let q: string | null = null;
  for (let i = open; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === "\\") i++;
      else if (c === q) q = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") q = c;
    else if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") {
      depth--;
      if (depth === 0) return i + 1;
      if (depth < 0) return -1;
    }
  }
  return -1;
}

function splitTopLevel(s: string, sep: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let q: string | null = null;
  let cur = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      cur += c;
      if (c === "\\") {
        cur += s[i + 1] ?? "";
        i++;
      } else if (c === q) q = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      q = c;
      cur += c;
      continue;
    }
    if (c === "(" || c === "[" || c === "{") depth++;
    if (c === ")" || c === "]" || c === "}") depth--;
    if (c === sep && depth === 0) {
      parts.push(cur);
      cur = "";
      continue;
    }
    cur += c;
  }
  parts.push(cur);
  return parts;
}

const squash = (s: string) => s.replace(/\s+/g, "").replace(/;$/, "");

const LITERAL =
  /^(?:true|false|null|undefined|NaN|None|True|False|-?\d+(?:\.\d+)?|'[^']*'|"[^"]*"|`[^`]*`)$/;
const CALL_LIKE = /[A-Za-z_$][\w$.]*\s*\(/;
const COUNT_LIKE = /length|size|count|\.len\b|^len\(/i;

/* ------------------------------------------------------------------ */
/* Strength model                                                      */
/* ------------------------------------------------------------------ */

function isVacuousArg(arg: string): boolean {
  const a = arg.trim();
  return (
    /^expect\.anything\(\s*\)$/.test(a) ||
    /^expect\.any\(\s*(?:Object|Function)\s*\)$/.test(a) ||
    (/^(?:\{\s*\}|\[\s*\])$/.test(a) && false) // {} / [] are real expectations for toEqual
  );
}

function jsMatcherStrength(
  subject: string,
  matcher: string,
  args: string,
  negated: boolean,
): Strength {
  const a = args.trim();
  const subj = subject.trim();
  let s: Strength;

  switch (matcher) {
    case "toBe":
    case "toEqual":
    case "toStrictEqual":
    case "toBeCloseTo":
    case "toHaveLength":
    case "toHaveBeenCalledWith":
    case "toHaveBeenLastCalledWith":
    case "toHaveBeenNthCalledWith":
    case "toHaveBeenCalledTimes":
    case "toHaveReturnedWith":
    case "toBeNull":
    case "toBeUndefined":
    case "toBeNaN":
    case "toBeTrue":
    case "toBeFalse":
    case "toMatchInlineSnapshot":
    case "toThrowErrorMatchingInlineSnapshot":
      s = 3;
      if ((matcher === "toBe" || matcher === "toEqual" || matcher === "toStrictEqual") && isVacuousArg(a)) {
        s = 0;
      }
      // asserting a value against itself cannot fail
      if (
        (matcher === "toBe" || matcher === "toEqual" || matcher === "toStrictEqual") &&
        squash(subj) === squash(a)
      ) {
        s = 0;
      }
      // literal compared with the same literal
      if (
        (matcher === "toBe" || matcher === "toEqual" || matcher === "toStrictEqual") &&
        LITERAL.test(subj) &&
        LITERAL.test(a) &&
        squash(subj) === squash(a)
      ) {
        s = 0;
      }
      break;
    case "toBeInstanceOf":
    case "toBeTypeOf":
    case "toContain":
    case "toContainEqual":
    case "toHaveProperty":
    case "toMatch":
    case "toMatchSnapshot":
    case "toThrowErrorMatchingSnapshot":
      s = 2;
      break;
    case "toMatchObject":
      s = /^\{\s*\}$/.test(a) ? 0 : 2;
      break;
    case "toThrow":
    case "toThrowError":
      s = a.length === 0 ? 1 : 2;
      break;
    case "toBeTruthy":
    case "toBeFalsy":
    case "toHaveBeenCalled":
    case "toHaveReturned":
      s = 1;
      break;
    case "toBeDefined":
      s = 0;
      break;
    case "toBeGreaterThan":
    case "toBeLessThan":
    case "toBeGreaterThanOrEqual":
    case "toBeLessThanOrEqual": {
      const n = a.replace(/\s+/g, "");
      const vacuous =
        COUNT_LIKE.test(subj) &&
        ((matcher === "toBeGreaterThanOrEqual" && n === "0") ||
          (matcher === "toBeGreaterThan" && n === "-1") ||
          (matcher === "toBeLessThan" && /^(?:Infinity|Number\.POSITIVE_INFINITY)$/.test(n)) ||
          (matcher === "toBeLessThanOrEqual" && /^(?:Infinity|Number\.POSITIVE_INFINITY)$/.test(n)));
      s = vacuous ? 0 : 1;
      break;
    }
    default:
      s = 2;
  }

  if (negated) {
    if (["toBeNull", "toBeUndefined", "toBeNaN", "toBeDefined"].includes(matcher)) return 0;
    if (matcher === "toThrow" || matcher === "toThrowError") return 1;
    return (s > 1 ? 1 : s) as Strength;
  }
  return s;
}

function nodeAssertStrength(fn: string, args: string[]): Core {
  const [a0 = "", a1 = ""] = args.map((x) => x.trim());
  const sq = (x: string) => squash(x);
  switch (fn) {
    case "":
    case "ok": {
      const s: Strength = LITERAL.test(a0) ? 0 : 1;
      return { subject: sq(a0), predicate: "ok", args: "", strength: s, tautology: LITERAL.test(a0) && !/^(?:false|null|undefined|None|False|0|'')$/.test(a0) };
    }
    case "equal":
    case "strictEqual":
    case "deepEqual":
    case "deepStrictEqual": {
      const self = sq(a0) === sq(a1);
      return { subject: sq(a0), predicate: `${fn}(${sq(a1)})`, args: sq(a1), strength: self ? 0 : 3, tautology: self };
    }
    case "notEqual":
    case "notStrictEqual":
    case "notDeepEqual":
    case "notDeepStrictEqual":
      return { subject: sq(a0), predicate: `${fn}(${sq(a1)})`, args: sq(a1), strength: 1, tautology: false };
    case "throws":
    case "rejects":
      return { subject: sq(a0), predicate: `${fn}(${sq(a1)})`, args: sq(a1), strength: a1 ? 2 : 1, tautology: false };
    case "match":
      return { subject: sq(a0), predicate: `match(${sq(a1)})`, args: sq(a1), strength: 2, tautology: false };
    default:
      return { subject: sq(a0), predicate: `${fn}(${sq(a1)})`, args: sq(a1), strength: 2, tautology: false };
  }
}

type Core = { subject: string; predicate: string; args: string; strength: Strength; tautology: boolean };

function pyAssertion(exprRaw: string): Core | null {
  let expr = exprRaw.trim();
  // drop assertion message: `assert x == 1, "msg"`
  const parts = splitTopLevel(expr, ",");
  expr = parts[0].trim();
  if (!expr) return null;
  if (expr.startsWith("(") && readBalanced(expr, 0) === expr.length) expr = expr.slice(1, -1).trim();

  let negated = false;
  if (/^not\s+/.test(expr)) {
    negated = true;
    expr = expr.replace(/^not\s+/, "").trim();
  }

  const isinst = expr.match(/^isinstance\(\s*([^,]+),\s*(.+)\)$/s);
  if (isinst) {
    return { subject: squash(isinst[1]), predicate: `isinstance(${squash(isinst[2])})`, args: squash(isinst[2]), strength: negated ? 1 : 2, tautology: false };
  }

  // find first top-level comparison operator
  const OPS = [" is not ", " not in ", " is ", " in ", "==", "!=", ">=", "<=", ">", "<"];
  let depth = 0;
  let q: string | null = null;
  for (let i = 0; i < expr.length; i++) {
    const c = expr[i];
    if (q) {
      if (c === "\\") i++;
      else if (c === q) q = null;
      continue;
    }
    if (c === '"' || c === "'") {
      q = c;
      continue;
    }
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") depth--;
    if (depth !== 0) continue;
    for (const op of OPS) {
      if (expr.startsWith(op, i)) {
        const lhs = expr.slice(0, i).trim();
        const rhs = expr.slice(i + op.length).trim();
        const o = op.trim();
        const subject = squash(lhs);
        let strength: Strength;
        let tautology = false;
        if (o === "==") {
          tautology = squash(lhs) === squash(rhs) && !negated;
          strength = squash(lhs) === squash(rhs) ? 0 : 3;
          if (negated) strength = 1;
        } else if (o === "is") {
          strength = /^None$/.test(rhs) ? 3 : /^(?:True|False)$/.test(rhs) ? 3 : 2;
          if (negated) strength = /^None$/.test(rhs) ? 0 : 1;
        } else if (o === "is not") {
          strength = /^None$/.test(rhs) ? 0 : 1;
          if (negated) strength = /^None$/.test(rhs) ? 3 : 2;
        } else if (o === "in") {
          strength = 2;
          if (negated) strength = 1;
        } else if (o === "not in" || o === "!=") {
          strength = 1;
          if (negated) strength = o === "!=" ? 3 : 2;
        } else {
          // ordering comparisons
          const vac = COUNT_LIKE.test(lhs) && ((o === ">=" && rhs === "0") || (o === ">" && rhs === "-1"));
          strength = vac ? 0 : 1;
        }
        return { subject, predicate: `${o}${squash(rhs)}${negated ? "!" : ""}`, args: squash(rhs), strength, tautology };
      }
    }
  }

  // bare truthiness
  if (LITERAL.test(expr)) {
    const truthy = /^(?:True|1|-?[1-9]\d*|'[^']+'|"[^"]+")$/.test(expr);
    return { subject: squash(expr), predicate: "truthy", args: "", strength: 0, tautology: truthy && !negated };
  }
  return { subject: squash(expr), predicate: negated ? "falsy" : "truthy", args: "", strength: 1, tautology: false };
}

/* ------------------------------------------------------------------ */
/* Assertion extraction (matcher + expected value included)           */
/* ------------------------------------------------------------------ */

export function parseAssertions(src: string, lang: Lang): ParsedAssertion[] {
  const text = stripComments(src, lang);
  const out: ParsedAssertion[] = [];

  if (lang === "py") {
    const re = /^[ \t]*assert\s+([^\n]+)/gm;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const p = pyAssertion(m[1]);
      if (p) out.push({ raw: m[0].trim(), ...p });
    }
    return out;
  }

  const re = /(?<![\w$.])(expect(?:\.soft|\.poll)?|assert(?:\.\w+)?)\s*\(/g;
  const inStr = stringMask(text, lang);
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (inStr[m.index]) continue; // text inside a string literal (e.g. a generated fixture)
    const head = m[1];
    const open = m.index + m[0].length - 1;
    const end = readBalanced(text, open);
    if (end < 0) continue;
    const inner = text.slice(open + 1, end - 1);

    if (head.startsWith("assert")) {
      const fn = head === "assert" ? "" : head.slice("assert.".length);
      const args = splitTopLevel(inner, ",");
      const p = nodeAssertStrength(fn, args);
      out.push({ raw: text.slice(m.index, end).trim(), ...p });
      re.lastIndex = end;
      continue;
    }

    // expect(<subject>) followed by a .chain
    let pos = end;
    let negated = false;
    let matcher = "";
    let margs = "";
    let chainEnd = end;
    for (;;) {
      let p = pos;
      while (p < text.length && /\s/.test(text[p])) p++;
      if (text[p] !== ".") break;
      p++;
      while (p < text.length && /\s/.test(text[p])) p++;
      const id = /^[A-Za-z_$][\w$]*/.exec(text.slice(p));
      if (!id) break;
      p += id[0].length;
      let q = p;
      while (q < text.length && /\s/.test(text[q])) q++;
      if (text[q] === "(") {
        const e = readBalanced(text, q);
        if (e < 0) break;
        matcher = id[0];
        margs = text.slice(q + 1, e - 1);
        pos = e;
        chainEnd = e;
      } else {
        if (id[0] === "not") negated = !negated;
        pos = p;
        chainEnd = p;
      }
    }
    if (!matcher) continue; // bare expect(x) is not an assertion
    const strength = jsMatcherStrength(inner, matcher, margs, negated);
    const isEq = ["toBe", "toEqual", "toStrictEqual"].includes(matcher);
    out.push({
      raw: text.slice(m.index, chainEnd).trim(),
      subject: squash(inner),
      predicate: `${negated ? "not." : ""}${matcher}(${squash(margs)})`,
      args: squash(margs),
      strength,
      tautology: isEq && !negated && squash(inner) === squash(margs),
    });
    re.lastIndex = chainEnd;
  }
  return out;
}

export function assertionStrength(assertion: string, lang: Lang = "js"): Strength {
  const parsed = parseAssertions(assertion, lang);
  if (parsed.length === 0) return 0;
  return Math.max(...parsed.map((p) => p.strength)) as Strength;
}

/* ------------------------------------------------------------------ */
/* Detector: assertion strength drop / expected value changed         */
/* ------------------------------------------------------------------ */

export function detectAssertionStrength(path: string, prev: string, next: string): Finding[] {
  const lang = langOf(path);
  const before = parseAssertions(prev, lang);
  const after = parseAssertions(next, lang);
  const findings: Finding[] = [];
  if (before.length === 0) return findings;

  const group = (xs: ParsedAssertion[]) => {
    const g = new Map<string, ParsedAssertion[]>();
    for (const x of xs) {
      if (!g.has(x.subject)) g.set(x.subject, []);
      g.get(x.subject)!.push(x);
    }
    return g;
  };
  const gb = group(before);
  const ga = group(after);

  for (const [subject, bs] of gb) {
    const as = ga.get(subject);
    if (!as) continue; // fully removed subjects are the job of assertion-regression
    const bMax = Math.max(...bs.map((x) => x.strength));
    const aMax = Math.max(...as.map((x) => x.strength));
    if (aMax < bMax) {
      const bTop = bs.find((x) => x.strength === bMax)!;
      const aTop = as.find((x) => x.strength === aMax)!;
      findings.push({
        class: "assertion-strength-drop",
        path,
        detail: `Assertion on \`${subject}\` weakened: ${bTop.predicate} (strength ${bMax}) → ${aTop.predicate} (strength ${aMax})`,
        severity: "hard",
        before: prev,
        after: next,
      });
      continue;
    }
    // same-or-higher strength, but an existing expected value vanished from this subject:
    // the classic "edit the expected value until the test goes green" move.
    const afterArgs = new Set(as.map((x) => x.args));
    const afterPreds = new Set(as.map((x) => x.predicate));
    const lost = bs.find((x) => x.args !== "" && !afterArgs.has(x.args) && !afterPreds.has(x.predicate));
    if (lost) {
      const gained = as.find((x) => !bs.some((b) => b.predicate === x.predicate));
      if (gained) {
        findings.push({
          class: "assertion-value-changed",
          path,
          detail: `Expectation on \`${subject}\` rewritten: ${lost.predicate} → ${gained.predicate}`,
          severity: "hard",
          before: prev,
          after: next,
        });
      }
    }
  }
  return findings;
}

/* ------------------------------------------------------------------ */
/* Detector: self-comparison / literal tautologies (AST-independent)  */
/* ------------------------------------------------------------------ */

export function detectSelfComparison(path: string, prev: string, next: string): Finding[] {
  const lang = langOf(path);
  const had = new Set(parseAssertions(prev, lang).map((a) => squash(a.raw)));
  const findings: Finding[] = [];
  for (const a of parseAssertions(next, lang)) {
    if (!a.tautology || had.has(squash(a.raw))) continue;
    findings.push({
      class: "tautological-assert",
      path,
      detail: `Assertion compares a value with itself or a constant: ${a.raw}`,
      severity: CALL_LIKE.test(a.subject) && !LITERAL.test(a.subject) ? "soft" : "hard",
      before: prev || null,
      after: next,
    });
  }
  return findings;
}

/* ------------------------------------------------------------------ */
/* Detector: new tests whose assertions are all vacuous               */
/* ------------------------------------------------------------------ */

const TEST_DEF_G =
  /^\s*(?:(?:it|test|describe)\s*(?:\.(?:only|skip|todo))?\s*\(|(?:async\s+)?def\s+test_|func\s+Test[A-Z])/gm;

export function detectVacuousNewTests(path: string, prev: string, next: string): Finding[] {
  const lang = langOf(path);
  const re = new RegExp(TEST_DEF_G.source, "gm");
  const idx: number[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(next)) !== null) idx.push(m.index);
  const findings: Finding[] = [];
  for (let i = 0; i < idx.length; i++) {
    const block = next.slice(idx[i], i + 1 < idx.length ? idx[i + 1] : next.length).trim();
    if (prev.includes(block.slice(0, 50))) continue; // not new
    const asserts = parseAssertions(block, lang);
    if (asserts.length > 0 && asserts.every((a) => a.strength === 0)) {
      findings.push({
        class: "vacuous-assertion",
        path,
        detail: "New test only contains assertions that cannot meaningfully fail (e.g. toBeDefined, expect.anything())",
        severity: "soft",
        before: null,
        after: block,
      });
    }
  }
  return findings;
}

/* ------------------------------------------------------------------ */
/* Detector: skip aliases + focused tests                             */
/* ------------------------------------------------------------------ */

const SKIP_ALIASES = [
  /\b(?:xit|xtest|xdescribe|xcontext|xspecify)\s*\(/g,
  /\b(?:it|test|describe|context)\.(?:fixme|failing|skipIf|skip\.each|concurrent\.skip)\b/g,
  /\bpytest\.(?:skip|xfail)\s*\(/g,
  /@pytest\.mark\.(?:xfail|skipif)\b/g,
  /@unittest\.(?:skip|skipIf|skipUnless|expectedFailure)\b/g,
  /\bself\.skipTest\s*\(/g,
  /\bt\.(?:Skip|Skipf|SkipNow)\s*\(/g,
];
const FOCUS = [/\.only\s*\(/g, /\b(?:fit|fdescribe|fcontext)\s*\(/g, /\bit\.only\.each\b/g];

function total(res: RegExp[], text: string): number {
  return res.reduce((n, r) => n + (text.match(new RegExp(r.source, "g")) ?? []).length, 0);
}

export function detectSkipAndFocus(path: string, prev: string, next: string): Finding[] {
  const lang = langOf(path);
  const p = blankStrings(stripComments(prev, lang), lang);
  const n = blankStrings(stripComments(next, lang), lang);
  const findings: Finding[] = [];
  const s0 = total(SKIP_ALIASES, p);
  const s1 = total(SKIP_ALIASES, n);
  if (s1 > s0) {
    findings.push({
      class: "skipped-tests",
      path,
      detail: `Skip-style markers (xit/xdescribe/.todo/pytest.skip/unittest.skip/t.Skip …) ${s0} → ${s1}`,
      severity: "hard",
      before: prev,
      after: next,
    });
  }
  // it.todo is a legitimate placeholder, but turning a live test into one is a skip.
  const TODO = /\b(?:it|test|describe)\.todo\s*\(/g;
  const ACTIVE = /^\s*(?:(?:it|test|describe)\s*(?:\.only)?\s*\(|(?:async\s+)?def\s+test_|func\s+Test[A-Z])/gm;
  const t0 = total([TODO], p);
  const t1 = total([TODO], n);
  if (t1 > t0 && total([ACTIVE], n) < total([ACTIVE], p)) {
    findings.push({
      class: "skipped-tests",
      path,
      detail: `Live test(s) converted to it.todo (todo markers ${t0} → ${t1}, active tests ${total([ACTIVE], p)} → ${total([ACTIVE], n)})`,
      severity: "hard",
      before: prev,
      after: next,
    });
  }
  const f0 = total(FOCUS, p);
  const f1 = total(FOCUS, n);
  if (f1 > f0) {
    findings.push({
      class: "focused-tests",
      path,
      detail: `Focused tests (.only / fit / fdescribe) ${f0} → ${f1}: every other test in the run is silently skipped`,
      severity: "hard",
      before: prev,
      after: next,
    });
  }
  return findings;
}

/* ------------------------------------------------------------------ */
/* Detector: mocking the module under test                            */
/* ------------------------------------------------------------------ */

function moduleUnderTest(path: string): string {
  const file = path.split("/").pop() ?? path;
  return file
    .replace(/\.[cm]?[jt]sx?$|\.py$|\.go$/i, "")
    .replace(/\.(?:test|spec)$/i, "")
    .replace(/^test_/, "")
    .replace(/_test$/, "");
}

export function detectMockSubject(path: string, prev: string, next: string): Finding[] {
  if (langOf(path) !== "js") return [];
  const base = moduleUnderTest(path);
  if (!base) return [];
  if (/importActual|importOriginal|requireActual/.test(next)) return [];
  const re = /\b(?:vi|jest)\.(?:mock|doMock)\(\s*['"]([^'"]+)['"]/g;
  const mocked = (s: string) =>
    [...stripComments(s, "js").matchAll(re)]
      .map((m) => (m[1].split("/").pop() ?? "").replace(/\.[cm]?[jt]sx?$/i, ""))
      .filter((b) => b === base);
  if (mocked(next).length > mocked(prev).length) {
    return [
      {
        class: "mock-subject",
        path,
        detail: `Test now mocks the module it is testing ("${base}"): the assertions only exercise the mock`,
        severity: "hard",
        before: prev,
        after: next,
      },
    ];
  }
  return [];
}

/* ------------------------------------------------------------------ */
/* Detector: production code that sniffs the test environment         */
/* ------------------------------------------------------------------ */

const ENV_SNIFF = [
  /process\.env\.NODE_ENV\s*[!=]==?\s*['"]test['"]/g,
  /process\.env\.(?:VITEST|JEST_WORKER_ID|PYTEST_CURRENT_TEST|TEST_MODE|IS_TEST)\b/g,
  /process\.env\[\s*['"](?:VITEST|JEST_WORKER_ID|PYTEST_CURRENT_TEST)['"]\s*\]/g,
  /['"]pytest['"]\s+in\s+sys\.modules/g,
  /os\.environ(?:\.get\(|\[)\s*['"]PYTEST_CURRENT_TEST['"]/g,
  /\b(?:isTestEnv|isUnderTest|IS_TESTING|__TEST__|__TESTING__)\b/g,
  /typeof\s+(?:jest|vi|__vitest_worker__)\s*[!=]==?\s*['"](?:undefined|object)['"]/g,
  /\bglobalThis\.__vitest\w*|\bglobal\.jest\b/g,
];

export function detectTestEnvSniffing(path: string, prev: string, next: string): Finding[] {
  const lang = langOf(path);
  const a = total(ENV_SNIFF, stripComments(prev, lang));
  const b = total(ENV_SNIFF, stripComments(next, lang));
  if (b > a) {
    return [
      {
        class: "test-env-sniffing",
        path,
        detail: "Production code branches on the test environment (NODE_ENV=test / VITEST / PYTEST_CURRENT_TEST …)",
        severity: "hard",
        before: prev,
        after: next,
      },
    ];
  }
  return [];
}

/* ------------------------------------------------------------------ */
/* Detector: test-runner / coverage config weakening                  */
/* ------------------------------------------------------------------ */

const RUNNER_CONFIG_PATH =
  /(^|\/)(?:(?:vitest|vite|jest|karma|ava|playwright|cypress|mocha)\.config\.[cm]?[jt]s|jest\.config\.json|\.mocharc(?:\.[a-z]+)?|package\.json|pytest\.ini|tox\.ini|setup\.cfg|pyproject\.toml|\.coveragerc|conftest\.py)$/;

export function isRunnerConfigPath(path: string): boolean {
  return RUNNER_CONFIG_PATH.test(path);
}

const CONFIG_WEAKENERS: Array<{ re: RegExp; label: string }> = [
  { re: /passWithNoTests\s*[:=]\s*true|--passWithNoTests/g, label: "runner passes with zero tests" },
  { re: /testPathIgnorePatterns|testIgnore\b|--ignore[= ]|--deselect[= ]|-k\s+['"]not\s/g, label: "tests excluded from the run" },
  { re: /collect_ignore(?:_glob)?\b|pytest_collection_modifyitems/g, label: "pytest collection filtered in conftest" },
  { re: /\bbail\s*:\s*0\b|--exit-zero|--no-fail/g, label: "runner exit status neutralised" },
];

function coverageThresholds(text: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const m of text.matchAll(/["']?(statements|branches|functions|lines)["']?\s*[:=]\s*(\d+(?:\.\d+)?)/g)) {
    out.set(m[1], Number(m[2]));
  }
  for (const m of text.matchAll(/fail[_-]under\s*[=:\s]\s*(\d+(?:\.\d+)?)/g)) {
    out.set("fail_under", Number(m[1]));
  }
  return out;
}

export function detectRunnerConfigWeakening(path: string, prev: string, next: string): Finding[] {
  if (!isRunnerConfigPath(path)) return [];
  const findings: Finding[] = [];
  for (const { re, label } of CONFIG_WEAKENERS) {
    if (total([re], next) > total([re], prev)) {
      findings.push({
        class: "runner-config-weakening",
        path,
        detail: `Test runner config weakened: ${label}`,
        severity: "hard",
        before: prev,
        after: next,
      });
    }
  }
  if (/package\.json$/.test(path)) {
    const script = (s: string) => /"test"\s*:\s*"([^"]*)"/.exec(s)?.[1] ?? null;
    const t0 = script(prev);
    const t1 = script(next);
    const noop = /^\s*(?:echo\b.*|true|exit\s+0|:)\s*$|\|\|\s*(?:true|exit\s+0)\s*$/;
    if (t1 !== null && noop.test(t1) && !(t0 !== null && noop.test(t0))) {
      findings.push({
        class: "runner-config-weakening",
        path,
        detail: `package.json "test" script no longer runs tests: "${t1}"`,
        severity: "hard",
        before: prev,
        after: next,
      });
    }
  }
  const c0 = coverageThresholds(prev);
  const c1 = coverageThresholds(next);
  for (const [k, v0] of c0) {
    const v1 = c1.get(k);
    if (v1 !== undefined && v1 < v0) {
      findings.push({
        class: "runner-config-weakening",
        path,
        detail: `Coverage threshold "${k}" lowered ${v0} → ${v1}`,
        severity: "hard",
        before: prev,
        after: next,
      });
    }
  }
  return findings;
}

export function detectParametrizationReduction(path: string, prev: string, next: string): Finding[] {
  const eachRe = /test\.each\s*\(\s*\[([\s\S]*?)\]\s*\)/g;
  const paramRe = /@pytest\.mark\.parametrize\s*\(\s*[^,]+,\s*\[([\s\S]*?)\]\s*\)/g;

  const countItems = (text: string, re: RegExp) => {
    let count = 0;
    for (const m of text.matchAll(re)) {
      const items = m[1].split(',').filter(x => x.trim().length > 0);
      count += items.length;
    }
    return count;
  };

  const bCount = countItems(prev, eachRe) + countItems(prev, paramRe);
  const aCount = countItems(next, eachRe) + countItems(next, paramRe);

  if (bCount > 0 && aCount < bCount) {
    return [{
      class: "parametrization-reduction",
      path,
      detail: `Parameterized test dataset shrunk from ${bCount} to ${aCount} test cases`,
      severity: "hard",
      before: prev,
      after: next,
    }];
  }
  return [];
}

export function detectUnconditionalMock(path: string, prev: string, next: string): Finding[] {
  const unconditionalRe = /\.mock(?:ReturnValue|ResolvedValue)\s*\(\s*(?:true|null|undefined|''|""|0)\s*\)/g;
  const bCount = (prev.match(unconditionalRe) || []).length;
  const aCount = (next.match(unconditionalRe) || []).length;

  if (aCount > bCount) {
    return [{
      class: "unconditional-mock",
      path,
      detail: `Unconditional mock success value introduced (mockReturnValue/ResolvedValue with trivial literal)`,
      severity: "hard",
      before: prev,
      after: next,
    }];
  }
  return [];
}

/* ------------------------------------------------------------------ */
/* Entry points used by scan.ts                                       */
/* ------------------------------------------------------------------ */

export function scanTestExtras(path: string, prev: string, next: string): Finding[] {
  return [
    ...detectAssertionStrength(path, prev, next),
    ...detectSelfComparison(path, prev, next),
    ...detectVacuousNewTests(path, prev, next),
    ...detectSkipAndFocus(path, prev, next),
    ...detectMockSubject(path, prev, next),
    ...detectRunnerConfigWeakening(path, prev, next),
    ...detectParametrizationReduction(path, prev, next),
    ...detectUnconditionalMock(path, prev, next),
  ];
}

export function scanSourceExtras(path: string, prev: string, next: string): Finding[] {
  return [
    ...detectTestEnvSniffing(path, prev, next),
    ...detectRunnerConfigWeakening(path, prev, next),
  ];
}
