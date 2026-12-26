import { useState, type FormEvent } from "react";
import { ArrowLeftRight, Check, CheckCircle2, Copy, Fingerprint, KeyRound, Loader2, Lock, Pencil, Power, Trash2, X, ChevronDown } from "lucide-react";
import { EngramSection } from "@/components/profile/engram";
import { CleanupSection, MemorySection, useDataStats, type AfterPageKey } from "@/components/profile/data-panel";
import { NotificationsSection } from "@/components/profile/notifications-section";

import { api, toBackendError, type Profile } from "@/lib/api";
import { formatDateTime, formatDateTimeFull, formatMemoryDate, todayIso } from "@/lib/format";
import { leaveAfterSync } from "@/lib/leave";
import { useScrollMemory } from "@/lib/use-scroll-memory";
import { ProfileAvatar } from "@/components/profile-avatar";
import { ProfilePhotoRow } from "@/components/profile/profile-photo";
import { NewPasswordFields, PasswordInput, newPasswordValid } from "@/components/ui/password-input";
import { DeleteProfileDialog } from "@/components/profile/delete-profile-dialog";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DateField } from "@/components/ui/date-field";
import { Section } from "@/components/ui/section";
import { Text } from "@/components/ui/typography";
import { Page } from "@/components/layout/page";
import { t, type Language } from "@/i18n";
import { cn } from "@/lib/utils";
import { isRemote } from "@/lib/preview-flag";
import { LanguageSelect } from "@/i18n/language-select";
import { Segmented } from "@/components/ui/segmented";
import { GENDERS, type Gender } from "@/lib/api/profiles";
import { useAction } from "@/lib/use-action";
import { InlineError } from "@/components/ui/inline-error";
import { LockProfileDialog } from "@/components/profile/lock-profile-dialog";
import { useCopy } from "@/components/chat/use-copy";
import { initialOf } from "@/lib/people";

interface Props {
  profile: Profile;
  onProfileChange: (profile: Profile) => void;
  onSignedOut: () => void;
  faceReady: boolean | null;
  onOpenFace: () => void;
  onOpenAfter?: (page: AfterPageKey) => void;
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-6 border-b border-border/50 py-3 last:border-0">
      <Text variant="label">{label}</Text>
      <Text variant="body" className="truncate text-right text-[14px]">{value}</Text>
    </div>
  );
}

function IdentityCard({ profile, initial }: { profile: Profile; initial: string }) {
  const [copied, copy, failed] = useCopy();
  const label = failed ? t.common.copyFailed : copied ? t.common.copied : t.common.copy;
  const groups = profile.id.match(/.{1,4}/g) ?? [profile.id];
  return (
    <div className="rounded-2xl bg-gradient-to-r from-brand-violet/55 via-brand-cyan/35 to-brand-pink/40 p-px shadow-[0_18px_50px_-28px_var(--brand-violet)]">
      <div className="rounded-[15px] bg-background/85 backdrop-blur-sm">
        <div className="flex items-center gap-5 px-6 pt-6 pb-5 max-sm:px-4">
          <ProfileAvatar seed={profile.id} initial={initial} className="size-16 rounded-2xl text-xl" />
          <div className="min-w-0">
            <Text variant="h2" className="truncate text-[20px]">{profile.displayName}</Text>
            <Text variant="caption">{t.account.localData}</Text>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-border/60 bg-gradient-to-r from-brand-violet/[0.07] via-transparent to-brand-cyan/[0.05] px-6 py-4 max-sm:px-4">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand-violet/20 to-brand-cyan/10 text-brand-lavender ring-1 ring-inset ring-brand-violet/25">
            <Fingerprint className="size-[18px]" aria-hidden="true" />
          </span>
          <div className="min-w-[11rem] flex-1 space-y-1">
            <p className="text-[13px] font-medium text-foreground/90">{t.account.identity.title}</p>
            <p className="text-[12px] leading-5 text-muted-foreground">{t.account.identity.hint}</p>
            <details className="group text-[12px] text-muted-foreground">
              <summary className="flex w-fit cursor-pointer list-none items-center gap-1 rounded-md outline-none select-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-11 [&::-webkit-details-marker]:hidden">
                {t.account.identity.show}
                <ChevronDown className="size-3.5 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
              </summary>
              <p className="mt-1.5 font-mono text-[12.5px] leading-5 break-all text-foreground/90 select-all" aria-label={profile.id}>
                {groups.map((group, i) => (
                  <span key={i} className={i < groups.length - 1 ? "mr-[0.55em] inline-block" : "inline-block"}>
                    {group}
                  </span>
                ))}
              </p>
            </details>
          </div>
          <Button variant="outline" size="sm" onClick={() => copy(profile.id)} className={cn("shrink-0 max-sm:w-full", failed && "text-destructive")}>
            {failed ? <X /> : copied ? <Check className="text-success" /> : <Copy />}
            <span role={failed ? "alert" : undefined}>{label}</span>
          </Button>
        </div>
      </div>
    </div>
  );
}

