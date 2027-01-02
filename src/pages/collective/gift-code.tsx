import { useId, useLayoutEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { BadgeCheck, Check, Gift, Loader2 } from "lucide-react";

import type { CollectiveGift } from "@/lib/api";
import { t } from "@/i18n";
import { formatCredits } from "@/lib/format";
import { caretAfterFormat, formatGiftInput, giftShape } from "@/lib/gift-code";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const MAX_TYPED = 64;

export function GiftCodeRedeem({ redeem, onRedeemed, disabled = false }: { redeem: (code: string) => Promise<CollectiveGift>; onRedeemed: (gift: CollectiveGift) => void; disabled?: boolean }) {
  const G = t.collective.buy.gift;
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [added, setAdded] = useState<number | null>(null);
  const caret = useRef<number | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const action = useAction();
  const id = useId();
  const shape = giftShape(value);
  const problem = shape.kind === "wrongCheck" ? G.checkFailed : shape.kind === "badCharacter" ? G.badCharacter : shape.kind === "tooLong" ? G.tooLong : null;
  const ready = shape.kind === "valid";

  useLayoutEffect(() => {
    if (caret.current === null || !input.current) return;
    input.current.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  }, [value]);

  function change(e: ChangeEvent<HTMLInputElement>) {
    const raw = e.target.value.slice(0, MAX_TYPED);
    const next = formatGiftInput(raw);
    caret.current = caretAfterFormat(raw, e.target.selectionStart ?? raw.length, next);
    action.clear();
    setValue(next);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (shape.kind !== "valid" || action.busy) return;
    const code = shape.code;
    if (
      await action.run(async () => {
        const gift = await redeem(code);
        setAdded(gift.creditsMicro);
        onRedeemed(gift);
      })
    ) {
      setValue("");
      setOpen(false);
    }
  }

  if (!open) {
    return (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            setAdded(null);
            setOpen(true);
            requestAnimationFrame(() => input.current?.focus());
          }}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-md text-[12.5px] text-muted-foreground underline-offset-4 outline-none transition-colors hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Gift className="size-3.5" aria-hidden="true" />
          {G.link}
        </button>
        {added !== null && (
          <p role="status" className="animate-panel-in flex items-center gap-1.5 text-[12.5px] font-medium text-success">
            <BadgeCheck className="size-4" aria-hidden="true" />
            {G.added(formatCredits(added))}
          </p>
        )}
      </div>
    );
  }

  const note = action.error ?? problem;
  return (
    <form onSubmit={submit} className="animate-panel-in space-y-2">
      <label htmlFor={id} className="flex items-center gap-1.5 text-[12.5px] font-medium text-foreground">
        <Gift className="size-3.5 text-brand-lavender" aria-hidden="true" />
        {G.label}
      </label>
      <div className="flex gap-2 max-sm:flex-col">
        <div className="relative min-w-0 flex-1">
          <Input
            ref={input}
            id={id}
            value={value}
            onChange={change}
            placeholder={G.placeholder}
            autoComplete="off"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            inputMode="text"
            maxLength={MAX_TYPED}
            disabled={action.busy}
            aria-invalid={note ? true : undefined}
            aria-describedby={`${id}-note`}
            className={cn("h-10 pr-9 font-mono text-[13px] tracking-[0.06em] placeholder:tracking-normal", ready && "ring-success/50")}
          />
          {ready && (
            <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-success">
              <Check className="size-4" aria-hidden="true" />
              <span className="sr-only">{G.ready}</span>
            </span>
          )}
        </div>
        <div className="flex shrink-0 gap-2 max-sm:justify-end">
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setOpen(false);
              setValue("");
              action.clear();
            }}
            disabled={action.busy}
            className="h-10"
          >
            {t.common.cancel}
          </Button>
          <Button type="submit" variant="outline" disabled={!ready || action.busy} className="h-10 min-w-[96px]">
            {action.busy ? <Loader2 className="animate-spin" /> : null} {G.redeem}
          </Button>
        </div>
      </div>
      <p id={`${id}-note`} role={note ? "alert" : undefined} className={cn("min-h-5 text-[12px] leading-5", note ? "text-destructive" : "text-muted-foreground")}>
        {note ?? G.hint}
      </p>
    </form>
  );
}
