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

export function ageOf(birth: string | null | undefined, now: number): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(birth ?? "");
  if (!m) return null;
  const today = new Date(now);
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  let age = today.getFullYear() - y;
  if (today.getMonth() + 1 < mo || (today.getMonth() + 1 === mo && today.getDate() < d)) age -= 1;
  return age >= 0 && age < 150 ? age : null;
}

export function aboutEngram(e: EngramView | null, lang: Lang, now: number): string {
  const kind = t(lang, "engramKind");
  const age = ageOf(e?.birth_date, now);
  return age === null ? kind : `${kind} · ${t(lang, "engramAge", { n: age })}`;
}

export function nameOf(c: PanelController): string {
  return engramOf(c)?.name?.trim() || "";
}

export function agentOf(c: PanelController): string {
  return nameOf(c) || c.tr("agent");
}
