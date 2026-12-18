import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Loader2 } from "lucide-react";

import { t } from "@/i18n";
import { api, type TalkPerson } from "@/lib/api";
import { fold, initialOf } from "@/lib/people";
import { usePaged } from "@/lib/use-paged";
import { cn } from "@/lib/utils";
import { ShardAvatar } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";

const PAGE = 5;

export function PersonPicker({
  inputId,
  label,
  action,
  actionIcon,
  include,
  disabled = false,
  hint,
  autoFocus = false,
  onPick,
}: {
  inputId: string;
  label: ReactNode;
  action: string;
  actionIcon?: ReactNode;
  include: (person: TalkPerson) => boolean;
  disabled?: boolean;
  hint?: string;
  autoFocus?: boolean;
  onPick: (peer: string) => Promise<void>;
}) {
  const T = t.chat.talk;
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [people, setPeople] = useState<TalkPerson[] | null>(null);
  useEffect(() => {
    let live = true;
    api.collectivePeople().then(
      (list) => live && setPeople(list.filter((p) => !p.blocked)),
      () => live && setPeople([]),
    );
    return () => {
      live = false;
    };
  }, []);
  const query = fold(text.trim());
  const listed = (people ?? []).filter(include);
  const matches = listed.filter((p) => !query || p.peer.includes(query) || fold(p.name ?? "").includes(query));
  const pages = usePaged(matches, PAGE, -1, query);
  const pick = async (peer: string) => {
    if (!peer || disabled) return;
    setBusy(true);
    setError(null);
    try {
      await onPick(peer);
      setText("");
    } catch (err) {
      setError(err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err));
    } finally {
      setBusy(false);
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const typed = text.trim().toLowerCase();
    if (!typed) return document.getElementById(inputId)?.focus();
    void pick(!/^[0-9a-f]{32}$/.test(typed) && matches.length === 1 ? matches[0].peer : typed);
  };
  return (
    <form onSubmit={submit} className="space-y-1.5">
      <label htmlFor={inputId} className="block text-[12px] font-medium text-foreground/85">
        {label}
      </label>
      {listed.length > 0 && matches.length === 0 && <p className="px-1.5 py-1 text-[12px] text-muted-foreground">{T.noMatch}</p>}
      {matches.length > 0 && (
        <ul aria-label={T.peopleTitle} className="space-y-0.5">
          {pages.visible.map((p) => (
            <li key={p.peer}>
              <button
                type="button"
                disabled={busy || disabled}
                onClick={() => void pick(p.peer)}
                className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-1.5 py-1 text-left outline-none transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-60"
              >
                {p.photo ? (
                  <img src={`data:image/jpeg;base64,${p.photo}`} alt="" className="size-8 shrink-0 rounded-lg object-cover ring-1 ring-inset ring-white/10" />
                ) : (
                  <ShardAvatar seed={p.peer} initial={initialOf(p.name || p.peer)} className="size-8 rounded-lg text-[11.5px]" />
                )}
                <span className="min-w-0 flex-1 truncate text-[12.5px] text-foreground/90">{p.name || p.peer}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {pages.pageCount > 1 && (
        <div className="flex items-center justify-between gap-2 max-md:h-auto max-md:flex-col max-md:items-center max-md:gap-2 max-md:py-2.5">
          <span className="text-[11px] text-muted-foreground tabular-nums">{t.common.range((pages.page - 1) * PAGE + 1, Math.min(matches.length, pages.page * PAGE), matches.length)}</span>
          <Pagination page={pages.page} pageCount={pages.pageCount} onPageChange={pages.setPage} className="scale-[0.85]" />
        </div>
      )}
      {listed.length > 0 && <p className="pt-0.5 text-[11px] text-muted-foreground">{T.orPaste}</p>}
      <div className="flex gap-1.5 max-sm:flex-col">
        <Input
          id={inputId}
          autoFocus={autoFocus}
          value={text}
          disabled={disabled}
          onChange={(e) => {
            setText(e.target.value);
            setError(null);
          }}
          placeholder={T.idPlaceholder}
          aria-label={T.idLabel}
          aria-invalid={error ? true : undefined}
          spellCheck={false}
          autoComplete="off"
          className="h-8 flex-1 text-[12.5px]"
        />
        <Button type="submit" size="sm" variant="outline" disabled={busy || disabled || !text.trim()} className="h-8 shrink-0">
          {busy ? <Loader2 className="animate-spin" /> : actionIcon} {action}
        </Button>
      </div>
      {(error || hint) && (
        <p role={error ? "alert" : undefined} className={cn("text-[11.5px] leading-4", error ? "text-destructive" : "text-muted-foreground")}>
          {error ?? hint}
        </p>
      )}
    </form>
  );
}
