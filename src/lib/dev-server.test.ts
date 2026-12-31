import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "vitest";

const root = path.join(__dirname, "../..");

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return sources(full);
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [full] : [];
  });
}

test("the dev server pre-bundles what every web worker imports, so no dependency is found while pages are open", () => {
  const config = readFileSync(path.join(root, "vite.config.ts"), "utf8");
  expect(config).toContain('optimizeDeps: { entries: ["**/*.html", "src/**/worker.ts"]');
  const workers = sources(path.join(root, "src")).flatMap((file) =>
    [...readFileSync(file, "utf8").matchAll(/new Worker\(new URL\("([^"]+)", import\.meta\.url\)/g)].map((m) => path.relative(root, path.resolve(path.dirname(file), m[1])).split(path.sep).join("/")),
  );
  expect(workers.length).toBeGreaterThan(0);
  for (const worker of workers) expect(worker, "a worker the src/**/worker.ts entry covers").toMatch(/^src\/(.+\/)?worker\.ts$/);
});
