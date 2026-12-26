import { useEffect, useState, type ReactNode } from "react";
import { ArrowRight, Check, Loader2, SquareTerminal, Trash2 } from "lucide-react";

import { api, type Specter, type SpecterBook, type SpecterPatch } from "@/lib/api";
import { Markdown } from "@/components/chat/markdown";
import { t } from "@/i18n";
import { errorText } from "@/lib/use-action";
import { requestSettings } from "@/lib/settings-request";
import type { PageKey } from "@/shell/app-shell";
import { cn } from "@/lib/utils";
import { Toggle } from "@/components/chat/toggle";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { SpecterAccess } from "./specter-access";
import { ModePicker } from "./specter-mode";
import { SpecterArt } from "./specter-art";
import { specterState } from "./specter-card";
import { PriceInput } from "./specter-price";
import { PricingGuideField } from "./pricing-guide";
import { localized, specterName, useSpecterSchema } from "./use-specters";
import { describeSpecter } from "@/components/chat/collective/shared";

function Block({ title, body, children, tone }: { title: string; body: string; children: ReactNode; tone?: "danger" }) {
  return (
    <section className={cn("rounded-2xl px-4 py-4 ring-1 ring-inset md:px-5", tone === "danger" ? "bg-destructive/[0.04] ring-destructive/25" : "bg-card/40 ring-border/70")}>
      <h3 className={cn("text-[14px] font-semibold", tone === "danger" ? "text-destructive" : "text-foreground")}>{title}</h3>
      <p className="mt-0.5 mb-3.5 text-[12.5px] leading-5 text-muted-foreground">{body}</p>
      {children}
    </section>
  );
}

const SYSTEM = "system";

function useSystemTools(active: boolean) {
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    if (!active) return;
    let live = true;
    const load = () =>
      api.toolsList().then(
        (list) => live && setOn(list.find((s) => s.id === SYSTEM)?.enabled ?? false),
        () => live && setOn(null),
      );
    void load();
    const off = api.onToolsChanged(() => void load());
    return () => {
      live = false;
      void off.then((f) => f());
    };
  }, [active]);
  return [on, setOn] as const;
}

