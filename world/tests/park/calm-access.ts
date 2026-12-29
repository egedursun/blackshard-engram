import type { Vec3 } from "../../src/character/pose";
import { DEFAULT_BOOK } from "../../src/items/books";
import { bookSlot, rackSlot, sketchStack, D, type StockPick } from "../../src/anim/kits/park/calm-geo";

export { BUDGET, CUT, D, GROUND, HANDOVER, MAT_LIFT, MAT_TOP, TRIPS, budgetAt, inHand, pickOf, releaseAt, route, tripExit } from "../../src/anim/kits/park/calm-geo";

// Where the stock layer draws the copy a play takes (the house's default book when the play reads no BookView).
export function nearestOfSource(pick: StockPick, _id: string): Vec3 {
  if (pick.what === "book") return bookSlot(pick.source, pick.slot, { h: DEFAULT_BOOK.size.h, w: DEFAULT_BOOK.size.w }).at;
  if (pick.what === "sketch") return sketchStack(pick.source, D.bookShelf.sketchbook.count - 1).at;
  return rackSlot(pick.source, pick.slot).at;
}
