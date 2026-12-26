import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { MUSIC_TAG, assetOf, checked, main, missing } from "./music.mjs";

const sha = (text) => createHash("sha256").update(text).digest("hex");

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "music-test-"));
  writeFileSync(join(dir, "a.opus"), "aaa");
  writeFileSync(join(dir, "b.opus"), "bbb");
  const manifest = {
    tracks: [
      { id: "a", sha256: sha("aaa") },
      { id: "b", sha256: sha("bbb") },
    ],
  };
  writeFileSync(join(dir, "music.json"), JSON.stringify(manifest));
  return { dir, manifest };
}

test("each track is published under its own sha256, so old apps keep finding their files", () => {
  assert.equal(MUSIC_TAG, "world-music");
  assert.equal(assetOf({ id: "pop-x", sha256: "ab12" }), "ab12.opus");
});

test("a file that does not match the manifest stops the release", () => {
  const { dir, manifest } = fixture();
  assert.equal(checked(manifest, dir).length, 2);
  writeFileSync(join(dir, "b.opus"), "changed");
  assert.throws(() => checked(manifest, dir), /b\.opus/);
});

test("only the files the release does not have yet are uploaded", () => {
  const { dir, manifest } = fixture();
  const files = checked(manifest, dir);
  assert.deepEqual(
    missing(files, [assetOf(manifest.tracks[0]), "old.opus"]).map((f) => f.name),
    [assetOf(manifest.tracks[1])],
  );
});

test("the first run creates the prerelease and uploads everything; a second run uploads nothing", () => {
  const { dir, manifest } = fixture();
  const calls = [];
  let assets = null;
  const gh = (args) => {
    calls.push(args.slice(0, 2).join(" "));
    if (args[1] === "view") {
      if (assets === null) throw new Error("release not found");
      return assets.join("\n");
    }
    if (args[1] === "upload") assets = args.slice(3).map((p) => p.split(/[\\/]/).pop());
    return "";
  };
  const args = ["--manifest", join(dir, "music.json"), "--dir", dir];
  assert.deepEqual(main(args, gh).sort(), manifest.tracks.map(assetOf).sort());
  assert.deepEqual(calls, ["release view", "release create", "release upload", "release edit"]);
  calls.length = 0;
  assert.deepEqual(main(args, gh), []);
  assert.deepEqual(calls, ["release view"]);
});
