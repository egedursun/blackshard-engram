import { useEffect, useState, type ReactNode } from "react";
import { Ban, Check, Flag, Loader2, Paperclip, ShieldCheck, ShieldOff, Wallet } from "lucide-react";

import { useLang } from "../../i18n";
import { cn } from "../../utils";
import { InlineError } from "../../inline-error";
import { Alert } from "../../alert";
import { Button } from "../../button";
import { Input } from "../../input";
import { Select } from "../../select";
import { Delayed, ListSkeleton } from "../../skeleton";
import { formatBytes } from "../media";
import { ConfirmAction } from "../../confirm-action";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../../dialog";
import { errorOf, useCollectiveApi, type ComplaintCategory, type KeptLetter } from "./api";
import { formatCredits, formatDateTime, reasonOf, useWords } from "./shared";

const CATEGORIES: ComplaintCategory[] = ["harassment", "fraud", "impersonation", "illegal", "copyright", "other"];

function Labelled({ id, label, hint, children }: { id: string; label: string; hint: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-[12.5px] font-medium text-foreground/90">
        {label}
      </label>
      {children}
      <p className="text-[12px] leading-5 text-muted-foreground">{hint}</p>
    </div>
  );
}

export function ReportButton({ chat, name, peer }: { chat: string; name: string; peer: string }) {
  const w = useWords();
  const lang = useLang();
  const api = useCollectiveApi();
  const R = w.world.report;
  const [open, setOpen] = useState(false);
  const [letters, setLetters] = useState<KeptLetter[] | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [category, setCategory] = useState<ComplaintCategory>("harassment");
  const [email, setEmail] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [done, setDone] = useState<{ reference: string; verified: number } | null>(null);
  useEffect(() => {
    if (!open) return;
    setLetters(null);
    setChosen(new Set());
    setFailure(null);
    setDone(null);
    setText("");
    api.letters(chat).then(setLetters, (err) => {
      setLetters([]);
      setFailure(errorOf(err, lang));
    });
  }, [open, chat, api, lang]);
  const toggle = (id: string) => {
    const next = new Set(chosen);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setChosen(next);
  };
  const ready = !busy && email.includes("@") && text.trim().length > 0;
  const send = async () => {
    setBusy(true);
    setFailure(null);
    try {
      setDone(await api.report(chat, { peer, category, email: email.trim(), text: text.trim(), letters: [...chosen], language: lang }));
    } catch (err) {
      setFailure(errorOf(err, lang));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button type="button" variant="ghost" size="sm" data-report onClick={() => setOpen(true)} aria-label={R.button} className="h-8 shrink-0 gap-1.5 text-[12px] text-muted-foreground hover:text-foreground max-md:w-8 max-md:px-0">
        <Flag className="size-4 md:size-3.5" />
        <span className="max-md:sr-only">{R.button}</span>
      </Button>
      <Dialog open={open} onOpenChange={(next) => !busy && setOpen(next)}>
        <DialogContent className="md:max-w-[640px]">
          <DialogHeader>
            <DialogTitle>{R.title(name)}</DialogTitle>
            <DialogDescription>{R.body}</DialogDescription>
          </DialogHeader>
          {done ? (
            <>
              <DialogBody className="space-y-3">
                <Alert tone="success">{R.sent(done.reference)}</Alert>
                <p className="text-[13px] leading-6 text-muted-foreground">{R.sentBody(done.verified)}</p>
              </DialogBody>
              <DialogFooter>
                <Button onClick={() => setOpen(false)}>{w.world.cancel}</Button>
              </DialogFooter>
            </>
          ) : (
            <form
              className="contents"
              onSubmit={(e) => {
                e.preventDefault();
                if (ready) void send();
              }}
            >
              <DialogBody className="space-y-5">
                <div className="space-y-2">
                  <p className="text-[12.5px] font-medium text-foreground/90">{R.letters}</p>
                  <p className="text-[12px] leading-5 text-muted-foreground">{R.lettersHint}</p>
                  {letters === null ? (
                    <Delayed>
                      <ListSkeleton rows={2} lines={2} className="-mx-3.5" />
                    </Delayed>
                  ) : letters.length === 0 ? (
                    <p className="rounded-xl bg-card/40 px-4 py-3 text-[12.5px] text-muted-foreground ring-1 ring-inset ring-border/60">{R.noLetters}</p>
                  ) : (
                    <ul className="max-h-64 space-y-2 overflow-y-auto pr-1 scrollbar-thin">
                      {letters.map((letter) => {
                        const on = chosen.has(letter.id);
                        return (
                          <li key={letter.id}>
                            <label className={cn("flex gap-3 rounded-xl px-3.5 py-3 ring-1 ring-inset transition-colors", letter.signed ? "cursor-pointer" : "cursor-not-allowed opacity-60", on ? "bg-brand-violet/[0.08] ring-brand-violet/40" : "bg-card/40 ring-border/60")}>
                              <input type="checkbox" className="peer sr-only" disabled={!letter.signed} checked={on} onChange={() => toggle(letter.id)} />
                              <span aria-hidden="true" className={cn("mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-[5px] border-2 transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring", on ? "border-primary-from bg-primary-from text-primary-foreground" : "border-muted-foreground/60 bg-transparent")}>
                                {on && <Check className="size-3.5" strokeWidth={3} />}
                              </span>
                              <span className="min-w-0 flex-1 space-y-1">
                                <span className="flex flex-wrap items-center gap-2 text-[11.5px] text-muted-foreground">
                                  {letter.signed ? <ShieldCheck className="size-3.5 text-success" /> : <ShieldOff className="size-3.5" />}
                                  <span className={letter.signed ? "text-success" : ""}>{letter.signed ? R.signed : R.unsigned}</span>
                                  <span className="ml-auto tabular-nums">{formatDateTime(letter.receivedAt, lang)}</span>
                                </span>
                                <span className="line-clamp-3 text-[13px] leading-5 whitespace-pre-wrap text-foreground/90">{letter.text || R.empty}</span>
                                {letter.files.map((f) => (
                                  <span key={f.sha256} className="flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
                                    <Paperclip className="size-3" />
                                    {f.name} · {formatBytes(f.size, lang)}
                                  </span>
                                ))}
                              </span>
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Labelled id="report-category" label={R.category} hint={R.categoryHint}>
                    <Select id="report-category" value={category} onChange={(e) => setCategory(e.target.value as ComplaintCategory)}>
                      {CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {R.categories[c]}
                        </option>
                      ))}
                    </Select>
                  </Labelled>
                  <Labelled id="report-email" label={R.email} hint={R.emailHint}>
                    <Input id="report-email" type="email" autoComplete="email" placeholder={R.emailPlaceholder} value={email} onChange={(e) => setEmail(e.target.value)} />
                  </Labelled>
                </div>
                <Labelled id="report-text" label={R.text} hint={text.trim() ? R.textHint : R.textNeeded}>
                  <textarea id="report-text" rows={4} placeholder={R.textPlaceholder} value={text} onChange={(e) => setText(e.target.value)} className="flex min-h-40 w-full rounded-lg bg-input px-4 py-3 text-[15px] leading-7 text-foreground ring-1 ring-inset ring-border transition-[box-shadow] outline-none placeholder:text-muted-foreground/70 hover:ring-muted-foreground/40 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:ring-destructive/60 aria-invalid:focus-visible:ring-destructive/70" />
                </Labelled>
                {failure && <Alert tone="destructive">{failure}</Alert>}
              </DialogBody>
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
                  {w.world.cancel}
                </Button>
                <Button type="submit" disabled={!ready}>
                  {busy && <Loader2 className="size-4 animate-spin" />}
                  {R.send(chosen.size)}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

export function BlockButton({ chat, name, peer, blocked, onDone }: { chat: string; name: string; peer: string; blocked: boolean; onDone?: () => void }) {
  const w = useWords();
  const lang = useLang();
  const api = useCollectiveApi();
  const W = w.world;
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const block = async () => {
    await api.block(chat, peer, true);
    onDone?.();
  };
  const unblock = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.block(chat, peer, false);
      onDone?.();
    } catch (err) {
      setError(reasonOf(err, lang, w.talk.loadFailed.unblock));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button type="button" variant="ghost" size="sm" data-block disabled={busy} onClick={() => (blocked ? void unblock() : setAsking(true))} aria-label={blocked ? W.unblock : W.block} className={cn("h-8 shrink-0 gap-1.5 text-[12px] max-md:w-8 max-md:px-0", blocked ? "text-muted-foreground" : "text-destructive/85 hover:text-destructive")}>
        {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Ban className="size-4 md:size-3.5" />}
        <span className="max-md:sr-only">{blocked ? W.unblock : W.block}</span>
      </Button>
      <InlineError data-block-error message={error} onRetry={() => void unblock()} className="order-last basis-full justify-end" />
      <ConfirmAction open={asking} copy={{ title: W.blockTitle(name), body: W.blockBody, action: W.block, cancel: W.cancel, content: { "data-block-dialog": true }, confirm: { "data-block-confirm": true } }} run={block} failure={(err) => reasonOf(err, lang, w.talk.loadFailed.block)} onClose={() => setAsking(false)} />
    </>
  );
}

export function PayLimitNote({ micro }: { micro: number }) {
  const w = useWords();
  const lang = useLang();
  const P = w.world.payLimit;
  return (
    <p data-pay-limit className="flex items-start gap-2 px-6 py-2 text-[11.5px] leading-4 text-muted-foreground">
      <Wallet className="mt-px size-3.5 shrink-0" aria-hidden="true" />
      <span>
        <span className="font-medium text-foreground/80">{P.title}</span> · {micro > 0 ? P.on(formatCredits(micro, lang)) : P.off} {P.where}
      </span>
    </p>
  );
}
