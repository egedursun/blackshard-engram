export function Suggestions({ items, disabled = false, onPick }: { items: string[]; disabled?: boolean; onPick: (text: string) => void }) {
  return (
    <div className="mt-8 grid w-full gap-2.5 sm:grid-cols-2">
      {items.map((s) => (
        <button
          key={s}
          type="button"
          data-starter
          disabled={disabled}
          onClick={() => onPick(s)}
          className="cursor-pointer rounded-xl bg-background/40 px-4 py-3 text-left text-[13px] leading-5 text-foreground/85 ring-1 ring-inset ring-border/70 outline-none transition-colors hover:bg-accent/50 hover:ring-brand-violet/40 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-background/40 disabled:hover:ring-border/70"
        >
          {s}
        </button>
      ))}
    </div>
  );
}
