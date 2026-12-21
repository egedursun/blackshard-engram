import { Gem, Loader2, ShieldAlert } from "lucide-react";

import type { EngraveStatus, Specter, SpecterBook, StyleProgress } from "@/lib/api";
import { t } from "@/i18n";
import { formatDecimal, formatInteger } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { SpecterArt } from "@/pages/collective/specter-art";
import { specterName } from "@/pages/collective/use-specters";

export interface CardsPlan {
  kind: "create" | "update" | "custom";
  main: boolean;
  specters: Pick<Specter, "id" | "kind" | "name" | "fields">[];
  custom?: string;
  totalFields: number;
  style: StyleProgress | null;
}

export function planCards(book: SpecterBook | null, status: EngraveStatus | null, draft?: Pick<Specter, "id" | "kind" | "name" | "fields">): CardsPlan {
  const others = (book?.specters ?? []).filter((s) => s.kind !== "legacy");
  const totalFields = book?.specters.find((s) => s.kind === "legacy")?.fields.length ?? 0;
  const fresh = Boolean(status?.card) && !status?.stale;
  const style = status?.style ?? null;
  if (draft) {
    return fresh ? { kind: "custom", main: false, specters: [draft], custom: draft.name ?? "", totalFields, style: null } : { kind: "custom", main: true, specters: [...others, draft], custom: draft.name ?? "", totalFields, style };
  }
  return { kind: status?.card ? "update" : "create", main: true, specters: others, totalFields, style };
}

function Row({ art, title, sub }: { art: React.ReactNode; title: string; sub: string }) {
  return (
    <li className="flex items-center gap-3 rounded-xl bg-background/40 p-2 pr-3 ring-1 ring-inset ring-border/60">
      <span className="block w-20 shrink-0 overflow-hidden rounded-lg ring-1 ring-inset ring-white/10">{art}</span>
      <span className="min-w-0">
        <span className="block truncate text-[13.5px] font-medium text-foreground">{title}</span>
        <span className="block truncate text-[11.5px] text-muted-foreground">{sub}</span>
      </span>
    </li>
  );
}

export function CardsConfirm({ plan, busy, error, onClose, onConfirm }: { plan: CardsPlan | null; busy?: boolean; error?: string | null; onClose: () => void; onConfirm: () => void }) {
  const C = t.chat.engrave.cards;
  const open = plan !== null;
  const fields = plan ? plan.specters.reduce((n, s) => n + s.fields.length, 0) : 0;
  const total = plan?.totalFields ?? 0;
  const times = total > 0 && plan?.main ? formatDecimal(Math.round((1 + fields / total) * 10) / 10) : null;
  const title = !plan ? "" : plan.kind === "custom" ? C.titleCustom(plan.custom ?? "") : plan.kind === "create" ? C.titleCreate : C.titleUpdate;
  return (
    <Dialog open={open} onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogContent className="max-w-[560px]">
        {plan && (
          <div className="flex min-h-0 flex-col">
            <div className="min-h-0 overflow-y-auto px-7 pt-7 pb-4 scrollbar-thin">
              <div className="flex items-start gap-4 pr-8">
                <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-brand-violet/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/30">
                  <Gem className="size-5" />
                </span>
                <div className="min-w-0 pt-0.5">
                  <DialogTitle className="text-[18px]">{title}</DialogTitle>
                  <DialogDescription className="mt-1 leading-6">{plan.main ? C.intro : C.customOnly}</DialogDescription>
                </div>
              </div>
              <p className="mt-5 mb-2 text-[12px] font-medium text-muted-foreground">{C.list}</p>
              <ul className="space-y-1.5">
                {plan.main && <Row art={<SpecterArt kind="legacy" className="block aspect-[16/9] w-full" />} title={C.main} sub={C.mainSub} />}
                {plan.specters.map((s) => (
                  <Row key={s.id} art={<SpecterArt kind={s.kind} seed={s.id} className="block aspect-[16/9] w-full" />} title={specterName(s as Specter)} sub={C.specterSub(s.fields.length)} />
                ))}
              </ul>
              <div className="mt-4 space-y-2.5 rounded-xl bg-warning/[0.06] px-4 py-3 ring-1 ring-inset ring-warning/25">
                {[plan.main ? C.mainPrivacy : null, plan.specters.length > 0 ? C.specterPrivacy : null].filter(Boolean).map((line) => (
                  <p key={line} className="flex gap-2.5 text-[12.5px] leading-5 text-foreground/85">
                    <ShieldAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
                    {line}
                  </p>
                ))}
              </div>
              <div className="mt-3 space-y-1 text-[12px] leading-5 text-muted-foreground">
                {times && <p>{C.cost(times)}</p>}
                {plan.main && plan.style && <p data-testid="cards-style">{plan.style.pending > 0 ? C.style(formatInteger(plan.style.pending), formatInteger(plan.style.calls)) : C.styleNone}</p>}
                {plan.kind === "update" && <p>{C.keep}</p>}
                {plan.main && <p>{t.chat.engrave.confirm.tags}</p>}
              </div>
            </div>
            <div className={cn("flex flex-wrap items-center justify-end gap-2 border-t border-border/60 px-7 py-4")}>
              {error && (
                <p role="alert" className="min-w-0 flex-1 text-[12.5px] leading-5 text-destructive">
                  {error}
                </p>
              )}
              <Button variant="ghost" onClick={onClose} disabled={busy}>
                {t.common.cancel}
              </Button>
              <Button onClick={onConfirm} disabled={busy}>
                {busy ? <Loader2 className="animate-spin" /> : <Gem />} {plan.kind === "update" ? C.update : C.create}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
