import { useEffect, useState, type FormEvent } from "react";
import { ArchiveRestore, ArrowRight, CloudDownload, Brain, ChevronRight, Globe, Infinity as InfinityIcon, KeyRound, Loader2, Lock, Mic, Plus, Trash2, UserRound } from "lucide-react";

import { api, toBackendError, type Profile } from "@/lib/api";
import { language, setDeviceLanguage, t } from "@/i18n";
import { LanguageSelect } from "@/i18n/language-select";
import { formatDateTime, formatMemoryDate, todayIso } from "@/lib/format";
import { MAX_PROFILE_NAME_CHARS } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { ShardMark } from "@/components/icons";
import { ProfileCardAvatar } from "@/components/profile-avatar";
import { Aurora } from "@/components/ambient";
import { Alert } from "@/components/ui/alert";
import { NewPasswordFields, newPasswordValid } from "@/components/ui/password-input";
import { SignInDialog } from "@/components/profile/sign-in-dialog";
import { DeleteProfileDialog } from "@/components/profile/delete-profile-dialog";
import { EngramImportDialog } from "@/components/profile/engram-import-dialog";
import { CollectiveOpenDialog } from "@/components/profile/collective-open-dialog";
import { ShardGlowIcon } from "@/components/shard-glow-icon";
import { AboutScreen } from "@/about/about-page";
import { Beacon } from "@/about/beacon";
import { BRAND_LINE, POSITIONING, SLOGAN } from "@/about/content";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DateField } from "@/components/ui/date-field";
import { Section } from "@/components/ui/section";
import { Text } from "@/components/ui/typography";
import { Segmented } from "@/components/ui/segmented";
import { GENDERS, type Gender, type ProfileRuntime } from "@/lib/api/profiles";
import { usePaged } from "@/lib/use-paged";
import { LIST_PAGE, ListFooter } from "@/components/chat/settings/list-footer";
import { BadgeAnchor, NavBadge } from "@/components/ui/nav-badge";
import { Delayed, ListSkeleton } from "@/components/ui/skeleton";
import { initialOf } from "@/lib/people";
import { LoadError } from "@/components/ui/load-error";

function Avatar({ profile, unseen }: { profile: Profile; unseen: number }) {
  const initial = initialOf(profile.displayName);
  return (
    <BadgeAnchor>
      <ProfileCardAvatar profileId={profile.id} initial={initial} />
      <NavBadge count={unseen} ring="ring-background" label={t.profiles.users.unseen(unseen)} />
    </BadgeAnchor>
  );
}

function RuntimeState({ open }: { open: boolean }) {
  return open ? (
    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-brand-cyan/10 px-2 py-0.5 text-[11px] font-medium text-brand-cyan ring-1 ring-inset ring-brand-cyan/25">
      <span aria-hidden="true" className="size-1.5 rounded-full bg-brand-cyan shadow-[0_0_6px_rgba(34,211,238,.9)]" />
      {t.profiles.users.running}
    </span>
  ) : (
    <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-muted-foreground/80">
      <Lock className="size-3" /> {t.profiles.users.locked}
    </span>
  );
}

function WorldWaiting() {
  return (
    <span data-world-waiting className="mt-1 flex min-w-0 items-center gap-1.5 text-[12px] font-medium text-brand-cyan">
      <Globe aria-hidden="true" className="size-3.5 shrink-0" />
      <span className="truncate">{t.profiles.users.worldWaiting}</span>
    </span>
  );
}

interface Props {
  onSignedIn: (profile: Profile) => void;
  signInTo?: string | null;
  onTargetUsed?: () => void;
}

const GRADIENT_BORDER = {
  background: "linear-gradient(var(--card), var(--card)) padding-box, linear-gradient(90deg, color-mix(in oklab, var(--brand-violet) 70%, transparent), color-mix(in oklab, var(--brand-cyan) 55%, transparent), color-mix(in oklab, var(--brand-pink) 65%, transparent)) border-box",
};

