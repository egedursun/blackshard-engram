import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { GENERATED, tracked } from "./tracked";

const made: string[] = [];
afterEach(() => {
  for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true });
});

function tree(git: boolean): string {
  const root = mkdtempSync(join(tmpdir(), "engram-world-tracked-"));
  made.push(root);
  const put = (p: string, body: string | Buffer = "x") => {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), body);
  };
  put(".gitignore", "target/\ndist/\nnode_modules/\n");
  put("desktop/.gitignore", "gen/\n");
  put("src/main.ts");
  put("desktop/src/main.rs");
  put("desktop/gen/schemas/desktop-schema.json");
  put("desktop/gen/icon.png", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0]));
  put(
    "server/target/debug/engram-world-server",
    Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0]),
  );
  put("dist/assets/index.js");
  put("node_modules/three/build/three.module.js");
  put("notes/new.md");
  if (git) {
    spawnSync("git", ["init", "-q"], { cwd: root });
    spawnSync(
      "git",
      [
        "add",
        "src/main.ts",
        "desktop/src/main.rs",
        ".gitignore",
        "desktop/.gitignore",
      ],
      { cwd: root },
    );
  }
  return root;
}

describe("the gates read the files git would keep, never a local build's leftovers", () => {
  it("skips gitignored build folders and keeps tracked and new files", () => {
    const root = tree(true);
    expect(tracked(root)).toEqual([
      ".gitignore",
      "desktop/.gitignore",
      "desktop/src/main.rs",
      "notes/new.md",
      "src/main.ts",
    ]);
    expect(tracked(root, "desktop/gen")).toEqual([]);
    expect(tracked(root, "desktop")).toEqual([
      "desktop/.gitignore",
      "desktop/src/main.rs",
    ]);
  });

  it("outside a git checkout it still skips the generated folders by name", () => {
    const root = tree(false);
    const all = tracked(root);
    expect(all).toContain("src/main.ts");
    expect(all).toContain("notes/new.md");
    expect(
      all.filter((p) => p.split("/").some((part) => GENERATED.has(part))),
    ).toEqual([]);
  });

  it("the world itself lists its sources and none of its build folders", () => {
    const root = join(dirname(fileURLToPath(import.meta.url)), "..");
    const all = tracked(root);
    expect(all).toContain("src/main.ts");
    expect(all).toContain("server/src/lib.rs");
    expect(
      all.filter((p) =>
        /^(desktop\/gen|dist|node_modules|server\/target|desktop\/target)\//.test(
          p,
        ),
      ),
    ).toEqual([]);
  });
});