function SystemOff({ onEnabled, onOpenTools }: { onEnabled: () => void; onOpenTools?: () => void }) {
  const W = t.collective.specters.workspace.systemOff;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const enable = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.toolsSetEnabled(SYSTEM, true);
      onEnabled();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div role="status" className="mt-3.5 flex gap-3 rounded-xl bg-warning/[0.07] px-3.5 py-3 ring-1 ring-inset ring-warning/25">
      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-warning/12 text-warning ring-1 ring-inset ring-warning/25">
        <SquareTerminal className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-semibold text-foreground">{W.title}</p>
        <p className="mt-0.5 text-[12.5px] leading-5 text-muted-foreground">{W.body}</p>
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => void enable()} disabled={busy} className="h-8">
            {busy ? <Loader2 className="animate-spin" /> : <SquareTerminal />} {W.enable}
          </Button>
          {onOpenTools && (
            <Button size="sm" variant="ghost" onClick={onOpenTools} className="h-8 text-muted-foreground hover:text-foreground">
              {W.settings} <ArrowRight />
            </Button>
          )}
        </div>
        <p className="mt-2 text-[11.5px] leading-4 text-muted-foreground">{W.note}</p>
        {error && (
          <p role="alert" className="mt-1.5 text-[11.5px] leading-4 text-destructive">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}

function AboutBlock({ specter }: { specter: Specter }) {
  const A = t.collective.specters.sections.about;
  const about = describeSpecter(specter.kind, specter.description);
  return (
    <>
      <p className="rounded-xl bg-background/40 px-4 py-3 text-[13px] leading-[1.6] text-foreground/90 ring-1 ring-inset ring-border/70">{about ?? "—"}</p>
      <p className="mt-2 text-[11.5px] leading-4 text-muted-foreground">{specter.kind === "custom" ? A.fixed : A.preset}</p>
    </>
  );
}

export function SpecterSettings({
  specter,
  book,
  stale,
  synced,
  busy,
  turning,
  onClose,
  lock = null,
  onToggle,
  onPatch,
  onDelete,
  onNavigate,
}: {
  specter: Specter | null;
  book: SpecterBook;
  stale: boolean;
  synced: boolean;
  busy: boolean;
  turning: boolean;
  onClose: () => void;
  lock?: { reason: string } | null;
  onToggle: (on: boolean) => void;
  onPatch: (patch: SpecterPatch) => Promise<unknown>;
  onDelete: () => void;
  onNavigate?: (page: PageKey) => void;
}) {
  const L = t.collective.specters;
  const V = L.view;
  const S = L.sections;
  const schema = useSpecterSchema();
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [badPrice, setBadPrice] = useState(false);
  const [card, setCard] = useState<string | null | undefined>(undefined);
  const [showCard, setShowCard] = useState(false);
  const cardId = specter?.id ?? null;
  const working = Boolean(specter?.workspace && book.workspaceSupported);
  const [systemOn, setSystemOn] = useSystemTools(working);
  const hasCard = specter?.card ?? false;
  useEffect(() => {
    setShowCard(false);
    setCard(undefined);
    if (!cardId || !hasCard) return;
    let cancelled = false;
    api.spectersCard(cardId).then(
      (text) => !cancelled && setCard(text),
      () => !cancelled && setCard(null),
    );
    return () => {
      cancelled = true;
    };
  }, [cardId, hasCard]);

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
              <SpecterArt kind={specter.kind} seed={specter.id} className="block aspect-[16/9] w-full md:aspect-[16/6]" />
              <span aria-hidden="true" className="pointer-events-none absolute inset-0 bg-gradient-to-t from-popover via-popover/45 to-transparent" />
              <div className="absolute inset-x-4 bottom-3 flex items-end justify-between gap-4 md:inset-x-6 md:bottom-4">
                <div className="min-w-0">
                  <DialogTitle className="truncate text-[24px] font-semibold tracking-tight">{name}</DialogTitle>
                  <DialogDescription className="mt-1 text-[13px] text-foreground/75">{L.kinds[specter.kind].who}</DialogDescription>
                </div>
                <div className="flex shrink-0 items-center gap-3 rounded-full bg-background/70 py-1.5 pr-2 pl-3.5 ring-1 ring-inset ring-border/70 backdrop-blur max-md:hidden">
                  <span className={cn("text-[12px]", state === "unreachable" ? "font-medium text-warning" : "text-foreground/85")}>{L.state[state]}</span>
                  {turning ? <Loader2 className="size-4 animate-spin text-muted-foreground" /> : <Toggle hideLabel checked={specter.on && !lock} disabled={busy || !!lock} onChange={onToggle} label={lock ? L.adminLock.label : specter.on ? L.turnOff(name) : L.turnOn(name)} />}
                </div>
              </div>
            </div>
            <div className="mx-4 mt-2 flex items-center justify-between gap-3 rounded-xl bg-card/50 py-2.5 pr-2.5 pl-4 ring-1 ring-inset ring-border/70 md:hidden">
              <span className={cn("min-w-0 text-[13px]", state === "unreachable" ? "font-medium text-warning" : "text-foreground/85")}>{L.state[state]}</span>
              {turning ? <Loader2 className="size-4 animate-spin text-muted-foreground" /> : <Toggle hideLabel checked={specter.on && !lock} disabled={busy || !!lock} onChange={onToggle} label={lock ? L.adminLock.label : specter.on ? L.turnOff(name) : L.turnOn(name)} />}
            </div>

            <div className="space-y-3 px-4 pt-2 pb-6 md:px-6">
              {lock && (
                <div role="status" className="mt-2 rounded-xl bg-destructive/[0.07] px-4 py-3 ring-1 ring-inset ring-destructive/25">
                  <p className="text-[13px] font-medium text-foreground">{L.adminLock.label}</p>
                  <p className="mt-0.5 text-[12.5px] leading-5 text-foreground/80">{L.adminLock.body}</p>
                  <p className="mt-0.5 text-[12.5px] leading-5 text-destructive">{L.adminLock.reason(lock.reason)}</p>
                </div>
              )}
              <div className={cn("flex items-center justify-end text-[12px]", !saving && !error && !saved && "sr-only")} aria-live="polite">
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

              <Block title={S.about.title} body={S.about.body}>
                <AboutBlock specter={specter} />
              </Block>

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
                  <ModePicker value={specter.mode} disabled={saving} onChange={(next) => void patch({ mode: next }, V.changed(V[next].title))} />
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

              <Block title={L.card.title} body={specter.kind === "legacy" ? L.card.legacy : L.card.body}>
                {!specter.card ? (
                  <p className="text-[12.5px] text-muted-foreground">{L.card.empty}</p>
                ) : (
                  <div className="space-y-2.5">
                    {stale && <p className="text-[12px] text-warning">{L.card.stale}</p>}
                    {card === "" ? (
                      <p className="text-[12.5px] text-muted-foreground">{L.card.blank}</p>
                    ) : (
                      <Button variant="outline" size="sm" onClick={() => setShowCard((v) => !v)} aria-expanded={showCard} disabled={card === undefined}>
                        {card === undefined ? <Loader2 className="animate-spin" /> : null} {showCard ? L.card.hide : L.card.show}
                      </Button>
                    )}
                    {showCard && card && (
                      <div className="max-h-[360px] overflow-y-auto rounded-xl bg-background/50 px-4 py-3 ring-1 ring-inset ring-border/60 scrollbar-thin">
                        <Markdown text={card} className="text-[13px]" />
                      </div>
                    )}
                  </div>
                )}
              </Block>

              <Block title={S.work.title} body={S.work.body}>
                <Toggle checked={specter.workspace && book.workspaceSupported} disabled={!book.workspaceSupported || saving} onChange={(on) => void patch({ workspace: on })} label={L.workspace.label} description={book.workspaceSupported ? L.workspace.body : L.workspace.unsupported} />
                {working && systemOn === false && (
                  <SystemOff
                    onEnabled={() => setSystemOn(true)}
                    onOpenTools={
                      onNavigate &&
                      (() => {
                        requestSettings("tools");
                        onClose();
                        onNavigate("chat");
                      })
                    }
                  />
                )}
                {working && (
                  <div className="mt-3.5 border-t border-border/50 pt-3.5">
                    <PricingGuideField specterId={specter.id} name={name} disabled={saving} />
                  </div>
                )}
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
