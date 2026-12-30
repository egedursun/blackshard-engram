// The startup budget and a reader for the `startup` lines of engram-world.log (server/src/startup.rs).
//
//   node scripts/startup.mjs [log file]   prints the launches in the log as a phase table and marks a phase over budget
//
// The budget is for a fresh launch on an idle machine (load under 8). `e2e/startup.spec.ts` holds every fresh launch
// to it; a launch on a loaded machine is slower and only reported here, not failed.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Milliseconds from the page's navigation start. Measured in WebKit on an idle Mac after the station load fix: first
// frame 0.6 s, signed in 1.3 s, interactive 2.7 s, longest stall 0.5 s (3.7 s interactive at a load of about 20); the
// budget leaves two to five times that. Before the fix a launch froze for 30 to 45 s, signed in after it, and failed.
export const STARTUP_BUDGET = { firstFrameMs: 3_000, interactiveMs: 8_000, signedInMs: 5_000, longestMs: 1_500 };

export const PHASES = ["bind_ms", "app_ms", "layout_ms", "vault_ms", "db_open_ms", "db_check_ms", "window_ms", "shown_ms", "page_ms", "script_ms", "scene_ms", "first_frame_ms", "panel_ms", "key_ms", "signed_in_ms", "login_ms", "late_ms", "station_ms", "moves_ms", "interactive_ms", "prime_ms", "warm_ms", "first_draw_ms", "late_build_ms", "station_build_ms", "station_wait_ms", "station_draw_ms", "longest_ms", "blocked_ms"];

const fromPage = (line, key) => (line[key] >= 0 ? line[key] - (line.page_ms ?? 0) : -1);

// What in one `startup` line is over the budget (empty when it is inside it, or when the phase did not happen).
export function startupProblems(line, budget = STARTUP_BUDGET) {
  const out = [];
  const check = (key, max) => {
    const v = fromPage(line, key);
    if (v > max) out.push(`${key.replace(/_ms$/, "")} ${v} ms after the page opened, budget ${max} ms`);
  };
  if (line.first_frame_ms < 0) out.push("no frame was drawn");
  if (line.interactive_ms < 0) out.push("never interactive");
  check("first_frame_ms", budget.firstFrameMs);
  check("interactive_ms", budget.interactiveMs);
  check("signed_in_ms", budget.signedInMs);
  if (line.longest_ms > budget.longestMs) out.push(`the main thread stalled ${line.longest_ms} ms, budget ${budget.longestMs} ms`);
  return out;
}

export function startupLines(text) {
  const out = [];
  for (const raw of text.split("\n")) {
    if (!raw.includes('"startup"')) continue;
    try {
      const line = JSON.parse(raw);
      if (line.event === "startup") out.push(line);
    } catch {
      continue;
    }
  }
  return out;
}

function defaultLog() {
  const data = process.env.ENGRAM_WORLD_DATA ?? (process.platform === "darwin" ? join(homedir(), "Library", "Application Support", "engram-world") : process.platform === "win32" ? join(process.env.APPDATA ?? homedir(), "engram-world") : join(process.env.XDG_DATA_HOME ?? join(homedir(), ".local", "share"), "engram-world"));
  return join(data, "logs", "engram-world.log");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const file = process.argv[2] ?? defaultLog();
  if (!existsSync(file)) {
    console.error(`no log at ${file}`);
    process.exit(1);
  }
  const lines = startupLines(readFileSync(file, "utf8"));
  if (!lines.length) console.log("no startup lines yet: they are written once a launch is interactive");
  for (const line of lines) {
    const when = new Date(line.at).toISOString().replace("T", " ").slice(0, 19);
    console.log(`${when}${line.first ? "" : " (not the first page of its process)"}`);
    for (const k of PHASES) if (k in line) console.log(`  ${k.padEnd(18)} ${String(line[k]).padStart(8)}`);
    const problems = startupProblems(line);
    console.log(problems.length ? `  over budget: ${problems.join("; ")}` : "  inside the budget");
  }
}
