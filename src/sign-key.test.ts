import { describe, it, expect } from "vitest";
import { generateKeyPairSync, createPrivateKey } from "node:crypto";
import { normalizeEnvKey } from "./sign.js";

const pem = generateKeyPairSync("ed25519").privateKey
  .export({ type: "pkcs8", format: "pem" })
  .toString();

describe("normalizeEnvKey", () => {
  const shapes: Record<string, string> = {
    "raw PEM": pem,
    "JSON-quoted PEM": JSON.stringify(pem),
    "JSON object": JSON.stringify({ privateKey: pem }),
    "single line with literal \\n": pem.trim().replace(/\n/g, "\\n"),
    "surrounding whitespace": `\n  ${pem}  \n`,
  };
  for (const [name, input] of Object.entries(shapes)) {
    it(`yields a loadable private key from ${name}`, () => {
      const out = normalizeEnvKey(input)!;
      expect(() => createPrivateKey(out)).not.toThrow();
    });
  }
  it("leaves file paths and empty values alone", () => {
    expect(normalizeEnvKey("/home/ci/lab.key")).toBe("/home/ci/lab.key");
    expect(normalizeEnvKey(undefined)).toBeUndefined();
  });
});