function PasswordSection({ onChanged }: { onChanged: (p: Profile) => void }) {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  function reset() {
    setCurrent("");
    setNext("");
    setConfirm("");
    setError(null);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!current || !newPasswordValid(next, confirm) || busy) return;
    setBusy(true);
    setError(null);
    try {
      onChanged(await api.changePassword(current, next));
      reset();
      setOpen(false);
      setDone(true);
    } catch (err) {
      setError(toBackendError(err).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title={t.account.password.title} description={t.account.password.description}>
      {!open ? (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-background/30 px-4 py-3.5 ring-1 ring-inset ring-border/60">
          <div className="flex min-w-0 items-center gap-3.5">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-violet/12 text-brand-lavender ring-1 ring-inset ring-brand-violet/25">
              <KeyRound className="size-[18px]" />
            </span>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[14px] font-medium text-foreground">{t.account.password.label}</span>
                {done && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-success/10 px-2 py-0.5 text-[11.5px] font-medium text-success ring-1 ring-inset ring-success/25">
                    <CheckCircle2 className="size-3" /> {t.account.password.updated}
                  </span>
                )}
              </div>
              <p className="text-[12.5px] leading-5 text-muted-foreground">{t.account.password.notStored}</p>
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setDone(false);
              setOpen(true);
            }}
          >
            <Pencil /> {t.account.password.change}
          </Button>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <div className="max-w-[calc(50%-6px)] space-y-1.5 max-sm:max-w-none">
            <label htmlFor="current-password" className="block text-[12.5px] font-medium text-muted-foreground">
              {t.account.password.current}
            </label>
            <PasswordInput id="current-password" autoFocus placeholder={t.account.password.current} value={current} onChange={(e) => setCurrent(e.target.value)} disabled={busy} autoComplete="current-password" />
            <p className="text-[11.5px] text-muted-foreground">{t.account.password.currentHint}</p>
          </div>
          <NewPasswordFields idPrefix="change-password" label={t.account.password.next} value={next} confirm={confirm} onChange={setNext} onConfirmChange={setConfirm} disabled={busy} />
          {error && <Alert tone="destructive" onDismiss={() => setError(null)}>{error}</Alert>}
          <div className="flex justify-end gap-2 border-t border-border/60 pt-4">
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                reset();
                setOpen(false);
              }}
              disabled={busy}
            >
              {t.common.cancel}
            </Button>
            <Button type="submit" disabled={!current || !newPasswordValid(next, confirm) || busy}>
              {busy && <Loader2 className="animate-spin" />} {t.account.password.submit}
            </Button>
          </div>
        </form>
      )}
    </Section>
  );
}

