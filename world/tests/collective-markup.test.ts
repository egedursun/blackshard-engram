import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const source = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");

const BS = "../../src/";
const WORLD = "../src/ui/chat/collective/";

type Pair = { blackshard: [string, string]; world: [string, string]; extra?: Record<string, string> };

const PAIRS: Pair[] = [
  { blackshard: [`${BS}components/chat/collective/contact-frame.tsx`, "ContactFrame"], world: [`${WORLD}contact-frame.tsx`, "ContactFrame"] },
  { blackshard: [`${BS}components/chat/collective/transcript-dialog.tsx`, "TranscriptDialog"], world: [`${WORLD}contact-frame.tsx`, "ContactDialog"], },
  { blackshard: [`${BS}components/chat/collective/room-frame.tsx`, "RoomFrame"], world: [`${WORLD}room-frame.tsx`, "RoomFrame"] },
  { blackshard: [`${BS}components/chat/collective/transcript-dialog.tsx`, "TranscriptDialog"], world: [`${WORLD}room-frame.tsx`, "RoomDialog"] },
  { blackshard: [`${BS}pages/chat/room/room-parts.tsx`, "FaceStack"], world: [`${WORLD}room-frame.tsx`, "FaceStack"] },
  { blackshard: [`${BS}components/chat/collective/transcript-dialog.tsx`, "TranscriptEmpty"], world: [`${WORLD}room-frame.tsx`, "TranscriptEmpty"] },
  { blackshard: [`${BS}components/chat/collective/offers.tsx`, "StateBadge"], world: [`${WORLD}offers.tsx`, "StateBadge"] },
  { blackshard: [`${BS}components/chat/collective/offers.tsx`, "Spec"], world: [`${WORLD}offers.tsx`, "Spec"] },
  { blackshard: [`${BS}components/chat/collective/offers.tsx`, "Fact"], world: [`${WORLD}offers.tsx`, "Fact"] },
  { blackshard: [`${BS}components/chat/collective/offers.tsx`, "AcceptDialog"], world: [`${WORLD}offers.tsx`, "AcceptDialog"], extra: { "flex items-center gap-2 text-[12px] text-muted-foreground": "World's accept goes through BlackShard and says while it waits for the owner there", "size-3.5 animate-spin": "the spinner of that waiting line" } },
  { blackshard: [`${BS}components/chat/collective/offers.tsx`, "OfferCard"], world: [`${WORLD}offers.tsx`, "OfferCard"] },
  { blackshard: [`${BS}components/chat/collective/offers.tsx`, "OfferSlot"], world: [`${WORLD}offers.tsx`, "OfferSlot"], extra: { "max-w-2xl rounded-2xl bg-destructive/[0.06] px-3.5 py-3 ring-1 ring-inset ring-destructive/25": "World fetches offers from BlackShard and says when that failed, with a retry" } },
  { blackshard: [`${BS}components/chat/collective/offers.tsx`, "Pill"], world: [`${WORLD}offers.tsx`, "Pill"] },
  { blackshard: [`${BS}components/chat/collective/offers.tsx`, "OfferStateNote"], world: [`${WORLD}offers.tsx`, "OfferStateNote"] },
  { blackshard: [`${BS}components/chat/collective/rating.tsx`, "Stars"], world: [`${WORLD}rating.tsx`, "Stars"] },
  { blackshard: [`${BS}components/chat/collective/rating.tsx`, "RatingState"], world: [`${WORLD}rating.tsx`, "RatingState"] },
  { blackshard: [`${BS}components/chat/collective/rating.tsx`, "RatingPicker"], world: [`${WORLD}rating.tsx`, "RatingPicker"] },
  { blackshard: [`${BS}components/chat/collective/rating.tsx`, "RatingStrip"], world: [`${WORLD}rating.tsx`, "RatingStrip"] },
  { blackshard: [`${BS}pages/chat/talk/talk-parts.tsx`, "DeliveryNote"], world: [`${WORLD}talk-parts.tsx`, "DeliveryNote"] },
  { blackshard: [`${BS}pages/chat/talk/talk-parts.tsx`, "PeerBubble"], world: [`${WORLD}talk-parts.tsx`, "PeerBubble"] },
  { blackshard: [`${BS}pages/chat/talk/talk-parts.tsx`, "BlockButton"], world: [`${WORLD}report.tsx`, "BlockButton"] },
  { blackshard: [`${BS}pages/chat/talk/report-dialog.tsx`, "Labelled"], world: [`${WORLD}report.tsx`, "Labelled"] },
  {
    blackshard: [`${BS}pages/chat/talk/report-dialog.tsx`, "ReportButton"],
    world: [`${WORLD}report.tsx`, "ReportButton"],
    extra: { "flex min-h-40 w-full rounded-lg bg-input px-4 py-3 text-[15px] leading-7 text-foreground ring-1 ring-inset ring-border transition-[box-shadow] outline-none placeholder:text-muted-foreground/70 hover:ring-muted-foreground/40 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:ring-destructive/60 aria-invalid:focus-visible:ring-destructive/70": "BlackShard's Textarea, which World has no component for" },
  },
];

