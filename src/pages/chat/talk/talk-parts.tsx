import { useEffect, useState, type FormEvent, type KeyboardEvent } from "react";
import { ArrowUp, Ban, CircleCheck, CircleSlash, Clock3, Loader2, Plus, Star, Tag, UserX, X } from "lucide-react";

import { t } from "@/i18n";
import { api, type ChatTab, type InspectedSpecter, type TalkMessage, type TalkPerson } from "@/lib/api";
import { formatCredits, formatDecimal, formatInteger } from "@/lib/format";
import { initialOf } from "@/lib/people";
import { cn } from "@/lib/utils";
import { ShardAvatar } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { specterTitle } from "@/components/chat/collective/shared";

export function priceText(micro: number): string {
  return micro <= 0 ? t.chat.talk.free : t.collective.credits(formatCredits(micro));
}

export function ChatTabs({ value, onChange }: { value: ChatTab; onChange: (tab: ChatTab) => void }) {
  const T = t.chat.talk;
  return (
    <Segmented<ChatTab>
      label={T.tabsLabel}
      value={value}
      onChange={onChange}
      className="flex w-full [&>button]:flex-1 [&>button]:justify-center"
      options={[
        { value: "own", label: T.tabs.own },
        { value: "out", label: T.tabs.out },
        { value: "in", label: T.tabs.in },
      ]}
    />
  );
}

