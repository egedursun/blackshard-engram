import assert from "node:assert/strict";
import crypto from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { publicKey, signature, verify } from "./signature.mjs";

const fixtures = join(dirname(fileURLToPath(import.meta.url)), "fixtures");
const read = (name) => readFileSync(join(fixtures, name));

function minisign(data, prehash = true) {
  const { publicKey: pub, privateKey } = crypto.generateKeyPairSync("ed25519");
  const raw = Buffer.from(pub.export({ format: "jwk" }).x, "base64url");
  const id = crypto.randomBytes(8);
  const pubText = `untrusted comment: test key\n${Buffer.concat([Buffer.from("Ed"), id, raw]).toString("base64")}\n`;
  const message = prehash ? crypto.createHash("blake2b512").update(data).digest() : data;
  const sig = crypto.sign(null, message, privateKey);
  const trusted = "timestamp:1\tfile:x";
  const global = crypto.sign(null, Buffer.concat([sig, Buffer.from(trusted)]), privateKey);
  const sigText = `untrusted comment: sig\n${Buffer.concat([Buffer.from(prehash ? "ED" : "Ed"), id, sig]).toString("base64")}\ntrusted comment: ${trusted}\n${global.toString("base64")}\n`;
  return { pub: Buffer.from(pubText).toString("base64"), sig: Buffer.from(sigText).toString("base64") };
}

test("a real tauri signer signature verifies against its public key", () => {
  const result = verify(read("package.txt"), read("package.txt.sig").toString("utf8"), read("throwaway.key.pub").toString("utf8"));
  assert.deepEqual(result, { ok: true });
});

test("a changed file, another key or a forged comment is refused", () => {
  const sig = read("package.txt.sig").toString("utf8");
  const changed = Buffer.concat([read("package.txt"), Buffer.from("x")]);
  assert.match(verify(changed, sig, read("throwaway.key.pub").toString("utf8")).reason, /does not match the file/);
  assert.match(verify(read("package.txt"), sig, read("other.key.pub").toString("utf8")).reason, /another key/);
  const data = Buffer.from("payload");
  const made = minisign(data);
  assert.deepEqual(verify(data, made.sig, made.pub), { ok: true });
  const text = Buffer.from(made.sig, "base64").toString("utf8").replace("file:x", "file:y");
  assert.match(verify(data, Buffer.from(text).toString("base64"), made.pub).reason, /trusted comment/);
  const plain = minisign(data, false);
  assert.deepEqual(verify(data, plain.sig, plain.pub), { ok: true });
});

test("keys and signatures are read in both the plain and the base64 forms", () => {
  const key = read("throwaway.key.pub").toString("utf8");
  const decoded = Buffer.from(key, "base64").toString("utf8");
  assert.ok(publicKey(key).key.equals(publicKey(decoded).key));
  assert.equal(signature(read("package.txt.sig").toString("utf8")).algorithm.length, 2);
  assert.throws(() => publicKey("bm90IGEga2V5"), /public key/);
  assert.throws(() => signature("bm90IGEgc2ln"), /signature/);
});
