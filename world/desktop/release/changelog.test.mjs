import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { OPT_OUT_LABEL, check, main, unreleased, userFacing } from "./changelog.mjs";

const log = (entries) => `# Engram World changelog\n\n## [Unreleased]\n\n### Added\n${entries}\n\n## [0.0.1] - 2026-12-24\n\n- First.\n\n[Unreleased]: https://example.test/compare/world-v0.0.1...HEAD\n`;

test("app, server, desktop and asset files are user-facing; tests, fixtures and docs are not", () => {
  for (const file of ["world/src/panel/info.tsx", "world/server/src/chat.rs", "world/desktop/src/words.rs", "world/assets/music.json", "world/layout/ev-yerlesimi.json", "world/index.html", "world/desktop/tauri.conf.json", "world/desktop/icons/icon.svg"]) {
    assert.equal(userFacing(file), true, file);
  }
  for (const file of ["world/tests/bar.test.ts", "world/server/src/tests/chat.rs", "world/server/src/testkit/mod.rs", "world/server/src/bin/e2e.rs", "world/src/ui/x.test.tsx", "world/e2e/world.ts", "world/docs/spec-trace.md", "world/README.md", "world/CHANGELOG.md", "world/desktop/release/manifest.mjs", "world/desktop/tests/bridge.rs", "src/App.tsx", ".github/workflows/world-ci.yml"]) {
    assert.equal(userFacing(file), false, file);
  }
});

test("the [Unreleased] section is read up to the next version, without link references", () => {
  assert.equal(unreleased(log("- Music.")), "### Added\n- Music.");
  assert.equal(unreleased("## Unreleased\n\n- A.\n\n[Unreleased]: https://x\n"), "- A.");
  assert.equal(unreleased("## [0.0.1]\n\n- First.\n"), null);
  assert.equal(unreleased(null), null);
});

test("a user-facing change needs a changed [Unreleased]", () => {
  const files = ["world/src/panel/info.tsx"];
  const stale = check({ files, before: log("- A."), after: log("- A.") });
  assert.equal(stale.ok, false);
  assert.match(stale.reason, /\[Unreleased\] did not/);
  assert.deepEqual(stale.touched, files);
  assert.equal(check({ files, before: log("- A."), after: log("- A.\n- B.") }).ok, true);
  assert.equal(check({ files, before: null, after: log("- A.") }).ok, true);
  assert.equal(check({ files, before: log("- A."), after: "# Engram World changelog\n\n## [0.0.1]\n" }).ok, false);
});

test("a release that moves [Unreleased] into a version counts as a change", () => {
  const cut = "# Engram World changelog\n\n## [Unreleased]\n\n## [0.0.2] - 2026-12-30\n\n### Added\n- A.\n";
  assert.equal(check({ files: ["world/src/app.tsx"], before: log("- A."), after: cut }).ok, true);
});

test("internal-only and unrelated PRs pass without an entry", () => {
  const same = { before: log("- A."), after: log("- A.") };
  assert.equal(check({ files: ["world/tests/bar.test.ts", "world/README.md"], ...same }).ok, true);
  assert.equal(check({ files: ["src/App.tsx"], ...same }).ok, true);
  assert.equal(check({ files: ["world/src/app.tsx"], labels: ["Changelog: Internal"], ...same }).ok, true);
  assert.equal(check({ files: ["world/src/app.tsx"], labels: [OPT_OUT_LABEL], ...same }).reason, "marked internal");
  assert.equal(check({ files: ["world/src/app.tsx"], body: "Refactor only.\n\nChangelog: internal\n", ...same }).ok, true);
  assert.equal(check({ files: ["world/src/app.tsx"], body: "This PR is not changelog: internal at all.", ...same }).ok, false);
});

test("the command line compares the branch with its merge base, and reads labels from the GitHub event", () => {
  const dir = mkdtempSync(join(tmpdir(), "world-changelog-"));
  const git = (...args) => execFileSync("git", args, { cwd: dir, stdio: "ignore", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } });
  const write = (path, text) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  git("init", "-q", "-b", "main");
  write("world/CHANGELOG.md", log("- A."));
  write("world/src/app.tsx", "1\n");
  git("add", ".");
  git("commit", "-q", "-m", "base");
  git("checkout", "-q", "-b", "feature");
  write("world/src/app.tsx", "2\n");
  git("commit", "-q", "-am", "app");
  assert.equal(main(["--base", "main"], { cwd: dir, env: {} }).ok, false);
  const event = join(dir, "event.json");
  writeFileSync(event, JSON.stringify({ pull_request: { labels: [{ name: OPT_OUT_LABEL }], body: "" } }));
  assert.equal(main(["--base", "main"], { cwd: dir, env: { GITHUB_EVENT_PATH: event } }).ok, true);
  write("world/CHANGELOG.md", log("- A.\n- B."));
  git("commit", "-q", "-am", "entry");
  assert.equal(main(["--base", "main"], { cwd: dir, env: {} }).ok, true);
});

test("World's own changelog keeps an [Unreleased] section", () => {
  const own = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "..", "CHANGELOG.md"), "utf8");
  assert.notEqual(unreleased(own), null);
});
