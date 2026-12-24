import { describe, expect, it } from "vitest";

import { rig, snapshot } from "./rig";

const unreachable = { code: "world_closed_unreachable", tr: "BlackShard cevap vermiyor, evren kapalı.", en: "BlackShard isn't answering, so the world is closed." };

describe("the panel when the world closes (spec 8)", () => {
  it("says why the world is closed while the screen stays open and clears it when the world opens", async () => {
    const r = await rig();
    r.push(snapshot());
    expect(r.$("[data-warning]")).toBeNull();
    r.push({ type: "world_state", world_id: 1, name: "", open: false, reason: unreachable });
    expect(r.$("[data-warning]")!.textContent).toBe(unreachable.tr);
    r.push({ type: "world_state", world_id: 1, name: "", open: true, reason: null });
    expect(r.$("[data-warning]")).toBeNull();
    r.push(snapshot({ world: { world_id: 1, name: "", open: false, reason: unreachable } }));
    expect(r.$("[data-warning]")!.textContent).toBe(unreachable.tr);
  });
});
