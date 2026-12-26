import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { SEMVER, WORLD, check, source, sync, versions } from "./version.mjs";

const FILES = ["package.json", "package-lock.json", "server/Cargo.toml", "server/Cargo.lock", "desktop/Cargo.toml", "desktop/Cargo.lock", "desktop/tauri.conf.json"];

function copy() {
  const root = mkdtempSync(join(tmpdir(), "world-version-"));
  for (const f of FILES) {
    mkdirSync(join(root, f, ".."), { recursive: true });
    copyFileSync(join(WORLD, f), join(root, f));
  }
  return root;
}

function bump(root, version) {
  const file = join(root, "package.json");
  const p = JSON.parse(readFileSync(file, "utf8"));
  p.version = version;
  writeFileSync(file, JSON.stringify(p, null, 2) + "\n");
}

test("every World version in this repository matches world/package.json", () => {
  const { version, problems } = check();
  assert.deepEqual(problems, []);
  assert.match(version, SEMVER);
});

test("package.json is the one source: Tauri reads it, and every other place is checked", () => {
  const tauri = JSON.parse(readFileSync(join(WORLD, "desktop/tauri.conf.json"), "utf8"));
  assert.equal(tauri.version, "../package.json");
  const where = versions().map((v) => v.where);
  for (const w of ["package-lock.json", "server/Cargo.toml", "desktop/Cargo.toml", "server/Cargo.lock engram-world-server", "desktop/Cargo.lock engram-world-desktop", "desktop/Cargo.lock engram-world-server"]) {
    assert.ok(where.includes(w), w);
  }
});

test("npm version runs the sync, and a release build refuses versions out of step", () => {
  const p = JSON.parse(readFileSync(join(WORLD, "package.json"), "utf8"));
  assert.equal(p.scripts.version, "node desktop/release/version.mjs sync");
  assert.match(readFileSync(join(WORLD, "desktop/run.mjs"), "utf8"), /version\.mjs/);
});

test("a bumped package.json is found out of step until sync writes it everywhere", () => {
  const root = copy();
  try {
    const count = (text) => (text.match(/\nversion = "0\.1\.0"/g) ?? []).length;
    const untouched = count(readFileSync(join(root, "desktop/Cargo.lock"), "utf8"));
    bump(root, "0.1.0");
    const before = check(root);
    assert.equal(before.version, "0.1.0");
    assert.ok(before.problems.some((p) => p.startsWith("server/Cargo.toml")));
    assert.ok(before.problems.some((p) => p.startsWith("desktop/Cargo.lock engram-world-server")));
    assert.equal(sync(root), "0.1.0");
    assert.deepEqual(check(root).problems, []);
    assert.equal(source(root), "0.1.0");
    const lock = readFileSync(join(root, "desktop/Cargo.lock"), "utf8");
    assert.match(lock, /name = "engram-world-desktop"\nversion = "0\.1\.0"/);
    assert.match(lock, /name = "engram-world-server"\nversion = "0\.1\.0"/);
    assert.equal(count(lock), untouched + 2);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("only SemVer versions pass", () => {
  for (const ok of ["0.0.1", "0.1.0", "1.2.3-beta.1", "2.0.0+build.5"]) assert.match(ok, SEMVER);
  for (const bad of ["1.0", "v1.0.0", "01.0.0", "1.0.0-", ""]) assert.doesNotMatch(bad, SEMVER);
  const root = copy();
  try {
    bump(root, "1.0");
    assert.ok(check(root).problems[0].includes("not a SemVer version"));
    assert.throws(() => sync(root), /not a SemVer version/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
