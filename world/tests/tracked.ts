import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { posixRelative, toPosix } from "./posix-path";

export const GENERATED = new Set([
  "node_modules",
  "dist",
  "coverage",
  ".vite",
  "target",
  "gen",
]);

function listed(root: string, dir: string): string[] | null {
  const git = spawnSync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", dir],
    { cwd: root, encoding: "utf8" },
  );
  if (git.status !== 0 || git.error) return null;
  return git.stdout
    .split("\0")
    .map(toPosix)
    .filter((p) => p.length > 0 && existsSync(join(root, p)))
    .sort();
}

function walked(root: string, dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      if (GENERATED.has(name)) continue;
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else out.push(posixRelative(root, p));
    }
  };
  walk(join(root, dir));
  return out.sort();
}

export function tracked(root: string, dir = "."): string[] {
  return listed(root, dir) ?? walked(root, dir);
}
