import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog";
import { Keys } from "../ui/kbd";
import { useTr } from "./hooks";
import { modKey, shiftKey } from "./keys";
import { keysOf, type ShortcutId } from "./shortcuts";
import type { Key } from "./strings";

export type Line = { label: Key; keys: string[][] };

export function shortcutGroups(): { title: Key; lines: Line[] }[] {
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
        { label: "scHelp", keys: [["?"], keysOf("help").length ? [modKey(), "/"] : []] },
      ],
    },
    {
      title: "scGroupActivity",
      lines: [
        { label: "scMove", keys: [["↑"], ["↓"]] },
        { label: "scOpen", keys: [["↵"]] },
        { label: "scBack", keys: [["Esc"]] },
        { label: "scResize", keys: [["←"], ["→"]] },
      ],
    },
  ];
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
              <section key={g.title} className={g.title === "scGroupChat" ? "sm:row-span-2" : undefined}>
                <h3 className="mb-2 text-[10.5px] font-medium tracking-[0.08em] text-muted-foreground uppercase">{tr(g.title)}</h3>
                <dl className="space-y-1.5">
                  {g.lines.map((l) => (
                    <div key={l.label} className="flex items-center justify-between gap-3">
                      <dt className="text-[13px] text-foreground/90">{tr(l.label)}</dt>
                      <dd className="flex shrink-0 items-center gap-1.5">
                        {l.keys
                          .filter((ks) => ks.length)
                          .map((ks, i) => (
                            <Keys key={i} keys={ks} />
                          ))}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
