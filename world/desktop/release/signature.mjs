import crypto from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

function lines(text) {
  return String(text).replace(/\r/g, "").split("\n").map((l) => l.trim()).filter(Boolean);
}

function unwrap(value) {
  const text = String(value).trim();
  if (text.startsWith("untrusted comment:")) return text;
  return Buffer.from(text, "base64").toString("utf8");
}

export function publicKey(value) {
  const body = lines(unwrap(value)).find((l) => !l.startsWith("untrusted comment:"));
  if (!body) throw new Error("no public key");
  const bytes = Buffer.from(body, "base64");
  if (bytes.length !== 42 || bytes.subarray(0, 2).toString("latin1") !== "Ed") throw new Error("not a minisign Ed25519 public key");
  return { id: bytes.subarray(2, 10), key: bytes.subarray(10, 42) };
}

export function signature(value) {
  const all = lines(unwrap(value));
  const body = all.find((l) => !l.startsWith("untrusted comment:") && !l.startsWith("trusted comment:"));
  if (!body) throw new Error("no signature");
  const bytes = Buffer.from(body, "base64");
  const algorithm = bytes.subarray(0, 2).toString("latin1");
  if (bytes.length !== 74 || (algorithm !== "Ed" && algorithm !== "ED")) throw new Error("not a minisign Ed25519 signature");
  const trusted = all.find((l) => l.startsWith("trusted comment:"));
  const global = trusted ? all[all.indexOf(trusted) + 1] : null;
  return { algorithm, id: bytes.subarray(2, 10), sig: bytes.subarray(10, 74), trusted: trusted ? trusted.slice("trusted comment:".length).trimStart() : null, global: global ? Buffer.from(global, "base64") : null };
}

function edKey(raw) {
  return crypto.createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: Buffer.from(raw).toString("base64url") }, format: "jwk" });
}

export function verify(data, sigValue, keyValue) {
  const key = publicKey(keyValue);
  const sig = signature(sigValue);
  if (!key.id.equals(sig.id)) return { ok: false, reason: "the signature was made by another key" };
  const message = sig.algorithm === "ED" ? crypto.createHash("blake2b512").update(data).digest() : data;
  const pub = edKey(key.key);
  if (!crypto.verify(null, message, pub, sig.sig)) return { ok: false, reason: "the signature does not match the file" };
  if (sig.global && sig.trusted !== null && !crypto.verify(null, Buffer.concat([sig.sig, Buffer.from(sig.trusted, "utf8")]), pub, sig.global)) {
    return { ok: false, reason: "the trusted comment does not match" };
  }
  return { ok: true };
}

export function main(args = process.argv.slice(2)) {
  const [file, sigFile, keyValue] = args;
  const keyText = keyValue ?? process.env.ENGRAM_WORLD_UPDATER_PUBKEY;
  if (!file || !sigFile || !keyText) {
    console.error("usage: node signature.mjs <file> <file.sig> [public key, default $ENGRAM_WORLD_UPDATER_PUBKEY]");
    process.exit(2);
  }
  const result = verify(readFileSync(file), readFileSync(sigFile, "utf8"), keyText);
  if (!result.ok) {
    console.error(`${file}: ${result.reason}`);
    process.exit(1);
  }
  console.log(`${file}: signed by the World updater key`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
