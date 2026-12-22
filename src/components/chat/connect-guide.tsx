import { ArrowRight, KeyRound, Sparkles } from "lucide-react";

import { t } from "@/i18n";
import { Monogram } from "@/components/chat/shared";

const OPTIONS = [
  { key: "claude", seed: "claude", label: "Claude Code" },
  { key: "codex", seed: "codex", label: "Codex" },
  { key: "grok", seed: "grok", label: "Grok Build" },
  { key: "api", seed: "api", label: "API" },
] as const;

export function ConnectGuide({ name, onConnect }: { name: string; onConnect: () => void }) {
  const L = t.chat.connectGuide;
  return (
    <div className="mx-auto flex max-w-[560px] flex-col items-center pt-10 text-center">
      <span className="relative grid size-14 place-items-center">
        <span className="absolute inset-0 rounded-2xl bg-gradient-to-br from-brand-violet/40 to-brand-cyan/30 blur-lg" />
        <span className="relative grid size-14 place-items-center rounded-2xl bg-card ring-1 ring-inset ring-white/10">
          <Sparkles className="size-6 text-brand-lavender" />
        </span>
      </span>
      <h2 className="mt-5 text-[20px] font-semibold tracking-tight text-foreground">{L.title(name)}</h2>
      <p className="mt-2 max-w-md text-[13.5px] leading-6 text-muted-foreground">{L.body}</p>
      <div className="mt-7 grid w-full gap-2.5 text-left">
        {OPTIONS.map((o) => (
          <button
            key={o.key}
            type="button"
            onClick={onConnect}
            className="group flex cursor-pointer items-center gap-3.5 rounded-xl text-left bg-background/40 px-4 py-3.5 ring-1 ring-inset ring-border/70 outline-none transition-colors hover:bg-accent/40 hover:ring-brand-violet/40 focus-visible:ring-2 focus-visible:ring-ring"
          >
            {o.key === "api" ? (
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand-violet/30 to-brand-cyan/20 text-brand-lavender ring-1 ring-inset ring-white/10">
                <KeyRound className="size-4" />
              </span>
            ) : (
              <Monogram label={o.label} seed={o.seed} />
            )}
            <span className="min-w-0 flex-1">
              <span className="block text-[14px] font-medium text-foreground">{L[o.key].title}</span>
              <span className="block text-[12.5px] leading-5 text-muted-foreground">{L[o.key].body}</span>
            </span>
            <ArrowRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
          </button>
        ))}
      </div>
      <p className="mt-5 text-[12px] text-muted-foreground">{L.footer}</p>
    </div>
  );
}
