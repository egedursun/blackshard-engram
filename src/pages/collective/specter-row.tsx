import { useState, type ReactNode } from "react";
import { Briefcase, ChevronDown, FlaskConical, Heart, Infinity as InfinityIcon, Loader2, Shapes, Trash2 } from "lucide-react";

import type { Specter, SpecterBook, SpecterPatch } from "@/lib/api";
import { t } from "@/i18n";
import { formatCredits } from "@/lib/format";
import { errorText } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { Toggle } from "@/components/chat/toggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SpecterAccess } from "./specter-access";
import { PriceInput } from "./specter-price";
import { specterName } from "./use-specters";

const ICONS = { legacy: InfinityIcon, bond: Heart, expert: Briefcase, probe: FlaskConical, custom: Shapes };

function Setting({ label, children, aside }: { label: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="grid gap-x-6 gap-y-2 px-5 py-4 sm:grid-cols-[160px_1fr]">
      <div className="flex items-start justify-between gap-3 sm:block">
        <p className="pt-0.5 text-[13px] font-medium text-foreground">{label}</p>
        {aside}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export function SpecterRow({
  specter,
  book,
  synced,
  busy,
  turning,
  onToggle,
  onPatch,
  onDelete,
}: {
  specter: Specter;
  book: SpecterBook;
  synced: boolean;
  busy: boolean;
  turning: boolean;
  onToggle: (on: boolean) => void;
  onPatch: (patch: SpecterPatch) => Promise<SpecterBook>;
  onDelete?: () => void;
}) {
  const L = t.collective.specters;
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [badPrice, setBadPrice] = useState(false);
  const Icon = ICONS[specter.kind];
  const name = specterName(specter);
  const kind = L.kinds[specter.kind];
  const panel = `specter-settings-${specter.id}`;
  const lit = specter.on && !book.paused;

  async function patch(next: SpecterPatch): Promise<boolean> {
    setSaving(true);
    setError(null);
    try {
      await onPatch(next);
      return true;
    } catch (err) {
      setError(errorText(err));
      return false;
    } finally {
      setSaving(false);
    }
  }

  const status = !specter.card ? (
    <Badge variant="outline">{L.noCard}</Badge>
  ) : specter.on ? (
    <Badge variant={book.paused ? "warning" : "success"}>{book.paused ? t.collective.tiles.specters.paused : L.on}</Badge>
  ) : (
    <Badge variant="outline">{L.off}</Badge>
  );

  return (
    <li className={cn("overflow-hidden rounded-2xl ring-1 ring-inset transition-colors", lit ? "bg-brand-violet/[0.05] ring-brand-violet/30" : "bg-card/40 ring-border/70")}>
      <div className="flex items-center gap-4 px-5 py-4">
        <span className={cn("grid size-11 shrink-0 place-items-center rounded-xl ring-1 ring-inset", lit ? "bg-brand-violet/15 text-brand-lavender ring-brand-violet/35" : "bg-accent/50 text-muted-foreground ring-border/60")}>
          <Icon className="size-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <h4 className="truncate text-[15px] font-semibold text-foreground">{name}</h4>
            {status}
          </div>
          <p className="mt-0.5 truncate text-[12.5px] leading-5 text-muted-foreground" title={kind.who}>
            {kind.who}
          </p>
          <p className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11.5px] text-muted-foreground tabular-nums">
            <span>{L.fields(specter.fields.length)}</span>
            {specter.mode && <span>{L.mode[specter.mode]}</span>}
            <span>{specter.priceMicro === 0 ? L.price.free : `${formatCredits(specter.priceMicro)} ${L.price.unit}`}</span>
            <span>{specter.everyone ? L.access.everyone : `${L.access.chosen} · ${specter.people.length}`}</span>
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {turning ? <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label={t.common.loading} /> : <Toggle hideLabel checked={specter.on} disabled={busy} onChange={onToggle} label={specter.on ? L.turnOff(name) : L.turnOn(name)} />}
          <Button variant="ghost" size="icon-sm" aria-expanded={open} aria-controls={panel} aria-label={`${L.settings}: ${name}`} title={L.settings} onClick={() => setOpen((o) => !o)}>
            <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} />
          </Button>
        </div>
      </div>

      {open && (
        <div id={panel} className="divide-y divide-border/50 border-t border-border/50 bg-background/20">
          {"rule" in kind && (
            <Setting label={L.create.sections}>
              <p className="text-[13px] leading-6 text-foreground/85">{kind.rule}</p>
            </Setting>
          )}
          <Setting label={L.mode.label}>
            <p className="text-[13px] leading-6 text-foreground/85">{specter.mode === null ? L.mode.legacyBody : specter.mode === "soft" ? L.mode.softBody : L.mode.hardBody}</p>
            {specter.kind === "custom" && <p className="mt-1 text-[11.5px] leading-4 text-muted-foreground">{L.mode.customFixed}</p>}
          </Setting>
          <Setting label={L.price.label}>
            <div className="flex flex-wrap items-center gap-2.5">
              <PriceInput id={`specter-${specter.id}-price`} micro={specter.priceMicro} step={book.priceStepMicro} label={`${L.price.label}: ${name}`} disabled={saving} onInvalid={setBadPrice} onCommit={(micro) => void patch({ priceMicro: micro ?? 0 })} />
              <span className="text-[12.5px] text-muted-foreground">{L.price.unit}</span>
              {saving && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
            </div>
            <p className={cn("mt-1.5 text-[11.5px] leading-4", badPrice ? "text-destructive" : specter.priceMicro === 0 ? "text-warning" : "text-muted-foreground")}>{badPrice ? L.price.bad : specter.priceMicro === 0 ? L.price.freeNote : L.price.paidNote}</p>
          </Setting>
          <Setting label={L.access.label}>
            <SpecterAccess specter={specter} step={book.priceStepMicro} synced={synced} busy={saving} onChange={patch} />
          </Setting>
          <Setting label={L.workspace.label}>
            <Toggle checked={specter.workspace && book.workspaceSupported} disabled={!book.workspaceSupported || saving} onChange={(on) => void patch({ workspace: on })} label={L.workspace.label} description={book.workspaceSupported ? L.workspace.body : L.workspace.unsupported} />
          </Setting>
          {error && (
            <p role="alert" className="px-5 py-3 text-[12.5px] leading-5 text-destructive">
              {error}
            </p>
          )}
          {onDelete && (
            <div className="flex justify-end px-5 py-3">
              <Button variant="ghost" onClick={onDelete} className="text-destructive hover:bg-destructive/10 hover:text-destructive">
                <Trash2 /> {L.custom.delete}
              </Button>
            </div>
          )}
        </div>
      )}
    </li>
  );
}
