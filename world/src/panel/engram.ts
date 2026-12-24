import type { EngramView } from "../protocol";
import type { PanelController } from "./controller";
import { usePanel } from "./hooks";
import { t, type Lang } from "./strings";

export function engramOf(c: PanelController): EngramView | null {
  if (c.state.phase === "open") return c.state.connection?.engram ?? null;
  return c.ui.connections.length === 1 ? (c.ui.connections[0].engram ?? null) : null;
}

export function useEngram(): EngramView | null {
  return usePanel(engramOf);
}

export function aboutEngram(e: EngramView | null, lang: Lang): string {
  const kind = t(lang, "engramKind");
  const age = e?.age ?? null;
  return age === null ? kind : `${kind} · ${t(lang, "engramAge", { n: age })}`;
}

export function nameOf(c: PanelController): string {
  return engramOf(c)?.name?.trim() || "";
}

export function agentOf(c: PanelController): string {
  return nameOf(c) || c.tr("agent");
}
