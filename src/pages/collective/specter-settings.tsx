import { useEffect, useState, type ReactNode } from "react";
import { Check, Loader2, Trash2 } from "lucide-react";

import { api, type Specter, type SpecterBook, type SpecterPatch } from "@/lib/api";
import { Markdown } from "@/components/chat/markdown";
import { t } from "@/i18n";
import { errorText } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { Toggle } from "@/components/chat/toggle";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { SpecterAccess } from "./specter-access";
import { ModePicker } from "./specter-mode";
import { SpecterArt } from "./specter-art";
import { specterState } from "./specter-card";
import { PriceInput } from "./specter-price";
import { localized, specterName, useSpecterSchema } from "./use-specters";
import { ABOUT_MAX, ABOUT_MIN } from "./specter-create-dialog";
import { Textarea } from "@/components/ui/textarea";
import { describeSpecter } from "@/components/chat/collective/shared";

function Block({ title, body, children, tone }: { title: string; body: string; children: ReactNode; tone?: "danger" }) {
  return (
    <section className={cn("rounded-2xl px-5 py-4 ring-1 ring-inset", tone === "danger" ? "bg-destructive/[0.04] ring-destructive/25" : "bg-card/40 ring-border/70")}>
      <h3 className={cn("text-[14px] font-semibold", tone === "danger" ? "text-destructive" : "text-foreground")}>{title}</h3>
      <p className="mt-0.5 mb-3.5 text-[12.5px] leading-5 text-muted-foreground">{body}</p>
      {children}
    </section>
  );
}

function AboutBlock({ specter, onDescribe }: { specter: Specter; onDescribe: (text: string) => Promise<unknown> }) {
  const A = t.collective.specters.sections.about;
  const C = t.collective.specters.create;
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const about = describeSpecter(specter.kind, specter.description);
  if (about) {
    return (
      <>
        <p className="rounded-xl bg-background/40 px-4 py-3 text-[13px] leading-[1.6] text-foreground/90 ring-1 ring-inset ring-border/70">{about}</p>
        <p className="mt-2 text-[11.5px] leading-4 text-muted-foreground">{specter.kind === "custom" ? A.fixed : A.preset}</p>
      </>
    );
  }
  const count = [...text.trim()].length;
  const save = async () => {
    if (count < ABOUT_MIN) return setError(C.needAbout(ABOUT_MIN));
    setBusy(true);
    setError(null);
    try {
      await onDescribe(text.trim());
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-2">
      <p className="rounded-xl bg-warning/[0.06] px-4 py-2.5 text-[12.5px] leading-5 text-foreground/85 ring-1 ring-inset ring-warning/25">{A.missing}</p>
      <Textarea value={text} maxLength={ABOUT_MAX} rows={3} placeholder={C.aboutPlaceholder} disabled={busy} onChange={(e) => setText(e.target.value.replace(/\n/g, " "))} aria-label={A.title} className="resize-none text-[13.5px] leading-[1.55]" />
      <div className="flex flex-wrap items-center gap-3">
        <span className={cn("text-[11.5px] tabular-nums", count < ABOUT_MIN ? "text-muted-foreground" : "text-success")}>{C.aboutCount(count, ABOUT_MIN, ABOUT_MAX)}</span>
        <p role={error ? "alert" : undefined} className="min-w-0 flex-1 text-[12px] text-destructive">
          {error}
        </p>
        <Button type="button" size="sm" disabled={busy || count < ABOUT_MIN} onClick={() => void save()}>
          {busy ? <Loader2 className="animate-spin" /> : <Check />} {A.save}
        </Button>
      </div>
    </div>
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
  onToggle,
  onPatch,
  onDescribe,
  onDelete,
}: {
  specter: Specter | null;
  book: SpecterBook;
  stale: boolean;
  synced: boolean;
  busy: boolean;
  turning: boolean;
  onClose: () => void;
  onToggle: (on: boolean) => void;
  onPatch: (patch: SpecterPatch) => Promise<unknown>;
  onDescribe: (text: string) => Promise<unknown>;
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
  const [card, setCard] = useState<string | null | undefined>(undefined);
  const [showCard, setShowCard] = useState(false);
  const cardId = specter?.id ?? null;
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
              <SpecterArt kind={specter.kind} seed={specter.id} className="block aspect-[16/6] w-full" />
              <span aria-hidden="true" className="pointer-events-none absolute inset-0 bg-gradient-to-t from-popover via-popover/30 to-transparent" />
              <div className="absolute inset-x-6 bottom-4 flex items-end justify-between gap-4">
                <div className="min-w-0">
                  <DialogTitle className="truncate text-[24px] font-semibold tracking-tight">{name}</DialogTitle>
                  <DialogDescription className="mt-1 text-[13px] text-foreground/75">{L.kinds[specter.kind].who}</DialogDescription>
                </div>
                <div className="flex shrink-0 items-center gap-3 rounded-full bg-background/70 py-1.5 pr-2 pl-3.5 ring-1 ring-inset ring-border/70 backdrop-blur">
                  <span className={cn("text-[12px]", state === "unreachable" ? "font-medium text-warning" : "text-foreground/85")}>{L.state[state]}</span>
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

              <Block title={S.about.title} body={S.about.body}>
                <AboutBlock specter={specter} onDescribe={onDescribe} />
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