export function ProfilesScreen({ onSignedIn, signInTo = null, onTargetUsed }: Props) {
  const [profiles, setProfiles] = useState<Profile[] | null>(null);
  const [name, setName] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [gender, setGender] = useState<Gender | "">("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [toSignIn, setToSignIn] = useState<Profile | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<Profile | null>(null);
  const [engramPath, setEngramPath] = useState<string | null>(null);
  const [openingCollective, setOpeningCollective] = useState(false);
  const pages = usePaged(profiles ?? [], LIST_PAGE);
  const [showAbout, setShowAbout] = useState(false);
  const [runtimes, setRuntimes] = useState<Record<string, ProfileRuntime>>({});

  useEffect(() => {
    let alive = true;
    const loadRuntimes = () =>
      void api
        .profileRuntimes()
        .then((list) => alive && setRuntimes(Object.fromEntries(list.map((r) => [r.id, r]))))
        .catch(() => undefined);
    const refresh = () => {
      loadRuntimes();
      void api
        .listProfiles()
        .then((list) => alive && setProfiles(list))
        .catch(() => undefined);
    };
    loadRuntimes();
    let off: (() => void) | undefined;
    api
      .onProfilesChanged(refresh)
      .then((fn) => {
        if (alive) off = fn;
        else fn();
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      off?.();
    };
  }, [profiles]);

  async function pickEngram() {
    setError(null);
    try {
      const path = await api.engramPickOpen();
      if (path) setEngramPath(path);
    } catch (err) {
      setError(toBackendError(err).message);
    }
  }

  const [listError, setListError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    api
      .listProfiles()
      .then((list) => {
        setListError(null);
        setProfiles(list);
        const target = signInTo ? list.find((p) => p.id === signInTo) : undefined;
        if (target) setToSignIn(target);
        onTargetUsed?.();
      })
      .catch((err) => setListError(toBackendError(err).message));
  }, [attempt]);

  async function create(e: FormEvent) {
    e.preventDefault();
    if (nameInvalid || birthInvalid || !gender || !newPasswordValid(password, confirm)) return;
    setBusy("new");
    setError(null);
    let created: Profile | null = null;
    try {
      created = await api.createProfile(name.trim(), birthDate, gender, password, language());
      onSignedIn(await api.signIn(created.id, password));
    } catch (err) {
      setError(toBackendError(err).message);
      setBusy(null);
      if (created) void api.listProfiles().then(setProfiles).catch(() => undefined);
    }
  }

  const trimmed = name.trim();
  const nameInvalid = trimmed.length === 0 || trimmed.length > MAX_PROFILE_NAME_CHARS;
  const birthInvalid = birthDate === "";
  const today = todayIso();

  if (showAbout) return <AboutScreen onBack={() => setShowAbout(false)} />;

  return (
    <div className="relative h-full overflow-y-auto scrollbar-thin">
      <Aurora />

      <div className="absolute top-[calc(var(--titlebar-inset)+12px)] right-8 z-20">
        <LanguageSelect compact floating onChange={setDeviceLanguage} disabled={busy !== null} className="w-[140px]" />
      </div>

      <div className="relative z-10 mx-auto flex w-full max-w-3xl flex-col gap-8 px-8 pt-16 pb-16">
        <div className="flex flex-col items-center gap-7 text-center">
          <div className="flex flex-col items-center gap-4">
            <Beacon strength="strong" label={t.shell.whatIs} onClick={() => setShowAbout(true)} tooltipSide="bottom" className="glass size-24 rounded-[28px] ring-1 ring-inset ring-white/10">
              <ShardMark className="h-16 w-auto" />
            </Beacon>
            <span className="brand-text text-[22px] font-semibold tracking-[0.02em]">BlackShard</span>
          </div>
          <div className="space-y-4">
            <h1 className="mx-auto max-w-2xl text-balance text-[34px] leading-[1.15] font-semibold tracking-[-0.03em] text-foreground">{SLOGAN}</h1>
            <p className="brand-text text-[18px] font-semibold tracking-[-0.01em]">{BRAND_LINE}</p>
            <p className="mx-auto max-w-xl text-pretty text-[13.5px] leading-6 text-muted-foreground">{POSITIONING}</p>
          </div>
          <div className="relative w-full overflow-hidden rounded-2xl bg-card/40 px-4 pt-7 pb-6 ring-1 ring-inset ring-border/70">
            <span aria-hidden="true" className="absolute top-[50px] right-[16.67%] left-[16.67%] h-px bg-gradient-to-r from-brand-violet/70 via-brand-cyan/70 to-brand-pink/70" />
            <ol className="relative grid grid-cols-3">
              {[
                { icon: Mic, ...t.profiles.steps.tell, tone: "text-brand-lavender ring-brand-violet/45 shadow-[0_0_28px_-6px_rgba(167,139,250,.9)]" },
                { icon: Brain, ...t.profiles.steps.shape, tone: "text-brand-cyan ring-brand-cyan/45 shadow-[0_0_28px_-6px_rgba(34,211,238,.9)]" },
                { icon: InfinityIcon, ...t.profiles.steps.live, tone: "text-brand-pink ring-brand-pink/45 shadow-[0_0_28px_-6px_rgba(244,114,182,.9)]" },
              ].map((step) => (
                <li key={step.title} className="flex flex-col items-center px-4 text-center">
                  <span className={cn("grid size-11 place-items-center rounded-full bg-background ring-1 ring-inset", step.tone)}>
                    <step.icon className="size-[18px]" />
                  </span>
                  <span className="mt-3.5 text-[15px] font-semibold tracking-[-0.01em] text-foreground">{step.title}</span>
                  <span className="mt-1.5 max-w-[210px] text-[12.5px] leading-5 text-muted-foreground">{step.body}</span>
                </li>
              ))}
            </ol>
          </div>
          <button type="button" onClick={() => setShowAbout(true)} className="group flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1 text-[13.5px] font-medium text-brand-cyan outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            {t.profiles.aboutLink}
            <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
          </button>
        </div>

        {error && <Alert tone="destructive" onDismiss={() => setError(null)}>{error}</Alert>}

        <Section title={t.profiles.users.title} description={t.profiles.users.description}>
          {listError && profiles === null ? (
            <LoadError
              compact
              title={t.profiles.users.loadFailed}
              detail={listError}
              onRetry={() => {
                setListError(null);
                setAttempt((n) => n + 1);
              }}
            />
          ) : profiles === null ? (
            <Delayed>
              <ListSkeleton rows={4} lines={2} lead />
            </Delayed>
          ) : profiles.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-8 text-center">
              <UserRound className="size-8 text-muted-foreground" aria-hidden="true" />
              <Text variant="h3">{t.profiles.users.emptyTitle}</Text>
              <Text variant="small">{t.profiles.users.emptyBody}</Text>
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-border">
              <ul className="divide-y divide-border">
                {pages.visible.map((p) => (
                  <li key={p.id} className="group flex items-center gap-3 bg-background/30 pr-2 transition-colors hover:bg-accent/40">
                    <button
                      type="button"
                      onClick={() => setToSignIn(p)}
                      disabled={busy !== null}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-4 px-5 py-4 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-wait disabled:opacity-60"
                    >
                      <Avatar profile={p} unseen={runtimes[p.id]?.unseen ?? 0} />
                      <span className="min-w-0 flex-1">
                        <span className="flex min-w-0 items-center gap-2.5">
                          <span className="truncate text-[15px] font-medium text-foreground">{p.displayName}</span>
                          {runtimes[p.id] && <RuntimeState open={runtimes[p.id].open} />}
                        </span>
                        <span className="mt-0.5 block truncate text-[13px] text-muted-foreground">
                          {[
                            p.birthDate ? t.profiles.users.born(formatMemoryDate(p.birthDate)) : null,
                            p.lastSignedInAt ? t.profiles.users.lastSignIn(formatDateTime(p.lastSignedInAt)) : t.profiles.users.created(formatDateTime(p.createdAt)),
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                        {runtimes[p.id]?.worldWaiting && !runtimes[p.id].open && <WorldWaiting />}
                      </span>
                      {p.passwordChangeRequired && (
                        <span className="hidden shrink-0 items-center gap-1 rounded-full bg-warning/10 px-2 py-0.5 text-[11px] font-medium text-warning ring-1 ring-inset ring-warning/25 sm:inline-flex">
                          <KeyRound className="size-3" /> {t.profiles.users.passwordRenew}
                        </span>
                      )}
                      <ChevronRight className="size-4 shrink-0 text-muted-foreground/70 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setToDelete(p)}
                      disabled={busy !== null}
                      aria-label={t.profiles.users.deleteUser(p.displayName)}
                      className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </li>
                ))}
              </ul>
              <ListFooter count={profiles.length} page={pages.page} pageCount={pages.pageCount} onPageChange={pages.setPage} />
            </div>
          )}
          <div className="mt-4 flex items-center justify-between gap-6 rounded-xl border border-dashed border-border px-5 py-4">
            <div className="flex min-w-0 items-center gap-4">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-cyan/10 text-brand-cyan ring-1 ring-inset ring-brand-cyan/20">
                <ArchiveRestore className="size-[18px]" />
              </span>
              <div className="min-w-0">
                <p className="text-[14px] font-medium text-foreground">{t.profiles.importCard.title}</p>
                <p className="mt-0.5 text-[12.5px] text-muted-foreground">{t.profiles.importCard.body}</p>
              </div>
            </div>
            <Button variant="outline" onClick={() => void pickEngram()} disabled={busy !== null} className="shrink-0">
              <ArchiveRestore /> {t.profiles.importCard.action}
            </Button>
          </div>
          <div className="group relative mt-3 overflow-hidden rounded-xl border border-transparent" style={GRADIENT_BORDER}>
            <div className="relative flex items-center justify-between gap-6 px-5 py-4">
              <span aria-hidden="true" className="pointer-events-none absolute -top-16 -left-10 size-40 rounded-full bg-brand-violet/15 blur-3xl" />
              <span aria-hidden="true" className="pointer-events-none absolute -right-10 -bottom-16 size-40 rounded-full bg-brand-cyan/10 blur-3xl" />
              <div className="relative flex min-w-0 items-center gap-4">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand-violet/20 to-brand-cyan/15 ring-1 ring-inset ring-brand-violet/35">
                  <ShardGlowIcon icon={CloudDownload} className="size-[18px]" lit />
                </span>
                <div className="min-w-0">
                  <p className="bg-gradient-to-r from-brand-lavender via-foreground to-brand-cyan bg-clip-text text-[14px] font-semibold text-transparent">{t.collective.open.title}</p>
                  <p className="mt-0.5 text-[12.5px] text-muted-foreground">{t.collective.open.cardBody}</p>
                </div>
              </div>
              <Button onClick={() => setOpeningCollective(true)} disabled={busy !== null} className="relative shrink-0">
                <CloudDownload /> {t.collective.open.action}
              </Button>
            </div>
          </div>
        </Section>

        <Section title={t.profiles.create.title} description={t.profiles.create.description}>
          <form onSubmit={create} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_200px_auto] sm:items-end">
              <div className="space-y-1.5">
                <label htmlFor="profile-name" className="block text-[12.5px] font-medium text-muted-foreground">
                  {t.profiles.create.name}
                </label>
                <Input
                  id="profile-name"
                  autoComplete="off"
                  maxLength={MAX_PROFILE_NAME_CHARS + 10}
                  placeholder={t.profiles.create.namePlaceholder}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  aria-invalid={name.length > 0 && nameInvalid}
                />
              </div>
              <div className="space-y-1.5">
                <span className="block text-[12.5px] font-medium text-muted-foreground">{t.profiles.create.birthDate}</span>
                <DateField
                  label={t.profiles.create.birthDate}
                  value={birthDate}
                  onChange={setBirthDate}
                  min="1900-01-01"
                  max={today}
                  placeholder={t.profiles.create.birthPlaceholder}
                  initialMonth={`${new Date().getFullYear() - 30}-01`}
                  todayShortcut={false}
                  align="right"
                />
              </div>
              <div className="space-y-1.5">
                <span className="block text-[12.5px] font-medium text-muted-foreground">{t.profiles.create.gender}</span>
                <Segmented value={gender} onChange={(next) => setGender(next as Gender)} label={t.profiles.create.gender} options={GENDERS.map((value) => ({ value, label: t.common.genders[value] }))} disabled={busy !== null} className="h-10 items-center" />
              </div>
            </div>
            <NewPasswordFields idPrefix="profile-password" value={password} confirm={confirm} onChange={setPassword} onConfirmChange={setConfirm} disabled={busy !== null} />
            <div className="flex flex-col gap-3 border-t border-border/60 pt-4 sm:flex-row sm:items-center sm:justify-between">
              <Text variant="caption" className="max-w-md">
                {t.profiles.create.note}
              </Text>
              <Button type="submit" disabled={nameInvalid || birthInvalid || !gender || !newPasswordValid(password, confirm) || busy !== null} className="h-10 shrink-0 px-5">
                {busy === "new" ? <Loader2 className="animate-spin" /> : <Plus />}
                {t.profiles.create.submit}
              </Button>
            </div>
          </form>
        </Section>
      </div>

      <EngramImportDialog path={engramPath} onClose={() => setEngramPath(null)} onImported={(p) => {
        setEngramPath(null);
        onSignedIn(p);
      }} />
      <CollectiveOpenDialog open={openingCollective} onClose={() => setOpeningCollective(false)} onImported={(p) => {
        setOpeningCollective(false);
        onSignedIn(p);
      }} />
      <SignInDialog profile={toSignIn} onClose={() => setToSignIn(null)} onSignedIn={onSignedIn} />
      <DeleteProfileDialog
        profile={toDelete}
        onClose={() => setToDelete(null)}
        onDeleted={(removed) => {
          setToDelete(null);
          setProfiles((prev) => (prev ? prev.filter((p) => p.id !== removed.id) : prev));
        }}
      />
    </div>
  );
}
