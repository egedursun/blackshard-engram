import type { ReactNode } from "react";
import { Brain, Laptop, MessagesSquare, Repeat2, Wrench } from "lucide-react";

import { t } from "@/i18n";
import type { ChatSpecterOption, ChatSpecters } from "@/lib/use-chat-specters";
import { cn } from "@/lib/utils";
import { SpecterArt } from "@/pages/collective/specter-art";
import { Field, Radio } from "./fields";

function Tile({ selected, disabled, onSelect, art, title, body, state }: { selected: boolean; disabled?: boolean; onSelect: () => void; art: ReactNode; title: string; body: string; state?: string }) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      aria-disabled={disabled || undefined}
      disabled={disabled}
      onClick={onSelect}
      className={cn(
        "group flex w-full items-center gap-3 rounded-xl p-2.5 pr-3.5 text-left ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
        disabled ? "cursor-not-allowed bg-background/20 ring-border/40" : "cursor-pointer",
        !disabled && (selected ? "bg-brand-violet/[0.1] ring-brand-violet/55" : "bg-background/40 ring-border/60 hover:bg-accent/40"),
      )}
    >
      <span className={cn("relative aspect-[16/10] w-[72px] shrink-0 overflow-hidden rounded-lg ring-1 ring-inset ring-white/10", disabled && "opacity-45 grayscale-[0.6]")}>{art}</span>
      <span className="min-w-0 flex-1">
        <span className={cn("block truncate text-[13.5px] font-semibold", disabled ? "text-muted-foreground" : "text-foreground")}>{title}</span>
        <span className="mt-0.5 line-clamp-2 text-[12px] leading-4 text-muted-foreground" title={body}>{body}</span>
        {state && <span className="mt-1 inline-flex rounded-md bg-accent/70 px-1.5 py-px text-[10.5px] font-medium text-muted-foreground">{state}</span>}
      </span>
      {!disabled && <Radio selected={selected} />}
    </button>
  );
}

function DefaultArt() {
  return (
    <span className="absolute inset-0 grid place-items-center bg-[radial-gradient(120%_120%_at_30%_20%,color-mix(in_oklab,var(--brand-violet),transparent_55%),transparent_60%),radial-gradient(120%_120%_at_80%_90%,color-mix(in_oklab,var(--brand-cyan),transparent_65%),transparent_60%)] bg-[#06070f]">
      <MessagesSquare className="size-5 text-white/85" />
    </span>
  );
}

function Point({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg bg-brand-violet/12 text-brand-lavender ring-1 ring-inset ring-brand-violet/25 [&_svg]:size-3.5">{icon}</span>
      <span className="min-w-0 text-[12.5px] leading-5 text-muted-foreground">{children}</span>
    </li>
  );
}

function WhileOn({ option }: { option: ChatSpecterOption }) {
  const L = t.chat.settings.specter;
  return (
    <section className="space-y-3 rounded-2xl bg-brand-violet/[0.05] p-4 ring-1 ring-inset ring-brand-violet/25">
      <h3 className="text-[13.5px] font-semibold text-foreground">{L.whileOn(option.name)}</h3>
      <ul className="space-y-2.5">
        <Point icon={<Brain />}>{L.memory}</Point>
        <Point icon={<Wrench />}>{option.workspace ? L.toolsOn : L.toolsOff}</Point>
        <Point icon={<Laptop />}>{L.local}</Point>
        <Point icon={<Repeat2 />}>{L.midway}</Point>
      </ul>
    </section>
  );
}

export function SpecterTab({ value, onChange, specters }: { value: string; onChange: (id: string) => void; specters: ChatSpecters }) {
  const L = t.chat.settings.specter;
  const K = t.collective.specters.kinds;
  const chosen = value ? specters.find(value) : null;
  return (
    <div className="space-y-6">
      <Field title={L.title} description={L.body}>
        {specters.loaded && !specters.engraved && <p className="rounded-xl bg-warning/[0.07] px-3.5 py-2.5 text-[12.5px] leading-5 text-warning ring-1 ring-inset ring-warning/25">{L.noEngrave}</p>}
        <div role="listbox" aria-label={L.title} className="grid grid-cols-1 gap-2">
          <Tile selected={!chosen} onSelect={() => onChange("")} art={<DefaultArt />} title={L.defaultName} body={L.defaultBody} />
          {specters.options.map((option) => (
            <Tile
              key={option.id}
              selected={chosen?.id === option.id}
              disabled={!option.ready}
              onSelect={() => onChange(option.id)}
              art={<SpecterArt kind={option.kind} seed={option.id} className="absolute inset-0 size-full" />}
              title={option.name}
              body={K[option.kind].who}
              state={option.ready ? undefined : specters.engraved ? L.noCard : undefined}
            />
          ))}
        </div>
        {specters.engraved && specters.options.some((o) => !o.ready) && <p className="text-[12px] text-muted-foreground">{L.noCardHint}</p>}
      </Field>
      {chosen && <WhileOn option={chosen} />}
    </div>
  );
}
