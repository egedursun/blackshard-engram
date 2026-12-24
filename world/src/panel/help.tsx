import { Fragment } from "react";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog";
import { Keys } from "../ui/kbd";
import { cn } from "../ui/utils";
import { useTr } from "./hooks";
import { modKey, shiftKey } from "./keys";
import { keysOf, type ShortcutId } from "./shortcuts";
import type { Key } from "./strings";

export type Line = { label: Key; keys: string[][]; pair?: boolean };

export type Group = { title: Key; hint?: Key; lines: Line[] };

export type Row = { label: string; keys: string[][]; pair?: boolean };

export function ShortcutList({ rows, hint, roomy = false }: { rows: Row[]; hint?: string; roomy?: boolean }) {
  const tr = useTr();
  return (
    <>
      {hint && <p className={cn("text-[12px] leading-5 text-muted-foreground", roomy ? "-mt-1 mb-1" : "-mt-1 mb-2")}>{hint}</p>}
      <dl className={roomy ? "divide-y divide-border/50" : "space-y-1.5"}>
        {rows.map((l) => (
          <div key={l.label} className={cn("flex items-center justify-between", roomy ? "gap-4 py-2.5" : "gap-3")}>
            <dt className={cn("text-foreground/90", roomy ? "text-[13.5px]" : "text-[13px]")}>{l.label}</dt>
            <dd data-keys className="flex shrink-0 items-center gap-1.5">
              {l.keys
                .filter((ks) => ks.length)
                .map((ks, i) => (
                  <Fragment key={i}>
                    {i > 0 && !l.pair && <span className="text-[11px] text-muted-foreground">{tr("scOr")}</span>}
                    <Keys keys={ks} />
                  </Fragment>
                ))}
            </dd>
          </div>
        ))}
      </dl>
    </>
  );
}

export function shortcutGroups(): Group[] {
  const k = (id: ShortcutId) => [keysOf(id)];
  return [
    {
      title: "scGroupChat",
      lines: [
        { label: "scNew", keys: k("newChat") },
        { label: "scFocus", keys: k("focus") },
        { label: "scSearch", keys: k("search") },
        { label: "scSend", keys: [["↵"]] },
        { label: "scLine", keys: [[shiftKey(), "↵"]] },
        { label: "scNow", keys: [[modKey(), "↵"]] },
        { label: "scStop", keys: [["Esc"], keysOf("stop")] },
      ],
    },
    {
      title: "scGroupWindows",
      lines: [
        { label: "scActivity", keys: k("activity") },
        { label: "scSettings", keys: k("settings") },
        { label: "scHelp", keys: [["?"], [modKey(), "/"]] },
      ],
    },
    {
      title: "scGroupWorld",
      hint: "scWorldHint",
      lines: [
        { label: "scPan", keys: [["←"], ["↑"], ["↓"], ["→"]], pair: true },
        { label: "scZoomIn", keys: [["+"]] },
        { label: "scZoomOut", keys: [["−"]] },
        { label: "scFollow", keys: [["F"]] },
      ],
    },
    {
      title: "scGroupActivity",
      lines: [
        { label: "scMove", keys: [["↑"], ["↓"]], pair: true },
        { label: "scOpen", keys: [["↵"]] },
        { label: "scBack", keys: [["Esc"]] },
        { label: "scResize", keys: [["←"], ["→"]], pair: true },
      ],
    },
  ].filter((g) => g.lines.length > 0) as Group[];
}

export function ShortcutSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const tr = useTr();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[640px]">
        <div data-shortcuts className="flex min-h-0 flex-col">
          <div className="border-b border-border/70 px-6 pt-5 pr-14 pb-4">
            <DialogTitle>{tr("shortcutsTitle")}</DialogTitle>
            <DialogDescription className="mt-1">{tr("shortcutsBody")}</DialogDescription>
          </div>
          <div className="grid min-h-0 gap-6 overflow-y-auto px-6 py-5 scrollbar-thin sm:grid-cols-2">
            {shortcutGroups().map((g) => (
              <section key={g.title} data-shortcut-group={g.title} className={g.title === "scGroupChat" ? "sm:row-span-2" : undefined}>
                <h3 className="mb-2 text-[10.5px] font-medium tracking-[0.08em] text-muted-foreground uppercase">
                  {tr(g.title)}
                </h3>
                <ShortcutList rows={g.lines.map((l) => ({ label: tr(l.label), keys: l.keys, pair: l.pair }))} hint={g.hint && tr(g.hint)} />
              </section>
            ))}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
