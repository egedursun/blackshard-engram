import type { PersonRecord, StyleCell, StyleOverview, StyleProgress } from "@/lib/api";
import { CLOSENESS, ROLES } from "@/lib/api/post";

export const NOT_STYLE = Symbol("not-style");

const STYLE_TOTAL = 4_826;
const STYLE_SKIPPED = 14;
const PER_TICK = 37;

const COUNTS: Record<string, [number, number, number]> = {
  "partner-yakin": [1_240, 86, 1],
  "partner-uzak": [0, 0, 0],
  "partner-hasim": [2, 0, 1],
  "ust-yakin": [312, 47, 4],
  "ust-uzak": [158, 203, 11],
  "ust-hasim": [9, 1, 1],
  "esit-yakin": [2_418, 64, 23],
  "esit-uzak": [731, 122, 187],
  "esit-hasim": [0, 0, 0],
  "alt-yakin": [96, 2, 3],
  "alt-uzak": [41, 18, 6],
  "alt-hasim": [0, 0, 0],
};

const demo = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("style");

const form = (paragraphs: number) => ({ paragraphs, sends: paragraphs >= 3 });

export function previewStyleOverview(labelled: number): StyleOverview {
  const empty = demo === "empty" || labelled === 0;
  const cells: StyleCell[] = ROLES.flatMap((rol) =>
    CLOSENESS.map((yakinlik) => {
      const [chat, long, people] = COUNTS[`${rol}-${yakinlik}`];
      return { rol, yakinlik, chat: form(empty ? 0 : chat), long: form(empty ? 0 : long), people };
    }),
  );
  return { cells, self: form(empty ? 0 : 1_875), public: form(empty ? 0 : 342) };
}

export function previewStyleProgress(state: "idle" | "running" | "done", elapsedTicks: number, stale: boolean): StyleProgress {
  if (demo === "empty") return { labelled: 0, total: 0, skipped: 0, pending: 0, calls: 0 };
  const settled = STYLE_TOTAL - STYLE_SKIPPED - (stale ? 61 : 0);
  const labelled = state === "idle" ? 0 : state === "running" ? Math.min(STYLE_TOTAL - STYLE_SKIPPED, 1_920 + elapsedTicks * PER_TICK) : settled;
  const skipped = state === "idle" ? 0 : STYLE_SKIPPED;
  const pending = Math.max(0, STYLE_TOTAL - labelled - skipped);
  return { labelled, total: STYLE_TOTAL, skipped, pending, calls: Math.ceil(pending / 5) };
}

const recipients = new Map<string, string[]>();

export function stylePreview(cmd: string, args: Record<string, unknown> | undefined, labelled: number, resolve: (ids: string[]) => PersonRecord[], seed: () => string[], category: (id: string) => string | undefined): unknown {
  switch (cmd) {
    case "style_overview":
      return previewStyleOverview(labelled);
    case "writing_recipients_get": {
      const id = String(args?.id ?? "");
      if (!recipients.has(id)) {
        const ids = seed();
        const kind = category(id);
        recipients.set(id, kind === "mesaj" ? [ids[recipients.size % 2 === 0 ? 0 : 2]] : kind === "mektup" ? [ids[4], ids[0], ids[2]] : []);
      }
      return resolve(recipients.get(id) ?? []);
    }
    case "writing_recipients_set": {
      const ids = [...new Set((args?.personIds as string[] | undefined) ?? [])];
      const found = resolve(ids);
      recipients.set(String(args?.id ?? ""), found.map((p) => p.id));
      return found;
    }
    default:
      return NOT_STYLE;
  }
}
