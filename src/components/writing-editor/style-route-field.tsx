import { Feather, Gem, RotateCcw, UserRoundCheck } from "lucide-react";

import type { StyleChannel, StyleTarget } from "@/lib/api";
import { t } from "@/i18n";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import type { StyleChoice } from "@/components/writing-editor/form";

const CHANNELS: StyleChannel[] = ["chat", "long"];
const TARGETS: StyleTarget[] = ["self", "public", "recipient"];

export function StyleRouteField({ value, owner, onChange, disabled }: { value: StyleChoice; owner: boolean; onChange: (next: StyleChoice) => void; disabled?: boolean }) {
  const S = t.writings.editor.style;
  const chosen = value.channel !== null || value.target !== null;
  return (
    <section className="space-y-3 rounded-xl bg-background/40 px-4 py-3.5 ring-1 ring-inset ring-border/60">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <span className="flex items-center gap-2">
          <Feather className="size-4 text-brand-lavender" aria-hidden="true" />
          <span className="text-[13.5px] font-semibold text-foreground">{S.title}</span>
          {chosen ? (
            <Badge variant={owner ? "cyan" : "violet"}>
              {owner ? <UserRoundCheck className="size-3" aria-hidden="true" /> : <Gem className="size-3" aria-hidden="true" />}
              {owner ? S.byOwner : S.byEngrave}
            </Badge>
          ) : (
            <Badge variant="outline">{S.pending}</Badge>
          )}
        </span>
        {owner && (
          <Button variant="ghost" size="sm" disabled={disabled} onClick={() => onChange({ channel: null, target: null })}>
            <RotateCcw /> {S.reset}
          </Button>
        )}
      </div>
      <p className="text-[12px] leading-[1.45] text-muted-foreground">{S.hint}</p>
      <div className="grid gap-3 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center sm:gap-x-4">
        <span className="text-[12.5px] font-medium text-muted-foreground">{S.channel}</span>
        <Segmented<StyleChannel>
          value={value.channel ?? ("" as StyleChannel)}
          options={CHANNELS.map((c) => ({ value: c, label: S.channels[c] }))}
          onChange={(channel) => onChange({ channel, target: value.target ?? "self" })}
          label={S.channel}
          disabled={disabled}
        />
        <span className="text-[12.5px] font-medium text-muted-foreground">{S.target}</span>
        <Segmented<StyleTarget>
          value={value.target ?? ("" as StyleTarget)}
          options={TARGETS.map((c) => ({ value: c, label: S.targets[c] }))}
          onChange={(target) => onChange({ channel: value.channel ?? "long", target })}
          label={S.target}
          disabled={disabled}
        />
      </div>
    </section>
  );
}
