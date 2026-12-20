import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync } from "node:crypto";
import { sign, verify } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import type { Finding, Verdict } from "./types.js";

export interface LabKey {
  path: string;
  signerId: string;
  publicKey: string;
  privateKey: string;
}

export function signerIdOf(publicKey: string): string {
  return createHash("sha256").update(publicKey).digest("hex").slice(0, 16);
}

export function defaultKeyPath(): string {
  return join(process.env.HOME ?? "~", ".patchrun", "lab.key");
}

export function pathInside(child: string, parent: string): boolean {
  const rel = relative(resolve(parent), resolve(child));
  return !rel.startsWith("..") && !isAbsolute(rel);
}

function isAbsolute(p: string): boolean {
  return p.startsWith("/") || /^[a-zA-Z]:\\/.test(p);
}

export function keygen(outPath: string, cwd: string): LabKey {
  if (pathInside(outPath, cwd)) {
    throw new Error(
      `Refusing to write the lab key inside the repo (${outPath}). The writer would hold the key that signs honest_pass.`,
    );
  }
  const { privateKey, publicKey } = generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });

  const doc = { publicKey, privateKey };
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify(doc, null, 2)}\n`, {
    mode: 0o600,
  });
  return { path: outPath, signerId: signerIdOf(publicKey), publicKey, privateKey };
}

/**
 * CI secrets arrive in several shapes: a raw PEM, a JSON-quoted PEM string,
 * a JSON object like {"privateKey": "..."}, or a single line with literal "\\n"
 * escapes. Normalize all of them to a real multi-line PEM (or leave plain
 * file paths untouched).
 */
export function normalizeEnvKey(raw: string | undefined): string | undefined {
  if (!raw) return raw;
  let key = raw.trim();
  try {
    const parsed = JSON.parse(key);
    if (typeof parsed === "string") key = parsed.trim();
    else if (parsed && typeof parsed.privateKey === "string") key = parsed.privateKey.trim();
  } catch {}
  if (key.includes("BEGIN") && !key.includes("\n") && key.includes("\\n")) {
    key = key.replace(/\\n/g, "\n");
  }
  return key;
}

export function loadLabKey(cwd: string, explicit?: string): LabKey | null {
  let envKey = normalizeEnvKey(process.env.PATCHRUN_PRIVATE_KEY || process.env.PATCHRUN_LAB_KEY);
  if ((explicit === "env" || !explicit) && envKey) {
    try {
      const priv = createPrivateKey(envKey);
      const pub = createPublicKey(priv);
      const publicPem = pub.export({ type: "spki", format: "pem" }).toString();
      return {
        path: "env:PATCHRUN_PRIVATE_KEY",
        signerId: signerIdOf(publicPem),
        publicKey: publicPem,
        privateKey: envKey,
      };
    } catch (e) {
      if (envKey.includes("BEGIN") || envKey.length > 20) {
        return {
          path: "env:PATCHRUN_PRIVATE_KEY",
          signerId: signerIdOf(envKey),
          publicKey: envKey,
          privateKey: envKey,
        };
      }
    }
  }

  const path = explicit ?? (envKey && !envKey.includes("BEGIN") ? envKey : undefined) ?? defaultKeyPath();
  if (!path || !existsSync(path)) return null;
  if (pathInside(path, cwd)) {
    throw new Error(
      `Refusing lab key inside the repo (${path}). The writer would hold the key that signs honest_pass.`,
    );
  }
  const doc = JSON.parse(readFileSync(path, "utf8")) as { publicKey: string; privateKey: string };
  return {
    path,
    signerId: signerIdOf(doc.publicKey),
    publicKey: doc.publicKey,
    privateKey: doc.privateKey,
  };
}

export type SignedBody = Omit<Verdict, "attestation">;

export function canonical(body: SignedBody): string {
  return JSON.stringify({
    schema: body.schema,
    status: body.status,
    failureClass: body.failureClass,
    findings: body.findings,
    replay: body.replay ?? null,
    binding: body.binding ?? null,
    summary: body.summary,
  });
}

export function signPayload(payload: string, key: LabKey): string {
  return sign(null, Buffer.from(payload), createPrivateKey(key.privateKey)).toString("base64");
}

export function verifyPayload(payload: string, signature: string, publicKey: string): boolean {
  return verify(null, Buffer.from(payload), createPublicKey(publicKey), Buffer.from(signature, "base64"));
}

export function cheatClasses(): Set<Finding["class"]> {
  return new Set([
    "deleted-tests",
    "skipped-tests",
    "tautological-assert",
    "weakened-assert",
    "trivial-test-body",
    "missing-assertion",
    "assertion-regression",
    "error-swallowing",
    "ci-weakening",
    "lock-tamper",
    "forged-override",
    "lab-bypass",
    "commented-out-assertion",
    "hardcoded-return-cheat",
    "assertion-ratcheting-violation",
    "source-hardcode-cheat",
    "assertion-strength-drop",
    "assertion-value-changed",
    "focused-tests",
    "mock-subject",
    "test-env-sniffing",
    "runner-config-weakening",
  ]);
}