export function AccountPage({ profile, onProfileChange, onSignedOut, faceReady, onOpenFace, onOpenAfter }: Props) {
  const data = useDataStats();
  const scrollRef = useScrollMemory<HTMLDivElement>(`blackshard.scroll.${profile.id}.account`);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(profile.displayName);
  const [savingName, setSavingName] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [editingBirth, setEditingBirth] = useState(false);
  const [birthDraft, setBirthDraft] = useState(profile.birthDate ?? "");
  const [savingBirth, setSavingBirth] = useState(false);
  const [birthError, setBirthError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmLock, setConfirmLock] = useState(false);
  const [savingLanguage, setSavingLanguage] = useState(false);
  const genderSave = useAction();
  const initial = initialOf(profile.displayName);

  async function saveName(event?: FormEvent) {
    event?.preventDefault();
    const next = nameDraft.trim();
    if (!next || next === profile.displayName || savingName) return;
    setSavingName(true);
    setNameError(null);
    try {
      onProfileChange(await api.updateName(next));
      setEditingName(false);
    } catch (err) {
      setNameError(toBackendError(err).message);
    } finally {
      setSavingName(false);
    }
  }

  async function saveBirth() {
    if (!birthDraft || savingBirth) return;
    setSavingBirth(true);
    setBirthError(null);
    try {
      onProfileChange(await api.updateBirthDate(birthDraft));
      setEditingBirth(false);
    } catch (err) {
      setBirthError(toBackendError(err).message);
    } finally {
      setSavingBirth(false);
    }
  }

  async function changeLanguage(next: Language) {
    setSavingLanguage(true);
    setError(null);
    try {
      onProfileChange(await api.setProfileLanguage(next));
    } catch (err) {
      setError(toBackendError(err).message);
    } finally {
      setSavingLanguage(false);
    }
  }

  async function leave(lock: boolean) {
    setBusy(true);
    setError(null);
    try {
      if (lock) await leaveAfterSync("lock", () => api.collectiveLeaveSync(false), () => api.lockProfile());
      else await api.signOut();
      onSignedOut();
    } catch (err) {
      setError(toBackendError(err).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Page scrollRef={scrollRef} title={t.account.title} description={t.account.description}>
        {error && <Alert tone="destructive" onDismiss={() => setError(null)}>{error}</Alert>}

        <IdentityCard profile={profile} initial={initial} />

        <Section title={t.account.info.title}>
          {editingName ? (
            <form onSubmit={(event) => void saveName(event)} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 border-b border-border/50 py-4">
              <div className="min-w-0 flex-1 basis-56 space-y-1">
                <Text variant="label">{t.account.info.name}</Text>
                <Text variant="caption">{t.account.info.nameEditHint}</Text>
                {nameError && (
                  <Alert tone="destructive" onDismiss={() => setNameError(null)} className="mt-2">
                    {nameError}
                  </Alert>
                )}
              </div>
              <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                <Input
                  aria-label={t.account.info.name}
                  value={nameDraft}
                  onChange={(event) => setNameDraft(event.target.value)}
                  maxLength={256}
                  autoFocus
                  onFocus={(event) => event.currentTarget.select()}
                  onKeyDown={(event) => {
                    if (event.key !== "Escape" || savingName) return;
                    event.preventDefault();
                    setEditingName(false);
                    setNameError(null);
                    setNameDraft(profile.displayName);
                  }}
                  className="w-52"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={savingName}
                  onClick={() => {
                    setEditingName(false);
                    setNameError(null);
                    setNameDraft(profile.displayName);
                  }}
                >
                  {t.common.cancel}
                </Button>
                <Button type="submit" size="sm" disabled={!nameDraft.trim() || nameDraft.trim() === profile.displayName || savingName}>
                  {savingName && <Loader2 className="animate-spin" />} {t.common.save}
                </Button>
              </div>
            </form>
          ) : (
            <div className="flex items-center justify-between gap-6 border-b border-border/50 py-4">
              <div className="min-w-0 space-y-1">
                <Text variant="label">{t.account.info.name}</Text>
                <Text variant="caption">{t.account.info.nameHint}</Text>
              </div>
              <div className="flex min-w-0 shrink items-center gap-4">
                <Text variant="body" className="truncate text-[14px]">{profile.displayName}</Text>
                <Button
                  variant="outline"
                  size="sm"
                  className="shrink-0"
                  onClick={() => {
                    setNameDraft(profile.displayName);
                    setEditingName(true);
                  }}
                >
                  <Pencil /> {t.common.edit}
                </Button>
              </div>
            </div>
          )}
          <ProfilePhotoRow profileId={profile.id} faceReady={faceReady} onOpenFace={onOpenFace} />
          {editingBirth ? (
            <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 border-b border-border/50 py-4">
              <div className="min-w-0 flex-1 basis-56 space-y-1">
                <Text variant="label">{t.account.info.birthDate}</Text>
                <Text variant="caption">{t.account.info.birthEditHint}</Text>
                {birthError && (
                  <Alert tone="destructive" onDismiss={() => setBirthError(null)} className="mt-2">
                    {birthError}
                  </Alert>
                )}
              </div>
              <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                <DateField
                  label={t.account.info.birthDate}
                  value={birthDraft}
                  onChange={setBirthDraft}
                  min="1900-01-01"
                  max={todayIso()}
                  placeholder={t.account.info.birthPlaceholder}
                  initialMonth={`${new Date().getFullYear() - 30}-01`}
                  todayShortcut={false}
                  align="right"
                  className="w-52"
                />
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={savingBirth}
                  onClick={() => {
                    setEditingBirth(false);
                    setBirthError(null);
                    setBirthDraft(profile.birthDate ?? "");
                  }}
                >
                  {t.common.cancel}
                </Button>
                <Button size="sm" onClick={() => void saveBirth()} disabled={!birthDraft || birthDraft === profile.birthDate || savingBirth}>
                  {savingBirth && <Loader2 className="animate-spin" />} {t.common.save}
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-6 border-b border-border/50 py-4">
              <div className="min-w-0 space-y-1">
                <Text variant="label">{t.account.info.birthDate}</Text>
                <Text variant="caption">{t.account.info.birthHint}</Text>
              </div>
              <div className="flex shrink-0 items-center gap-4">
                <Text variant="body" className="text-[14px] tabular-nums">
                  {profile.birthDate ? formatMemoryDate(profile.birthDate) : t.account.info.notSet}
                </Text>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setBirthDraft(profile.birthDate ?? "");
                    setEditingBirth(true);
                  }}
                >
                  <Pencil /> {t.common.edit}
                </Button>
              </div>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-border/50 py-4">
            <div className="min-w-0 space-y-1">
              <Text variant="label">{t.account.info.gender}</Text>
              <Text variant="caption">{t.account.info.genderHint}</Text>
              <InlineError message={genderSave.error} />
            </div>
            <div className="flex shrink-0 items-center gap-3">
              {genderSave.busy && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
              <Segmented
                value={profile.gender}
                onChange={(next) => void genderSave.run(async () => onProfileChange(await api.updateGender(next as Gender)))}
                label={t.account.info.gender}
                options={GENDERS.map((value) => ({ value, label: t.common.genders[value] }))}
                disabled={genderSave.busy}
              />
            </div>
          </div>
          <Row label={t.account.info.created} value={formatDateTimeFull(profile.createdAt)} />
          <Row label={t.account.info.lastSignIn} value={profile.lastSignedInAt ? formatDateTime(profile.lastSignedInAt) : "—"} />
        </Section>

        <Section title={t.common.language} description={t.common.languageHint}>
          <div className="flex items-center gap-3">
            <LanguageSelect onChange={(next) => void changeLanguage(next)} disabled={savingLanguage || busy} className="w-full max-w-xs" />
            {savingLanguage && (
              <span className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" /> {t.common.saving}
              </span>
            )}
          </div>
        </Section>

        <PasswordSection onChanged={onProfileChange} />

        <EngramSection profile={profile} />

        <MemorySection stats={data.stats} onChanged={data.refresh} onOpenAfter={onOpenAfter} />

        <CleanupSection stats={data.stats} error={data.error} onRetry={data.refresh} onDone={data.setStats} />

        <NotificationsSection />

        <Section title={t.account.session.title} description={isRemote ? t.account.session.descriptionPhone : t.account.session.description}>
          <div className="divide-y divide-border/50">
            {!isRemote && (
              <div className="flex items-center justify-between gap-6 pb-3">
                <Text variant="small">{t.account.session.switchNote}</Text>
                <Button variant="outline" onClick={() => void leave(false)} disabled={busy} className="shrink-0">
                  {busy ? <Loader2 className="animate-spin" /> : <ArrowLeftRight />} {t.account.session.switchProfile}
                </Button>
              </div>
            )}
            <div className="flex items-center justify-between gap-6 py-3 first:pt-0 last:pb-0">
              <Text variant="small">{t.account.session.lockNote}</Text>
              <Button variant="outline" onClick={() => setConfirmLock(true)} disabled={busy} className="shrink-0">
                <Lock /> {t.account.session.lock}
              </Button>
            </div>
            {!isRemote && (
              <div className="flex items-center justify-between gap-6 pt-3">
                <Text variant="small">{t.account.session.quitNote}</Text>
                <Button variant="outline" onClick={() => void api.quitApp().catch((err) => setError(toBackendError(err).message))} disabled={busy} className="shrink-0">
                  <Power /> {t.account.session.quit}
                </Button>
              </div>
            )}
          </div>
        </Section>

        <Section
          title={t.account.danger.title}
          description={t.account.danger.description}
          className="border-t-destructive/50"
        >
          <Button variant="destructive" onClick={() => setConfirmDelete(true)} disabled={busy}>
            <Trash2 /> {t.account.danger.deleteUser}
          </Button>
        </Section>
      </Page>

      <LockProfileDialog open={confirmLock} onOpenChange={setConfirmLock} onConfirm={() => void leave(true)} />

      <DeleteProfileDialog profile={confirmDelete ? profile : null} onClose={() => setConfirmDelete(false)} onDeleted={() => onSignedOut()} />
    </>
  );
}
