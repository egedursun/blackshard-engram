import { useEffect, useRef, useState, type FormEvent } from "react";
import { KeyRound, Loader2, LockKeyhole, ShieldCheck } from "lucide-react";

import { api, toBackendError, type Profile } from "@/lib/api";
import { ProfileCardAvatar } from "@/components/profile-avatar";
import { locale, t } from "@/i18n";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { NewPasswordFields, PasswordInput, newPasswordValid } from "@/components/ui/password-input";

type Step = "password" | "renew";

export function SignInDialog({ profile, onClose, onSignedIn }: { profile: Profile | null; onClose: () => void; onSignedIn: (p: Profile) => void }) {
  const [step, setStep] = useState<Step>("password");
  const [password, setPassword] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const signedIn = useRef<Profile | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (profile) {
      setStep("password");
      setPassword("");
      setNext("");
      setConfirm("");
      setError(null);
      setBusy(false);
      signedIn.current = null;
    }
  }, [profile]);

  async function close() {
    if (busy) return;
    if (signedIn.current && step === "renew") {
      setBusy(true);
      setError(null);
      try {
        await api.signOut();
      } catch (err) {
        setError(toBackendError(err).message);
        setBusy(false);
        return;
      }
      setBusy(false);
    }
    signedIn.current = null;
    onClose();
  }

  async function submitPassword(e: FormEvent) {
    e.preventDefault();
    if (!profile || !password || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.signIn(profile.id, password);
      if (result.passwordChangeRequired) {
        signedIn.current = result;
        setStep("renew");
        setBusy(false);
        return;
      }
      onSignedIn(result);
    } catch (err) {
      setError(toBackendError(err).message);
      setPassword("");
      setBusy(false);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }

  async function submitRenew(e: FormEvent) {
    e.preventDefault();
    if (!newPasswordValid(next, confirm) || busy) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await api.changePassword(password, next);
      signedIn.current = null;
      onSignedIn(updated);
    } catch (err) {
      setError(toBackendError(err).message);
      setBusy(false);
    }
  }

  const initial = profile?.displayName.trim().charAt(0).toLocaleUpperCase(locale()) || "?";

  return (
    <Dialog open={profile !== null} onOpenChange={(open) => !open && void close()}>
      <DialogContent className={step === "renew" ? "max-w-[560px]" : "max-w-[420px]"} onInteractOutside={(e) => busy && e.preventDefault()}>
        {profile && step === "password" && (
          <form onSubmit={submitPassword} className="flex flex-col items-center px-8 pt-9 pb-7 text-center">
            <ProfileCardAvatar profileId={profile.id} initial={initial} className="size-16 rounded-2xl text-xl" />
            <DialogTitle className="mt-4 text-[18px]">{profile.displayName}</DialogTitle>
            <DialogDescription className="mt-1">{t.profiles.signIn.prompt}</DialogDescription>
            <div className="mt-6 w-full text-left">
              <label htmlFor="sign-in-password" className="sr-only">
                {t.profiles.signIn.password}
              </label>
              <PasswordInput
                ref={inputRef}
                id="sign-in-password"
                autoFocus
                placeholder={t.profiles.signIn.password}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error) setError(null);
                }}
                invalid={error !== null}
                disabled={busy}
                autoComplete="current-password"
                className="h-11"
              />
              <div className="min-h-[22px] pt-1.5" aria-live="assertive">
                {error && <p className="text-[12.5px] leading-5 text-destructive">{error}</p>}
              </div>
            </div>
            <Button type="submit" className="mt-2 h-11 w-full" disabled={!password || busy}>
              {busy ? <Loader2 className="animate-spin" /> : <LockKeyhole />}
              {busy ? t.profiles.signIn.unlocking : t.profiles.signIn.submit}
            </Button>
          </form>
        )}
        {profile && step === "renew" && (
          <form onSubmit={submitRenew} className="min-h-0 overflow-y-auto px-8 pt-8 pb-7 scrollbar-thin">
            <div className="flex items-start gap-4">
              <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-brand-violet/12 text-brand-lavender ring-1 ring-inset ring-brand-violet/25">
                <KeyRound className="size-5" />
              </span>
              <div className="min-w-0 pr-8">
                <DialogTitle>{t.profiles.signIn.renewTitle}</DialogTitle>
                <DialogDescription className="mt-1">
                  {t.profiles.signIn.renewBody(profile.displayName)}
                </DialogDescription>
              </div>
            </div>
            <div className="mt-6">
              <NewPasswordFields idPrefix="renew" label={t.profiles.signIn.newPassword} value={next} confirm={confirm} onChange={setNext} onConfirmChange={setConfirm} autoFocus disabled={busy} />
            </div>
            <div className="min-h-[22px] pt-2" aria-live="assertive">
              {error && <p className="text-[12.5px] leading-5 text-destructive">{error}</p>}
            </div>
            <div className="mt-2 flex items-center justify-between gap-3">
              <p className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
                <ShieldCheck className="size-3.5 text-success" /> {t.profiles.signIn.notStored}
              </p>
              <Button type="submit" disabled={!newPasswordValid(next, confirm) || busy}>
                {busy && <Loader2 className="animate-spin" />} {t.profiles.signIn.saveAndContinue}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