export function NewThread({ known, onOpen }: { known: Set<string>; onOpen: (peer: string) => Promise<void> }) {
  const T = t.chat.talk;
  const [open, setOpen] = useState(false);
  const [id, setId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [people, setPeople] = useState<TalkPerson[] | null>(null);
  useEffect(() => {
    if (!open) return;
    api.collectivePeople().then(
      (list) => setPeople(list.filter((p) => !p.blocked && (p.saved || known.has(p.peer)))),
      () => setPeople([]),
    );
  }, [open]);
  const go = async (peer: string) => {
    if (!peer) return;
    setBusy(true);
    setError(null);
    try {
      await onOpen(peer);
      setId("");
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err));
    } finally {
      setBusy(false);
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void go(id.trim().toLowerCase());
  };
  if (!open) {
    return (
      <Button type="button" variant="outline" onClick={() => setOpen(true)} className="h-9 w-full justify-center gap-1.5 text-[12.5px]">
        <Plus className="size-3.5" /> {T.newThread}
      </Button>
    );
  }
  return (
    <form onSubmit={submit} className="space-y-1.5 rounded-xl bg-background/40 p-2.5 ring-1 ring-inset ring-border/60">
      <div className="flex items-center justify-between">
        <label htmlFor="talk-new-id" className="text-[12px] font-medium text-foreground/85">
          {T.newTitle}
        </label>
        <button type="button" aria-label={t.common.close} onClick={() => setOpen(false)} className="grid size-6 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          <X className="size-3.5" />
        </button>
      </div>
      {people && people.length > 0 && (
        <ul aria-label={T.peopleTitle} className="max-h-44 space-y-0.5 overflow-y-auto scrollbar-thin">
          {people.map((p) => (
            <li key={p.peer}>
              <button type="button" disabled={busy} onClick={() => void go(p.peer)} className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-1.5 py-1 text-left outline-none transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60">
                <PersonAvatar person={p} peer={p.peer} />
                <span className="min-w-0 flex-1 truncate text-[12.5px] text-foreground/90">{p.name || p.peer}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {people && people.length > 0 && <p className="pt-0.5 text-[11px] text-muted-foreground">{T.orPaste}</p>}
      <div className="flex gap-1.5">
        <Input id="talk-new-id" autoFocus value={id} onChange={(e) => setId(e.target.value)} placeholder={T.idPlaceholder} aria-label={T.idLabel} spellCheck={false} autoComplete="off" className="h-8 flex-1 font-mono text-[12px]" />
        <Button type="submit" size="sm" disabled={busy || !id.trim()} className="h-8 shrink-0">
          {busy ? <Loader2 className="animate-spin" /> : T.open}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-[11.5px] leading-4 text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}

function PersonAvatar({ person, peer, online }: { person: TalkPerson | null; peer: string; online?: boolean }) {
  const name = person?.name || peer;
  return (
    <span className="relative shrink-0">
      {person?.photo ? <img src={`data:image/jpeg;base64,${person.photo}`} alt="" className="size-8 rounded-lg object-cover ring-1 ring-inset ring-white/10" /> : <ShardAvatar seed={peer} initial={initialOf(name)} className="size-8 rounded-lg text-[11.5px]" />}
      {online !== undefined && <span aria-hidden="true" className={cn("absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full ring-2 ring-background", online ? "bg-success" : "bg-destructive")} />}
    </span>
  );
}

export function ThreadTitle({ kind, person, peer, online, sub }: { kind: "h2a" | "in"; person: TalkPerson | null; peer: string; online?: boolean; sub: string }) {
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2.5">
      <PersonAvatar person={person} peer={peer} online={kind === "h2a" ? online : undefined} />
      <div className="min-w-0 leading-tight">
        <p className="truncate text-[14px] font-semibold text-foreground">{person?.name || peer}</p>
        <p className="truncate text-[11.5px] text-muted-foreground">{sub}</p>
      </div>
    </div>
  );
}

export function BlockButton({ name, blocked, onBlock }: { name: string; blocked: boolean; onBlock: (blocked: boolean) => Promise<void> }) {
  const T = t.chat.talk;
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const run = async (next: boolean) => {
    setBusy(true);
    try {
      await onBlock(next);
    } finally {
      setBusy(false);
      setAsking(false);
    }
  };
  return (
    <>
      <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => (blocked ? void run(false) : setAsking(true))} className={cn("h-8 shrink-0 gap-1.5 text-[12px]", blocked ? "text-muted-foreground" : "text-destructive/85 hover:text-destructive")}>
        {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Ban className="size-3.5" />}
        {blocked ? T.unblock : T.block}
      </Button>
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{T.blockTitle(name)}</AlertDialogTitle>
            <AlertDialogDescription>{T.blockBody}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.common.cancel}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void run(true)}>{T.block}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export function SpecterPicker({ specters, chosen, onChoose }: { specters: InspectedSpecter[] | null; chosen: string[]; onChoose: (ids: string[]) => void }) {
  const T = t.chat.talk;
  if (specters === null) {
    return (
      <p className="flex items-center gap-2 text-[12px] text-muted-foreground">
        <Loader2 className="size-3.5 animate-spin" /> {T.loadingSpecters}
      </p>
    );
  }
  if (specters.length === 0) {
    return (
      <p className="flex items-center gap-2 text-[12px] text-muted-foreground">
        <UserX className="size-3.5" /> {T.noSpecter}
      </p>
    );
  }
  return (
    <div role="group" aria-label={T.chooseSpecters} className="flex flex-wrap items-center gap-1.5">
      <span className="mr-0.5 text-[11.5px] text-muted-foreground">{T.chooseSpecters}</span>
      {specters.map((s) => {
        const on = chosen.includes(s.id);
        const free = s.price_micro <= 0;
        return (
          <button
            key={s.id}
            type="button"
            role="checkbox"
            aria-checked={on}
            onClick={() => onChoose(on ? chosen.filter((c) => c !== s.id) : [...chosen, s.id])}
            className={cn("inline-flex h-6 cursor-pointer items-stretch overflow-hidden rounded-md text-[11.5px] outline-none ring-1 ring-inset transition-colors focus-visible:ring-2 focus-visible:ring-ring", on ? "bg-brand-violet/12 ring-brand-violet/45" : "ring-border/60 hover:ring-border")}
          >
            <span className={cn("flex items-center px-2 font-medium", on ? "text-foreground" : "text-foreground/75")}>{specterTitle(s.kind, s.name)}</span>
            <span className={cn("flex items-center gap-1 border-l px-2 tabular-nums", on ? "border-brand-violet/30" : "border-border/60")} title={s.prestige ? t.chat.collective.prestigeHint(formatInteger(s.prestige.raters)) : undefined}>
              {s.prestige ? (
                <>
                  <Star className="size-3 fill-warning text-warning" />
                  <span className="text-muted-foreground">{formatDecimal(s.prestige.score)}</span>
                </>
              ) : (
                <span className="text-brand-cyan">{t.chat.collective.isNew}</span>
              )}
            </span>
            <span className={cn("flex items-center border-l px-2 tabular-nums", on ? "border-brand-violet/30" : "border-border/60", free ? "text-success" : "text-muted-foreground")}>{priceText(s.price_micro)}</span>
          </button>
        );
      })}
    </div>
  );
}

const ICON = { sending: Loader2, queued: Clock3, processing: Loader2, answered: CircleCheck, dropped: CircleSlash, cancelled: CircleSlash } as const;

export function DeliveryNote({ message, onCancel }: { message: TalkMessage; onCancel: (id: string) => void }) {
  const T = t.chat.talk;
  const priceChanged = message.reason === "price_changed";
  const silent = message.state === "answered" && message.reason === "silent";
  const label = priceChanged ? T.status.priceChanged : silent ? T.status.silent : T.status[message.state];
  const Icon = priceChanged ? Tag : ICON[message.state];
  const spinning = message.state === "sending" || message.state === "processing";
  const tone = message.state === "dropped" || priceChanged ? "text-warning" : message.state === "answered" && !silent ? "text-muted-foreground" : "text-muted-foreground";
  const money = message.state === "answered" && message.chargedMicro !== null && message.chargedMicro > 0 ? T.charged(t.collective.credits(formatCredits(message.chargedMicro))) : message.state === "queued" || message.state === "processing" ? T.held(t.collective.credits(formatCredits(message.heldMicro))) : null;
  return (
    <div className={cn("flex items-center justify-end gap-1.5 pr-1 text-[11px]", tone)}>
      <Icon className={cn("size-3", spinning && "animate-spin motion-reduce:animate-none")} />
      <span>{label}</span>
      {money && <span className="text-muted-foreground/80 tabular-nums">· {money}</span>}
      {message.state === "queued" && (
        <button type="button" onClick={() => onCancel(message.id)} className="ml-1 cursor-pointer rounded px-1 font-medium text-foreground/80 underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
          {T.cancel}
        </button>
      )}
    </div>
  );
}

export function ThreadComposer({ name, price, ready, onSend }: { name: string; price: number; ready: boolean; onSend: (text: string) => Promise<void> }) {
  const T = t.chat.talk;
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async () => {
    const clean = text.trim();
    if (!clean || busy) return;
    if (!ready) {
      setError(T.pickFirst);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSend(clean);
      setText("");
    } catch (err) {
      setError(String((err as { message?: string })?.message ?? err));
    } finally {
      setBusy(false);
    }
  };
  const keys = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    }
  };
  return (
    <div className="space-y-1.5">
      {error && (
        <p role="alert" className="px-1 text-[12px] text-destructive">
          {error}
        </p>
      )}
      <div className="flex items-end gap-2 rounded-2xl bg-background/60 p-2 ring-1 ring-inset ring-border/70 focus-within:ring-brand-violet/50">
        <textarea value={text} onChange={(e) => setText(e.target.value)} onKeyDown={keys} rows={1} placeholder={T.placeholder(name)} aria-label={T.placeholder(name)} className="max-h-40 min-h-9 flex-1 resize-none bg-transparent px-2 py-2 text-[14px] text-foreground outline-none placeholder:text-muted-foreground [field-sizing:content]" />
        <Button type="button" onClick={() => void send()} disabled={busy || !text.trim()} className="h-9 shrink-0 gap-1.5 rounded-xl px-3 text-[12.5px]">
          {busy ? <Loader2 className="animate-spin" /> : <ArrowUp />}
          {ready ? T.sendPrice(priceText(price)) : T.send}
        </Button>
      </div>
    </div>
  );
}

export function ReadOnlyNote() {
  return <p className="rounded-xl bg-muted/30 px-4 py-3 text-center text-[12.5px] text-muted-foreground ring-1 ring-inset ring-border/50">{t.chat.talk.readOnly}</p>;
}

export function ThreadEmpty({ kind, person, peer, specters }: { kind: "h2a" | "in"; person: TalkPerson | null; peer: string; specters: InspectedSpecter[] | null }) {
  const T = t.chat.talk.empty;
  const name = person?.name || peer;
  const unreachable = kind === "h2a" && specters !== null && specters.length === 0;
  return (
    <div className="mx-auto flex max-w-md flex-col items-center py-16 text-center">
      {person?.photo ? <img src={`data:image/jpeg;base64,${person.photo}`} alt="" className="size-20 rounded-2xl object-cover ring-1 ring-inset ring-white/10" /> : <ShardAvatar seed={peer} initial={initialOf(name)} className="size-20 rounded-2xl text-[24px]" />}
      <h2 className="mt-4 text-[19px] font-semibold tracking-tight text-foreground">{name}</h2>
      <p className="mt-1 font-mono text-[11.5px] text-muted-foreground">{peer}</p>
      <p className="mt-4 text-[13.5px] leading-6 text-muted-foreground">{unreachable ? T.unreachable(name) : kind === "h2a" ? T.out(name) : T.in(name)}</p>
      {kind === "h2a" && !unreachable && (
        <ol className="mt-5 w-full space-y-2 text-left">
          {[T.step1, T.step2, T.step3].map((step, i) => (
            <li key={i} className="flex gap-3 rounded-xl bg-background/40 px-3.5 py-2.5 text-[12.5px] leading-5 text-foreground/85 ring-1 ring-inset ring-border/60">
              <span className="grid size-5 shrink-0 place-items-center rounded-full bg-brand-violet/15 text-[11px] font-semibold text-brand-lavender">{i + 1}</span>
              <span>{step}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
