import type { Api } from "../panel/client";

export const MOTION_KEY = "engram-world-motion-teleport";

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function storeOf(win: Window | null): Store | null {
  try {
    return win?.localStorage ?? null;
  } catch {
    return null;
  }
}

export async function honourMotion(api: Pick<Api, "settings" | "changeSettings">, reduced: boolean, store: Store | null): Promise<"walk" | "teleport" | null> {
  const s = await api.settings();
  const switched = (() => {
    try {
      return store?.getItem(MOTION_KEY) === "1";
    } catch {
      return false;
    }
  })();
  const mark = (on: boolean) => {
    try {
      if (on) store?.setItem(MOTION_KEY, "1");
      else store?.removeItem(MOTION_KEY);
    } catch {
      return;
    }
  };
  if (reduced && s.walk_mode === "walk") {
    await api.changeSettings({ walk_mode: "teleport" });
    mark(true);
    return "teleport";
  }
  if (!reduced && switched) {
    mark(false);
    if (s.walk_mode === "teleport") {
      await api.changeSettings({ walk_mode: "walk" });
      return "walk";
    }
  }
  return null;
}
