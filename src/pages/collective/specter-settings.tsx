import { useState, type ReactNode } from "react";
import { Check, Eye, EyeOff, Loader2, Trash2 } from "lucide-react";

import type { Specter, SpecterBook, SpecterMode, SpecterPatch } from "@/lib/api";
import { t } from "@/i18n";
import { errorText } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { Toggle } from "@/components/chat/toggle";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { SpecterAccess } from "./specter-access";
import { SpecterArt } from "./specter-art";
import { specterState } from "./specter-card";
import { PriceInput } from "./specter-price";
import { localized, specterName, useSpecterSchema } from "./use-specters";

function Block({ title, body, children, tone }: { title: string; body: string; children: ReactNode; tone?: "danger" }) {
  return (
    <section className={cn("rounded-2xl px-5 py-4 ring-1 ring-inset", tone === "danger" ? "bg-destructive/[0.04] ring-destructive/25" : "bg-card/40 ring-border/70")}>
      <h3 className={cn("text-[14px] font-semibold", tone === "danger" ? "text-destructive" : "text-foreground")}>{title}</h3>
      <p className="mt-0.5 mb-3.5 text-[12.5px] leading-5 text-muted-foreground">{body}</p>
      {children}
    </section>
  );
}

function ModeChoice({ mode, current, disabled, onPick }: { mode: SpecterMode; current: SpecterMode; disabled: boolean; onPick: (mode: SpecterMode) => void }) {
  const V = t.collective.specters.view;
  const chosen = mode === current;
  const shows = mode === "soft";
  return (
    <button
      type="button"
      role="radio"
      aria-checked={chosen}
      disabled={disabled}
      onClick={() => !chosen && onPick(mode)}
      className={cn(
        "flex min-w-0 flex-1 cursor-pointer flex-col gap-2 rounded-xl px-4 py-3.5 text-left outline-none ring-1 ring-inset transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed",
        chosen ? "bg-brand-violet/[0.1] ring-brand-violet/50" : "bg-background/40 ring-border/70 hover:ring-border",
      )}
    >
      <span className="flex items-center justify-between gap-2">
        <span className="flex items-baseline gap-2">
          <span className="text-[14px] font-semibold text-foreground">{V[mode].title}</span>
          <span className="text-[11.5px] text-muted-foreground">{V[mode].tag}</span>
        </span>
        <span className={cn("grid size-5 place-items-center rounded-full ring-1 ring-inset", chosen ? "bg-brand-violet text-white ring-brand-violet" : "ring-border")}>{chosen && <Check className="size-3" />}</span>
      </span>
      <span className="text-[12.5px] leading-5 text-muted-foreground">{V[mode].body}</span>
      <span className="mt-auto space-y-2 rounded-lg bg-background/50 px-3 py-2.5 ring-1 ring-inset ring-border/60">
        <span className="block text-[11px] text-muted-foreground">{V.piece}</span>
        <span className="flex flex-wrap gap-1.5">
          <span className="rounded-full bg-success/10 px-2 py-0.5 text-[11.5px] text-success ring-1 ring-inset ring-success/25">{V.open}</span>
          <span className="rounded-full bg-muted/60 px-2 py-0.5 text-[11.5px] text-muted-foreground ring-1 ring-inset ring-border/70">{V.closed}</span>
        </span>
        <span className={cn("flex items-center gap-1.5 text-[12px] font-medium", shows ? "text-success" : "text-muted-foreground")}>
          {shows ? <Eye className="size-3.5 shrink-0" /> : <EyeOff className="size-3.5 shrink-0" />}
          {shows ? V.shows : V.hides}
        </span>
      </span>
    </button>
  );
}

