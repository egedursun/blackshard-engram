import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { LATEST_TAG, REQUIRED, WINDOWS_NOTE, assetName, assetUrl, changelogSection, main, manifest, platforms, releaseNotes, tagFor } from "./manifest.mjs";

const repo = "egedursun/blackshard-engram";

test("asset names follow GitHub's renaming of spaces", () => {
  assert.equal(assetName("Engram World.app.tar.gz"), "Engram.World.app.tar.gz");
  assert.equal(
    assetUrl(repo, "world-v0.1.0", "Engram World_0.1.0_amd64.AppImage"),
    "https://github.com/egedursun/blackshard-engram/releases/download/world-v0.1.0/Engram.World_0.1.0_amd64.AppImage",
  );
});

test("every installer gets its own entry, and the plain keys point at the self-updating ones", () => {
  const sigs = {
    "a/Engram World.app.tar.gz": "sig-mac\n",
    "b/Engram World_0.1.0_amd64.AppImage": "sig-appimage",
    "b/Engram World_0.1.0_amd64.deb": "sig-deb",
    "b/Engram World-0.1.0-1.x86_64.rpm": "sig-rpm",
    "c/Engram World_0.1.0_x64-setup.exe": "sig-nsis",
    "c/Engram World_0.1.0_x64_en-US.msi": "sig-msi",
  };
  const files = [...Object.keys(sigs), "a/Engram World_0.1.0_aarch64.dmg", "d/unsigned.AppImage"];
  const found = platforms(files, { repo, tag: "world-v0.1.0", readSignature: (f) => sigs[f] ?? null });
  assert.deepEqual(Object.keys(found).sort(), [
    "darwin-aarch64",
    "darwin-aarch64-app",
    "linux-x86_64",
    "linux-x86_64-appimage",
    "linux-x86_64-deb",
    "linux-x86_64-rpm",
    "windows-x86_64",
    "windows-x86_64-msi",
    "windows-x86_64-nsis",
  ]);
  assert.equal(found["linux-x86_64"].signature, "sig-appimage", "a deb or rpm never stands in for the AppImage");
  assert.equal(found["linux-x86_64-deb"].signature, "sig-deb");
  assert.equal(found["linux-x86_64-rpm"].signature, "sig-rpm");
  assert.equal(found["windows-x86_64"].signature, "sig-nsis", "an msi never stands in for the NSIS installer");
  assert.equal(found["windows-x86_64-msi"].signature, "sig-msi");
  assert.equal(found["darwin-aarch64-app"].url, found["darwin-aarch64"].url);
  assert.throws(() => platforms(["x/a.AppImage", "y/b.AppImage"], { repo, tag: "t", readSignature: () => "s" }), /two update packages/);
});

test("the manifest refuses a missing platform and a bad version", () => {
  const found = { "linux-x86_64": { name: "x", signature: "s", url: "u" } };
  const date = new Date("2026-12-24T00:00:00Z");
  assert.throws(() => manifest({ version: "0.1.0", date, found, require: REQUIRED }), /darwin-aarch64/);
  assert.throws(() => manifest({ version: "v0.1.0", date, found }), /not a version/);
  assert.deepEqual(manifest({ version: "0.1.0", notes: "n", date, found }), {
    version: "0.1.0",
    notes: "n",
    pub_date: "2026-12-24T00:00:00.000Z",
    platforms: { "linux-x86_64": { signature: "s", url: "u" } },
  });
  assert.ok(!REQUIRED.some((k) => /deb|rpm|msi/.test(k)), "deb, rpm and msi entries are added when signed, never required");
});

test("release notes come from the World changelog and explain Windows SmartScreen", () => {
  const log = "# Engram World changelog\n\n## 0.2.0\n\n- New things.\n\n## [0.1.0] - 2026-12-24\n\n- First.\n";
  assert.equal(changelogSection(log, "0.2.0"), "- New things.");
  assert.equal(changelogSection(log, "0.1.0"), "- First.");
  assert.equal(changelogSection(log, "0.3.0"), "");
  assert.equal(releaseNotes(log, "0.2.0"), `- New things.\n\n${WINDOWS_NOTE}`);
  assert.throws(() => releaseNotes(log, "9.9.9"), /no section/);
  assert.match(WINDOWS_NOTE, /SmartScreen/);
});

test("a Keep a Changelog file gives the cut version's section, never [Unreleased] or the link references", () => {
  const log = [
    "# Engram World changelog",
    "",
    "## [Unreleased]",
    "",
    "### Added",
    "- Not out yet.",
    "",
    "## [0.0.2] - 2026-12-30",
    "",
    "### Added",
    "- Music.",
    "",
    "### Fixed",
    "- A fix.",
    "",
    "## [0.0.1] - 2026-12-24",
    "",
    "- First.",
    "",
    "[Unreleased]: https://github.com/egedursun/blackshard-engram/compare/world-v0.0.2...HEAD",
    "[0.0.2]: https://github.com/egedursun/blackshard-engram/compare/world-v0.0.1...world-v0.0.2",
    "[0.0.1]: https://github.com/egedursun/blackshard-engram/releases/tag/world-v0.0.1",
    "",
  ].join("\n");
  assert.equal(changelogSection(log, "0.0.2"), "### Added\n- Music.\n\n### Fixed\n- A fix.");
  assert.equal(changelogSection(log, "0.0.1"), "- First.");
  assert.throws(() => releaseNotes(log, "0.0.3"), /no section/);
});

test("World releases live under world- tags, never BlackShard's latest", () => {
  assert.equal(tagFor("0.2.0"), "world-v0.2.0");
  assert.equal(LATEST_TAG, "world-latest");
});

test("the command line writes latest.json with notes from a folder of build outputs", () => {
  const dir = mkdtempSync(join(tmpdir(), "world-manifest-"));
  mkdirSync(join(dir, "linux"));
  writeFileSync(join(dir, "linux", "Engram World_0.1.0_amd64.AppImage"), "bin");
  writeFileSync(join(dir, "linux", "Engram World_0.1.0_amd64.AppImage.sig"), "sig\n");
  const log = join(dir, "CHANGELOG.md");
  writeFileSync(log, "## 0.1.0\n\n- First.\n");
  const out = join(dir, "latest.json");
  main(["--version", "0.1.0", "--repo", repo, "--dir", dir, "--out", out, "--require", "linux-x86_64", "--changelog", log]);
  const written = JSON.parse(readFileSync(out, "utf8"));
  assert.equal(written.platforms["linux-x86_64-appimage"].url, `https://github.com/${repo}/releases/download/world-v0.1.0/Engram.World_0.1.0_amd64.AppImage`);
  assert.equal(written.platforms["linux-x86_64"].signature, "sig");
  assert.equal(written.notes, "- First.");
});
