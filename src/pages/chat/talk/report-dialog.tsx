import { useEffect, useState } from "react";
import { Check, Flag, Loader2, Paperclip, ShieldCheck, ShieldOff } from "lucide-react";

import { language, t } from "@/i18n";
import { api, type ComplaintCategory, type KeptLetter } from "@/lib/api";
import { formatBytes, formatDateTime } from "@/lib/format";
import { errorText } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Delayed, ListSkeleton } from "@/components/ui/skeleton";

const CATEGORIES: ComplaintCategory[] = ["harassment", "fraud", "impersonation", "illegal", "copyright", "other"];

function Labelled({ id, label, hint, children }: { id: string; label: string; hint: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-[12.5px] font-medium text-foreground/90">{label}</label>
      {children}
      <p className="text-[12px] leading-5 text-muted-foreground">{hint}</p>
    </div>
  );
}

export function ReportButton({ name, peer, className }: { name: string; peer: string; className?: string }) {
  const R = t.chat.talk.report;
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
    api.collectiveLetters(peer).then(setLetters, (err) => setFailure(errorText(err)));
  }, [open, peer]);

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
      const opened = await api.collectiveReport({ peer, category, email: email.trim(), text: text.trim(), letters: [...chosen], language: language() });
      setDone(opened);
    } catch (err) {
      setFailure(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(true)} aria-label={R.button} className={cn("h-8 shrink-0 gap-1.5 text-[12px] text-muted-foreground hover:text-foreground max-md:w-8 max-md:px-0", className)}>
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
                <Button onClick={() => setOpen(false)}>{t.common.close}</Button>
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
                                  <span className="ml-auto tabular-nums">{formatDateTime(letter.receivedAt)}</span>
                                </span>
                                <span className="line-clamp-3 block text-[13px] leading-5 whitespace-pre-wrap text-foreground/90">{letter.text || R.empty}</span>
                                {letter.files.map((f) => (
                                  <span key={f.sha256} className="flex items-center gap-1.5 text-[11.5px] text-muted-foreground"><Paperclip className="size-3" />{f.name} · {formatBytes(f.size)}</span>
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
                        <option key={c} value={c}>{R.categories[c]}</option>
                      ))}
                    </Select>
                  </Labelled>
                  <Labelled id="report-email" label={R.email} hint={R.emailHint}>
                    <Input id="report-email" type="email" autoComplete="email" placeholder={R.emailPlaceholder} value={email} onChange={(e) => setEmail(e.target.value)} />
                  </Labelled>
                </div>
                <Labelled id="report-text" label={R.text} hint={text.trim() ? R.textHint : R.textNeeded}>
                  <Textarea id="report-text" rows={4} placeholder={R.textPlaceholder} value={text} onChange={(e) => setText(e.target.value)} />
                </Labelled>
                {failure && <Alert tone="destructive">{failure}</Alert>}
              </DialogBody>
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={busy}>{t.common.cancel}</Button>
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
