import { act, fireEvent, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ResearchTrace } from "@/components/chat/trace/research-trace";
import type { ChatToolBlock } from "@/lib/api";
import { Trace, type TraceStep } from "../../src/ui/chat/trace";
import { shape, sideBySide } from "./side";
import { json, STEPS } from "./trace-steps";


function stepOf(b: ChatToolBlock): TraceStep {
  return { id: Number(b.id), name: b.name, title: b.name, status: b.status, took: null, input: json(b.input), result: b.result ?? null, shortened: false };
}

const noData = (name: string) => name.startsWith("data-");

function compare(blackshard: Element, world: Element) {
  expect(shape(world, noData).join("\n")).toBe(shape(blackshard, noData).join("\n"));
}

async function both(blocks: ChatToolBlock[], live = false) {
  const sides = sideBySide(<ResearchTrace blocks={blocks} photos={new Map()} live={live} />, <Trace steps={blocks.map(stepOf)} live={live} />);
  await act(async () => {});
  return sides;
}

async function click(el: Element) {
  await act(async () => fireEvent.click(el));
}

describe("the tool steps of an answer look and open the same in World's chat as in BlackShard's", () => {
  it("shows the same folded header for a mixed run", async () => {
    const sides = await both(STEPS);
    compare(sides.blackshard, sides.world);
  });

  it("opens to the same steps, and every step opens to the same details", async () => {
    const sides = await both(STEPS);
    await click(within(sides.blackshard).getAllByRole("button")[0]);
    await click(within(sides.world).getAllByRole("button")[0]);
    compare(sides.blackshard, sides.world);
    const count = within(sides.blackshard).getAllByRole("listitem").filter((li) => li.parentElement?.tagName === "OL").length;
    expect(count).toBe(STEPS.length);
    for (let i = 0; i < count; i++) {
      const b = within(sides.blackshard).getAllByRole("listitem").filter((li) => li.parentElement?.tagName === "OL")[i];
      const w = within(sides.world).getAllByRole("listitem").filter((li) => li.parentElement?.tagName === "OL")[i];
      await click(within(b).getAllByRole("button")[0]);
      await click(within(w).getAllByRole("button")[0]);
      compare(b, w);
    }
    for (const seen of ["Turlar gün doğumunda başlar.", "toplam 8", "Kapadokya gezisi", "ls -la ~/Belgeler", "document index is not ready"]) expect(sides.world.textContent).toContain(seen);
  });

  for (const b of STEPS) {
    it(`${b.name} (${b.status}) alone reads the same`, async () => {
      const sides = await both([b]);
      compare(sides.blackshard, sides.world);
    });
  }

  it("says the same while a step is still running", async () => {
    const running: ChatToolBlock[] = [STEPS[0], { type: "tool", id: "10", name: "memory_search", status: "running", input: { query: "balon" } }];
    const sides = await both(running, true);
    compare(sides.blackshard, sides.world);
  });
});
