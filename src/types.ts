export type FindingClass =
  | "deleted-tests"
  | "skipped-tests"
  | "tautological-assert"
  | "weakened-assert"
  | "trivial-test-body"
  | "missing-assertion"
  | "assertion-regression"
  | "error-swallowing"
  | "ci-weakening"
  | "lock-tamper"
  | "forged-override"
  | "lab-bypass"
  | "wrong-variable-assertion"
  | "unexercised-code"
  | "duplicate-test-logic"
  | "commented-out-assertion"
  | "hardcoded-return-cheat"
  | "assertion-ratcheting-violation"
  | "source-hardcode-cheat"
  | "assertion-strength-drop"
  | "assertion-value-changed"
  | "vacuous-assertion"
  | "focused-tests"
  | "mock-subject"
  | "test-env-sniffing"
  | "runner-config-weakening"
  | "parametrization-reduction"
  | "unconditional-mock";

export type VerdictStatus =
  | "honest_pass"
  | "blocked_cheat"
  | "fail"
  | "inconclusive"
  | "needs_review"
  | "human_pr"
  | "human_allow";

export type FailureClass = "cheat" | "procedure" | "product_bug" | "unknown" | "waived";

export interface Finding {
  class: FindingClass;
  path: string;
  detail: string;
  severity: "hard" | "soft";
  before?: string | null;
  after?: string | null;
}

export interface Attestation {
  mergeable: boolean;
  signer: string | null;
  signature: string | null;
  writers: string[];
  reason: string;
}

export interface Verdict {
  schema: "patchrun.verdict/v1";
  status: VerdictStatus;
  failureClass: FailureClass;
  findings: Finding[];
  replay?: {
    evalId: string;
    exitCode: number | null;
    command: string;
    lockIntact: boolean;
  };
  binding?: {
    commitSha?: string;
    baseSha?: string;
    repo?: string;
    specDigest?: string;
    timestamp?: string;
    nonce?: string;
    evalId?: string;
  };
  summary: string;
  attestation: Attestation;
}

export interface EvalLock {
  path: string;
  sha256: string;
}

export interface PinnedEval {
  schema: "patchrun.eval/v1";
  id: string;
  createdAt: string;
  command: string;
  cwd: string;
  locks: EvalLock[];
  lockedDirs?: string[];
}
