import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { OFFICIAL, PACKAGE, args, feedFor, logged, tamper } from "./updater-e2e.mjs";

test("the end-to-end run never touches the real app's identity", () => {
  assert.ok(OFFICIAL.has("com.blackshard.world") && OFFICIAL.has("com.blackshard.world.dev"));
  assert.deepEqual(args(["--old", "a", "--scenarios", "launch", "--dry"]), { old: "a", scenarios: "launch", dry: true });
});

test("the local feed offers the package under every key the installed app may ask for", () => {
  const feed = feedFor({ version: "0.0.2", base: "http://127.0.0.1:9", file: "Engram World_0.0.2_amd64.AppImage", signature: "sig\n" });
  assert.equal(feed.version, "0.0.2");
  assert.deepEqual(Object.keys(feed.platforms).sort(), ["linux-x86_64", "linux-x86_64-appimage"]);
  assert.equal(feed.platforms["linux-x86_64"].url, "http://127.0.0.1:9/Engram%20World_0.0.2_amd64.AppImage");
  assert.equal(feed.platforms["linux-x86_64"].signature, "sig");
  assert.deepEqual(Object.keys(feedFor({ version: "0.0.2", base: "b", file: "Engram World.app.tar.gz", signature: "s" }).platforms).sort(), ["darwin-aarch64", "darwin-aarch64-app"]);
  assert.throws(() => feedFor({ version: "0.0.2", base: "b", file: "x.dmg", signature: "s" }), /not an update package/);
  for (const name of ["Engram World.app.tar.gz", "Engram World_0.0.2_x64-setup.exe", "Engram World_0.0.2_amd64.AppImage"]) assert.ok(PACKAGE.test(name), name);
});

test("a tampered package differs in one byte and the log is read by event", () => {
  const bytes = Buffer.from("0123456789");
  const broken = tamper(bytes);
  assert.equal(broken.length, bytes.length);
  assert.equal([...bytes].filter((b, i) => b !== broken[i]).length, 1);
  const dir = mkdtempSync(join(tmpdir(), "world-e2e-"));
  const file = join(dir, "engram-world.log");
  assert.equal(logged(file, "update_failed"), false);
  writeFileSync(file, '{"event":"update_found","at":1}\nnot json\n{"event":"update_failed","at":2}\n');
  assert.equal(logged(file, "update_failed"), true);
  assert.equal(logged(file, "update_installed"), false);
});
