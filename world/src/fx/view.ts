import { DEFAULT_VIEW, type MarkView } from "./marks";

const state = { perPx: DEFAULT_VIEW.perPx };

export function setFxView(view: Pick<MarkView, "perPx">): void {
  state.perPx = view.perPx;
}

export function fxPerPx(): number {
  return state.perPx;
}
