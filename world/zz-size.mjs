import { build } from "vite";
import config, { startupFiles, STARTUP_JS_MAX } from "./vite.config.ts";
const plugins = (config.plugins ?? []).filter((p) => p && p.name !== "engram-world-startup-budget");
plugins.push({ name: "size", generateBundle(_, bundle) { const f = startupFiles(bundle); const t = f.reduce((a, c) => a + c.code.length, 0); console.log("STARTUP", t, "MAX", Math.round(STARTUP_JS_MAX), "MARGIN", Math.round(STARTUP_JS_MAX - t));
  const mods = []; for (const c of f) for (const [id, m] of Object.entries(c.modules ?? {})) mods.push([m.renderedLength, id.replace(/.*\/world\//, "")]);
  for (const [n, id] of mods.filter(([, id]) => /src\/(startup|main|scene\/stepwise|scene\/instancer|station\/registry|panel\/controller|scene\/frame-stats|scene\/render-guard|scene\/geometry)\.ts$/.test(id))) console.log(n, id);
} });
await build({ ...config, configFile: false, plugins, logLevel: "warn", build: { ...config.build, outDir: process.argv[2], emptyOutDir: true } });
