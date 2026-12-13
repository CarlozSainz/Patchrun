import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign,
  verify,
} from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import type { Finding, Verdict } from "./types.js";

export interface LabKey {
  path: string;
  signerId: string;
  publicKey: string;
  privateKey: string;
}

export function signerIdOf(publicKey: string): string {
  return `lab_${createHash("sha256").update(publicKey).digest("hex").slice(0, 12)}`;
}

export function defaultKeyPath(): string {
  return join(homedir(), ".patchrun", "lab.key");
}

export function pathInside(child: string, parent: string): boolean {
  const root = realpathSync(parent);
  let probe = resolve(child);
  while (!existsSync(probe)) {
    const up = dirname(probe);
    if (up === probe) break;
    probe = up;
  }
  const base = realpathSync(probe);
  const rest = relative(probe, resolve(child));
  const combined = resolve(base, rest);
  const rel = relative(root, combined);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

export function keygen(outPath: string, cwd: string): LabKey {
  if (pathInside(outPath, cwd)) {
    throw new Error(
      `Refusing to write the lab key inside the repo (${outPath}). The writer would hold the key that signs honest_pass.`,
    );
  }
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const publicPem = publicKey.export({ type: "spki", format: "pem" }).toString();
  const privatePem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify({ schema: "patchrun.labkey/v1", publicKey: publicPem, privateKey: privatePem }, null, 2)}\n`, {
    mode: 0o600,
  });
  return { path: outPath, signerId: signerIdOf(publicPem), publicKey: publicPem, privateKey: privatePem };
}

export function loadLabKey(cwd: string, explicit?: string): LabKey | null {
  const path = explicit ?? process.env.PATCHRUN_LAB_KEY ?? defaultKeyPath();
  if (!existsSync(path)) return null;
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
  ]);
}
