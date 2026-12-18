import { useEffect, useState } from "react";
import { prefs } from "@/lib/utils";
import { Loader2, Trash2 } from "lucide-react";

import { api, toBackendError, type Profile } from "@/lib/api";
import { DELETE_COUNTDOWN_SECONDS } from "@/lib/constants";
import { useCountdown } from "@/lib/use-countdown";
import { RingProgress } from "@/components/icons";
import { t } from "@/i18n";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { PasswordInput } from "@/components/ui/password-input";

export function DeleteProfileDialog({ profile, onClose, onDeleted }: { profile: Profile | null; onClose: () => void; onDeleted: (p: Profile) => void }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const remaining = useCountdown(profile !== null, DELETE_COUNTDOWN_SECONDS);

  useEffect(() => {
    if (profile) {
      setPassword("");
      setError(null);
      setBusy(false);
    }
  }, [profile]);

  async function remove() {
    if (!profile || !password || remaining > 0 || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.deleteProfile(profile.id, password);
      for (const key of prefs.keys("blackshard.")) if (key.includes(profile.id)) prefs.remove(key);
      onDeleted(profile);
    } catch (err) {
      setError(toBackendError(err).message);
      setPassword("");
      setBusy(false);
    }
  }

  return (
    <Dialog open={profile !== null} onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-w-[480px]" onInteractOutside={(e) => busy && e.preventDefault()}>
        {profile && (
          <form
            className="min-h-0 overflow-y-auto px-7 pt-7 pb-6 scrollbar-thin"
            onSubmit={(e) => {
              e.preventDefault();
              void remove();
            }}
          >
            <div className="flex items-start gap-4 pr-8">
              <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-destructive/10 text-destructive ring-1 ring-inset ring-destructive/25">
                <Trash2 className="size-5" />
              </span>
              <div className="min-w-0">
                <DialogTitle>{t.profiles.remove.title(profile.displayName)}</DialogTitle>
                <DialogDescription className="mt-1">
                  {t.profiles.remove.body}
                </DialogDescription>
              </div>
            </div>

            <div className="mt-5 space-y-1.5">
              <label htmlFor="delete-password" className="block text-[12.5px] font-medium text-muted-foreground">
                {t.profiles.remove.passwordLabel(profile.displayName)}
              </label>
              <PasswordInput
                id="delete-password"
                autoFocus
                placeholder={t.ui.password.label}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error) setError(null);
                }}
                invalid={error !== null}
                disabled={busy}
                autoComplete="current-password"
              />
              <div className="min-h-[20px]" aria-live="assertive">
                {error ? <p className="text-[12.5px] leading-5 text-destructive">{error}</p> : <p className="text-[11.5px] leading-5 text-muted-foreground">{t.profiles.remove.passwordHint}</p>}
              </div>
            </div>

            <div className="mt-1 flex items-center gap-3 rounded-xl bg-background/50 px-3.5 py-2.5 ring-1 ring-inset ring-border/70">
              <RingProgress value={((DELETE_COUNTDOWN_SECONDS - remaining) / DELETE_COUNTDOWN_SECONDS) * 100} size={34} stroke={3}>
                <span className="font-mono text-[11px] tabular-nums text-foreground">{remaining}</span>
              </RingProgress>
              <p className="text-[12.5px] leading-5 text-muted-foreground">
                {remaining > 0 ? t.profiles.remove.countdown(remaining) : t.profiles.remove.ready}
              </p>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
                {t.common.cancel}
              </Button>
              <Button type="submit" variant="destructive" disabled={remaining > 0 || !password || busy}>
                {busy ? <Loader2 className="animate-spin" /> : <Trash2 />}
                {remaining > 0 ? t.profiles.remove.submitCountdown(remaining) : t.profiles.remove.submit}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