function body(text: string, name: string): string {
  const start = new RegExp(`\\n(?:export )?function ${name}\\b`).exec(text);
  if (!start) throw new Error(`no function ${name}`);
  const rest = text.slice(start.index + 1);
  const end = /\n(?:export )?(?:function|const|type|class) /.exec(rest.slice(1));
  return end ? rest.slice(0, end.index + 1) : rest;
}

function classes(text: string): string[] {
  return [...text.matchAll(/(?:className=\{?|cn\()\s*(?:cn\(\s*)?"([^"]+)"/g)].map((m) => m[1]);
}

describe("World's Collective components are BlackShard's markup", () => {
  for (const { blackshard, world, extra = {} } of PAIRS) {
    it(`${world[1]} has every class of BlackShard's ${blackshard[1]} and only World's listed additions`, () => {
      const theirs = classes(body(source(blackshard[0]), blackshard[1]));
      const mine = classes(body(source(world[0]), world[1]));
      expect(theirs.length, blackshard[1]).toBeGreaterThan(0);
      expect(theirs.filter((c) => !mine.includes(c)), blackshard[1]).toEqual([]);
      expect(mine.filter((c) => !theirs.includes(c) && !(c in extra)), world[1]).toEqual([]);
      for (const c of Object.keys(extra)) expect(mine, `${world[1]} still needs "${c}"`).toContain(c);
    });
  }

  it("TypedMessage is BlackShard's own message: the bubble of its UserMessage under the label line of its transcript", () => {
    const mine = classes(body(source(`${WORLD}talk-parts.tsx`), "TypedMessage"));
    const theirs = [...classes(source(`${BS}pages/chat/message-row.tsx`)), ...classes(body(source(`${BS}components/chat/collective/transcript-dialog.tsx`), "TranscriptDialog"))];
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.filter((c) => !theirs.includes(c))).toEqual([]);
  });

  it("never cuts a name, an amount or a state short on either side", () => {
    const cut = PAIRS.flatMap(({ blackshard, world }) =>
      [blackshard, world].flatMap(([file, name]) => classes(body(source(file), name)).filter((c) => c.split(/\s+/).some((t) => t === "truncate" || t.endsWith(":truncate"))).map((c) => `${file} ${name}: ${c}`)),
    );
    expect(cut).toEqual([]);
  });

  it("never shows a sliced raw id for a person on either side", () => {
    const files = [...new Set(PAIRS.flatMap(({ blackshard, world }) => [blackshard[0], world[0]]))];
    expect(files.flatMap((f) => (source(f).match(/\.peer\.slice\(/g) ?? []).map((m) => `${f}: ${m}`))).toEqual([]);
  });
});
