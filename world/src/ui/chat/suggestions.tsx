import { Sparkles } from "lucide-react";

export function Suggestions({ title, items, onPick }: { title: string; items: string[]; onPick: (text: string) => void }) {
  return (
    <div className="w-full">
      <p className="mb-2.5 text-[11px] font-medium tracking-[0.08em] text-muted-foreground/80 uppercase">{title}</p>
      <ul className="grid gap-2">
        {items.map((text) => (
          <li key={text}>
            <button
              type="button"
              data-starter
              onClick={() => onPick(text)}
              className="group flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-xl bg-background/40 px-3.5 py-2.5 text-left text-[13px] text-foreground/85 ring-1 ring-inset ring-border/70 outline-none transition-[background-color,box-shadow,color,scale] duration-150 hover:bg-accent/60 hover:text-foreground hover:ring-brand-violet/35 focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.99]"
            >
              <Sparkles className="size-3.5 shrink-0 text-brand-lavender/80 transition-colors group-hover:text-brand-lavender" aria-hidden="true" />
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{text}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
