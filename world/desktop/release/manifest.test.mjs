import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { LATEST_TAG, assetName, assetUrl, main, manifest, platforms, tagFor } from "./manifest.mjs";

const repo = "egedursun/blackshard-engram";

test("asset names follow GitHub's renaming of spaces", () => {
  assert.equal(assetName("Engram World.app.tar.gz"), "Engram.World.app.tar.gz");
  assert.equal(
    assetUrl(repo, "world-v0.1.0", "Engram World_0.1.0_amd64.AppImage"),
    "https://github.com/egedursun/blackshard-engram/releases/download/world-v0.1.0/Engram.World_0.1.0_amd64.AppImage",
  );
});

test("each platform takes its signed package and nothing else", () => {
  const sigs = { "a/Engram World.app.tar.gz": "sig-mac\n", "b/Engram World_0.1.0_amd64.AppImage": "sig-linux", "c/Engram World_0.1.0_x64-setup.exe": "sig-win" };
  const files = [...Object.keys(sigs), "a/Engram World.app.tar.gz.sig", "a/Engram World_0.1.0_aarch64.dmg", "d/unsigned.AppImage"];
  const found = platforms(files, { repo, tag: "world-v0.1.0", readSignature: (f) => sigs[f] ?? null });
  assert.deepEqual(Object.keys(found).sort(), ["darwin-aarch64", "linux-x86_64", "windows-x86_64"]);
  assert.equal(found["darwin-aarch64"].signature, "sig-mac");
  assert.ok(found["windows-x86_64"].url.endsWith("/world-v0.1.0/Engram.World_0.1.0_x64-setup.exe"));
  assert.throws(() => platforms(["x/a.AppImage", "y/b.AppImage"], { repo, tag: "t", readSignature: () => "s" }), /two update packages/);
});

test("the manifest refuses a missing platform and a bad version", () => {
  const found = { "linux-x86_64": { name: "x", signature: "s", url: "u" } };
  const date = new Date("2026-12-24T00:00:00Z");
  assert.throws(() => manifest({ version: "0.1.0", date, found, require: ["linux-x86_64", "darwin-aarch64"] }), /darwin-aarch64/);
  assert.throws(() => manifest({ version: "v0.1.0", date, found }), /not a version/);
  assert.deepEqual(manifest({ version: "0.1.0", notes: "n", date, found }), {
    version: "0.1.0",
    notes: "n",
    pub_date: "2026-12-24T00:00:00.000Z",
    platforms: { "linux-x86_64": { signature: "s", url: "u" } },
  });
});

test("World releases live under world- tags, never BlackShard's latest", () => {
  assert.equal(tagFor("0.2.0"), "world-v0.2.0");
  assert.equal(LATEST_TAG, "world-latest");
});

test("the command line writes latest.json from a folder of build outputs", () => {
  const dir = mkdtempSync(join(tmpdir(), "world-manifest-"));
  mkdirSync(join(dir, "linux"));
  writeFileSync(join(dir, "linux", "Engram World_0.1.0_amd64.AppImage"), "bin");
  writeFileSync(join(dir, "linux", "Engram World_0.1.0_amd64.AppImage.sig"), "sig\n");
  const out = join(dir, "latest.json");
  main(["--version", "0.1.0", "--repo", repo, "--dir", dir, "--out", out, "--require", "linux-x86_64"]);
  const written = JSON.parse(readFileSync(out, "utf8"));
  assert.equal(written.platforms["linux-x86_64"].url, `https://github.com/${repo}/releases/download/world-v0.1.0/Engram.World_0.1.0_amd64.AppImage`);
  assert.equal(written.platforms["linux-x86_64"].signature, "sig");
});
