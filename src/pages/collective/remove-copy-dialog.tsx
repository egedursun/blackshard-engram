import { useEffect, useRef, useState } from "react";
import { ArrowRight, Loader2, PauseCircle, Trash2 } from "lucide-react";

import { api } from "@/lib/api";
import { t } from "@/i18n";
import { DELETE_COUNTDOWN_SECONDS } from "@/lib/constants";
import { useCountdown } from "@/lib/use-countdown";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { RingProgress } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { PasswordInput } from "@/components/ui/password-input";

export function RemoveCopyDialog({ profileId, open, onClose, onRemoved, onPause, authenticated = false }: { profileId: string; open: boolean; onClose: () => void; onRemoved: () => void; onPause?: () => void; authenticated?: boolean }) {
  const R = t.collective.remove;
  const [password, setPassword] = useState("");
  const [count, setCount] = useState<number | null>(null);
  const opened = useRef(false);
  const action = useAction();
  const { clear } = action;
  const remaining = useCountdown(open, DELETE_COUNTDOWN_SECONDS);
  const waiting = remaining > 0;

  useEffect(() => {
    if (!open) return;
    setPassword("");
    setCount(null);
    clear();
  }, [open, clear]);

  function close() {
    if (action.busy) return;
    if (opened.current) void api.collectiveOpenClose(profileId).catch(() => undefined);
    opened.current = false;
    onClose();
  }

  async function check() {
    if ((!authenticated && !password) || waiting) return;
    await action.run(async () => {
      if (!authenticated) {
        await api.collectiveOpen(profileId, password);
        opened.current = true;
      }
      setCount(await api.collectiveOpenDescendants(profileId));
    });
    setPassword("");
  }

  async function remove() {
    if (await action.run(() => api.collectiveOpenDelete(profileId))) {
      opened.current = false;
      onRemoved();
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent className="max-w-[480px]" onInteractOutside={(e) => action.busy && e.preventDefault()}>
        <form
          className="min-h-0 overflow-y-auto px-7 pt-7 pb-6 scrollbar-thin"
          onSubmit={(e) => {
            e.preventDefault();
            void (count === null ? check() : remove());
          }}
        >
          <div className="flex items-start gap-4 pr-8">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-destructive/10 text-destructive ring-1 ring-inset ring-destructive/25">
              <Trash2 className="size-5" />
            </span>
            <div className="min-w-0">
              <DialogTitle>{R.title}</DialogTitle>
              <DialogDescription className="mt-1">{t.collective.sync.danger.description}</DialogDescription>
            </div>
          </div>

          {count === null ? (
            <>
              {onPause && (
                <div className="mt-5 flex flex-wrap items-center gap-3 rounded-xl bg-warning/[0.06] px-3.5 py-3 ring-1 ring-inset ring-warning/25">
                  <PauseCircle className="size-4 shrink-0 text-warning" aria-hidden="true" />
                  <p className="min-w-[12rem] flex-1 text-[13px] leading-5 text-foreground">{t.collective.specters.removeHint}</p>
                  <Button type="button" variant="outline" size="sm" onClick={onPause} disabled={action.busy}>
                    {t.collective.specters.pauseLink} <ArrowRight />
                  </Button>
                </div>
              )}
              {!authenticated && (
                <div className="mt-5 space-y-1.5">
                  <label htmlFor="collective-remove-password" className="block text-[12.5px] font-medium text-muted-foreground">
                    {R.password}
                  </label>
                  <PasswordInput id="collective-remove-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} invalid={action.error !== null} disabled={action.busy} autoComplete="current-password" placeholder={R.passwordPlaceholder} />
                </div>
              )}
              <div className="min-h-[20px]" aria-live="assertive">
                {action.error && <p className="text-[12.5px] leading-5 text-destructive">{action.error}</p>}
              </div>
              <div className={cn("flex items-center gap-3 rounded-xl bg-background/50 px-3.5 py-2.5 ring-1 ring-inset ring-border/70", authenticated ? "mt-4" : "mt-1")}>
                <RingProgress value={((DELETE_COUNTDOWN_SECONDS - remaining) / DELETE_COUNTDOWN_SECONDS) * 100} size={34} stroke={3}>
                  <span className="font-mono text-[11px] tabular-nums text-foreground">{remaining}</span>
                </RingProgress>
                <p className="text-[12.5px] leading-5 text-muted-foreground">{waiting ? R.wait(remaining) : t.profiles.remove.ready}</p>
              </div>
            </>
          ) : (
            <div className="mt-5 space-y-2">
              <p className="rounded-xl bg-destructive/[0.06] px-3.5 py-3 text-[13px] leading-5 text-foreground ring-1 ring-inset ring-destructive/25">{R.confirm(count)}</p>
              {action.error && (
                <p role="alert" className="text-[12.5px] leading-5 text-destructive">
                  {action.error}
                </p>
              )}
            </div>
          )}

          <div className="mt-5 flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={close} disabled={action.busy}>
              {t.common.cancel}
            </Button>
            {count === null ? (
              <Button type="submit" variant="destructive" disabled={waiting || (!authenticated && !password) || action.busy}>
                {action.busy && <Loader2 className="animate-spin" />}
                {waiting ? R.checkWait(remaining) : R.check}
              </Button>
            ) : (
              <Button type="submit" variant="destructive" disabled={action.busy}>
                {action.busy ? <Loader2 className="animate-spin" /> : <Trash2 />}
                {R.action}
              </Button>
            )}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