export function SpecterSettings({
  specter,
  book,
  synced,
  busy,
  turning,
  onClose,
  onToggle,
  onPatch,
  onDelete,
}: {
  specter: Specter | null;
  book: SpecterBook;
  synced: boolean;
  busy: boolean;
  turning: boolean;
  onClose: () => void;
  onToggle: (on: boolean) => void;
  onPatch: (patch: SpecterPatch) => Promise<unknown>;
  onDelete: () => void;
}) {
  const L = t.collective.specters;
  const V = L.view;
  const S = L.sections;
  const schema = useSpecterSchema();
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [badPrice, setBadPrice] = useState(false);

  async function patch(next: SpecterPatch, note?: string): Promise<boolean> {
    setSaving(true);
    setError(null);
    setSaved(null);
    try {
      await onPatch(next);
      setSaved(note ?? L.saved);
      return true;
    } catch (err) {
      setError(errorText(err));
      return false;
    } finally {
      setSaving(false);
    }
  }

  const open = specter !== null;
  const name = specter ? specterName(specter) : "";
  const state = specter ? specterState(specter, book) : "off";
  const total = schema?.presets.legacy.length ?? book.specters.find((s) => s.kind === "legacy")?.fields.length ?? 0;
  const chosen = new Set(specter?.fields ?? []);
  const sections = schema && specter?.kind === "custom" ? schema.sections.filter((s) => s.fields.some((f) => chosen.has(f.id))) : [];

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-[760px]">
        {specter && (
          <div className="min-h-0 overflow-y-auto scrollbar-thin">
            <div className="relative">
              <SpecterArt kind={specter.kind} seed={specter.id} className="block aspect-[16/6] w-full" />
              <span aria-hidden="true" className="pointer-events-none absolute inset-0 bg-gradient-to-t from-popover via-popover/30 to-transparent" />
              <div className="absolute inset-x-6 bottom-4 flex items-end justify-between gap-4">
                <div className="min-w-0">
                  <DialogTitle className="truncate text-[24px] font-semibold tracking-tight">{name}</DialogTitle>
                  <DialogDescription className="mt-1 text-[13px] text-foreground/75">{L.kinds[specter.kind].who}</DialogDescription>
                </div>
                <div className="flex shrink-0 items-center gap-3 rounded-full bg-background/70 py-1.5 pr-2 pl-3.5 ring-1 ring-inset ring-border/70 backdrop-blur">
                  <span className="text-[12px] text-foreground/85">{L.state[state]}</span>
                  {turning ? <Loader2 className="size-4 animate-spin text-muted-foreground" /> : <Toggle hideLabel checked={specter.on} disabled={busy} onChange={onToggle} label={specter.on ? L.turnOff(name) : L.turnOn(name)} />}
                </div>
              </div>
            </div>

            <div className="space-y-3 px-6 pt-2 pb-6">
              <div className="flex min-h-5 items-center justify-end text-[12px]" aria-live="polite">
                {saving ? (
                  <span className="flex items-center gap-1.5 text-muted-foreground">
                    <Loader2 className="size-3.5 animate-spin" /> {L.saving}
                  </span>
                ) : error ? (
                  <span role="alert" className="text-destructive">
                    {error}
                  </span>
                ) : saved ? (
                  <span className="flex items-center gap-1.5 text-success">
                    <Check className="size-3.5" /> {saved}
                  </span>
                ) : null}
              </div>

              <Block title={S.access.title} body={S.access.body}>
                <SpecterAccess specter={specter} step={book.priceStepMicro} synced={synced} busy={saving} onChange={(next) => patch(next)} />
              </Block>

              <Block title={S.price.title} body={S.price.body}>
                <div className="flex flex-wrap items-center gap-2.5">
                  <PriceInput id={`specter-${specter.id}-price`} micro={specter.priceMicro} step={book.priceStepMicro} label={`${S.price.title}: ${name}`} disabled={saving} onInvalid={setBadPrice} onCommit={(micro) => void patch({ priceMicro: micro ?? 0 })} />
                  <span className="text-[12.5px] text-muted-foreground">{L.price.unit}</span>
                </div>
                <p className={cn("mt-2 text-[12px] leading-5", badPrice ? "text-destructive" : specter.priceMicro === 0 ? "text-warning" : "text-muted-foreground")}>{badPrice ? L.price.bad : specter.priceMicro === 0 ? L.price.freeNote : L.price.paidNote}</p>
              </Block>

              <Block title={S.view.title} body={S.view.body}>
                {specter.mode === null ? (
                  <p className="rounded-xl bg-background/40 px-4 py-3 text-[13px] leading-5 text-foreground/85 ring-1 ring-inset ring-border/70">{V.legacy}</p>
                ) : (
                  <div>
                    <div role="radiogroup" aria-label={S.view.title} className="flex gap-2.5 max-sm:flex-col">
                      {(["soft", "hard"] as const).map((m) => (
                        <ModeChoice key={m} mode={m} current={specter.mode ?? "soft"} disabled={saving} onPick={(next) => void patch({ mode: next }, V.changed(L.mode[next]))} />
                      ))}
                    </div>
                  </div>
                )}
                <div className="mt-3.5 border-t border-border/50 pt-3.5">
                  <p className="text-[12.5px] text-foreground/85">{specter.kind === "legacy" ? V.allFields(total) : V.fields(specter.fields.length, total)}</p>
                  {"rule" in L.kinds[specter.kind] && specter.kind !== "legacy" && <p className="mt-1 text-[12px] leading-5 text-muted-foreground">{(L.kinds[specter.kind] as { rule: string }).rule}</p>}
                  {sections.length > 0 && (
                    <div className="mt-2.5">
                      <p className="mb-1.5 text-[11.5px] text-muted-foreground">{V.sections}</p>
                      <ul className="flex flex-wrap gap-1.5">
                        {sections.map((s) => {
                          const n = s.fields.filter((f) => chosen.has(f.id)).length;
                          return (
                            <li key={s.key} className="rounded-full bg-brand-violet/10 px-2.5 py-1 text-[11.5px] text-brand-lavender ring-1 ring-inset ring-brand-violet/25">
                              {localized(s.title)} <span className="text-brand-lavender/60 tabular-nums">{n}/{s.fields.length}</span>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}
                </div>
              </Block>

              <Block title={S.work.title} body={S.work.body}>
                <Toggle checked={specter.workspace && book.workspaceSupported} disabled={!book.workspaceSupported || saving} onChange={(on) => void patch({ workspace: on })} label={L.workspace.label} description={book.workspaceSupported ? L.workspace.body : L.workspace.unsupported} />
              </Block>

              {specter.kind === "custom" && (
                <Block title={S.danger.title} body={S.danger.body} tone="danger">
                  <Button variant="destructive" size="sm" onClick={onDelete} disabled={saving || busy}>
                    <Trash2 /> {S.danger.action}
                  </Button>
                </Block>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
