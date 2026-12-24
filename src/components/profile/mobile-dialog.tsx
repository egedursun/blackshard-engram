import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { BrickWall, Camera, Check, CheckCircle2, Copy, MonitorSmartphone, Globe2, Link2, Loader2, MoonStar, PlusSquare, ScanLine, Settings2, Share, ShieldCheck, Smartphone, Trash2, Wifi, type LucideIcon } from "lucide-react";

import { api, toBackendError, type MobileDevice, type MobileFirewall, type MobileInvitation, type ManagedState, type MobileMode, type MobileOverview } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { usePaged } from "@/lib/use-paged";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Segmented } from "@/components/ui/segmented";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { ShardGlowIcon } from "@/components/shard-glow-icon";
import { LIST_PAGE, ListFooter } from "@/components/chat/settings/list-footer";
import { BuyCreditsDialog } from "@/pages/collective/buy-credits-dialog";
import { SetupWizard } from "@/pages/collective/setup-wizard";
import { useCollective } from "@/pages/collective/use-collective";
import { Bar } from "@/components/ui/skeleton";

const BUY_TARGET = { start: api.collectivePurchase, custom: api.collectiveTopUp };

const SELECTED_BORDER = {
  background: "linear-gradient(color-mix(in oklab, var(--card) 88%, var(--brand-violet)), var(--card)) padding-box, linear-gradient(135deg, var(--brand-violet), var(--brand-cyan) 55%, var(--brand-pink)) border-box",
};

type Tab = "pair" | "devices";
type Platform = "ios" | "android";

const STEP_ICONS: Record<Platform, LucideIcon[]> = {
  ios: [Camera, Share, ScanLine],
  android: [Camera, Link2, PlusSquare],
};

function guessPlatform(): Platform {
  return /Android/i.test(navigator.userAgent) ? "android" : "ios";
}

function Qr({ invitation }: { invitation: MobileInvitation | null }) {
  const D = t.mobile.dialog;
  const [copied, setCopied] = useState(false);
  useEffect(() => setCopied(false), [invitation]);
  return (
    <figure className="flex flex-col items-center gap-4">
      <div className="relative w-full max-w-[264px]">
        <span aria-hidden="true" className="pointer-events-none absolute -inset-8 rounded-[40px] bg-[radial-gradient(closest-side,color-mix(in_oklab,var(--brand-violet)_30%,transparent),transparent)] blur-2xl" />
        <div className="relative aspect-square rounded-[24px] bg-white p-[18px] shadow-[0_28px_70px_-30px_var(--brand-violet)] ring-1 ring-white/70">
          {invitation ? (
            <div role="img" aria-label={D.qrLabel} className="size-full [&>svg]:size-full" dangerouslySetInnerHTML={{ __html: invitation.svg }} />
          ) : (
            <div role="status" className="grid size-full place-items-center">
              <Bar className="size-full rounded-lg bg-neutral-200" />
              <span className="sr-only">{D.preparing}</span>
            </div>
          )}
        </div>
      </div>
      <figcaption className="flex max-w-[264px] items-start gap-2 text-[12px] leading-[1.45] text-muted-foreground">
        <ShieldCheck className="mt-px size-3.5 shrink-0 text-brand-cyan" aria-hidden="true" />
        {D.qrCaption}
      </figcaption>
      {invitation && (
        <div className="flex w-full max-w-[264px] gap-2">
          <Button variant="outline" size="sm" className="flex-1" onClick={() => void api.openExternal(import.meta.env.DEV ? `${window.location.origin}/mobile.html${invitation.url.slice(invitation.url.indexOf("#"))}` : invitation.url)}>
            <MonitorSmartphone /> {D.openHere}
          </Button>
          <Button variant="ghost" size="sm" className="shrink-0" aria-label={D.copyLink} title={D.copyLink} onClick={() => void navigator.clipboard.writeText(invitation.url).then(() => setCopied(true))}>
            {copied ? <Check className="text-success" /> : <Copy />}
          </Button>
        </div>
      )}
    </figure>
  );
}

function FirewallCard({ firewall, onChange, onManaged }: { firewall: MobileFirewall; onChange: (next: MobileFirewall) => void; onManaged?: () => void }) {
  const F = t.mobile.dialog.firewall;
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: "success" | "muted" | "destructive"; text: string } | null>(null);
  const allow = async () => {
    setBusy(true);
    setNote(null);
    try {
      const next = await api.mobileFirewallAllow();
      onChange(next);
      setNote(next.state === "open" ? { tone: "success", text: F.allowed } : { tone: "muted", text: F.stillClosed });
    } catch (err) {
      const failure = toBackendError(err);
      setNote({ tone: failure.code === "cancelled" ? "muted" : "destructive", text: failure.message });
    } finally {
      setBusy(false);
    }
  };
  if (firewall.state === "open" && note?.tone !== "success") return null;
  if (firewall.state === "open" && note) {
    return (
      <Alert tone="success" onDismiss={() => setNote(null)}>
        {note.text}
      </Alert>
    );
  }
  if (firewall.state === "unknown") return null;
  const body = firewall.locked
    ? (F.lockedBody[firewall.guard] ?? F.lockedBody.macos)
    : firewall.unverified
      ? F.unverifiedBody
      : firewall.blockAll
        ? (F.blockAllBody[firewall.guard] ?? F.body[firewall.guard] ?? F.body.macos)
        : ((firewall.state === "ask" ? F.askBody[firewall.guard] : undefined) ?? F.body[firewall.guard] ?? F.body.macos);
  return (
    <section aria-labelledby="firewall-title" className="relative overflow-hidden rounded-2xl bg-[linear-gradient(135deg,color-mix(in_oklab,var(--warning)_12%,var(--card)),var(--card)_60%)] p-5 ring-1 ring-inset ring-warning/30">
      <div className="flex items-start gap-4 max-sm:flex-col">
        <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-warning/30 to-warning/5 text-warning ring-1 ring-inset ring-warning/35">
          <BrickWall className="size-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1 space-y-3">
          <div className="space-y-1">
            <h3 id="firewall-title" className="text-[15px] font-semibold text-foreground">{firewall.unverified ? F.unverifiedTitle : firewall.state === "blocked" ? F.blockedTitle : F.askTitle}</h3>
            <p className="text-[13px] leading-relaxed text-muted-foreground">{body}</p>
            {!firewall.locked && !firewall.blockAll && !firewall.unverified && <p className="text-[12.5px] leading-relaxed text-muted-foreground/90">{F.scope}</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            {firewall.canAllow && (
              <Button onClick={() => void allow()} disabled={busy}>
                {busy ? <Loader2 className="animate-spin" /> : <ShieldCheck />}
                {busy ? F.waiting : F.allow}
              </Button>
            )}
            {firewall.locked && onManaged && (
              <Button onClick={onManaged}>
                <Globe2 /> {F.useManaged}
              </Button>
            )}
            {firewall.canOpenSettings && (
              <Button variant="outline" onClick={() => void api.mobileFirewallSettings().catch((err) => setNote({ tone: "destructive", text: toBackendError(err).message }))} disabled={busy}>
                <Settings2 /> {F.settings}
              </Button>
            )}
          </div>
          {firewall.managed && !firewall.locked && !firewall.unverified && !firewall.blockAll && firewall.guard === "macos" && (
            <ol className="space-y-2.5 rounded-xl bg-background/50 p-4 ring-1 ring-inset ring-border/70">
              <p className="pb-1 text-[12.5px] font-medium text-foreground/90">{F.managedTitle}</p>
              {F.managedSteps.map((step, index) => (
                <li key={step} className="flex items-start gap-3 text-[13px] leading-snug text-foreground/85">
                  <span className="grid size-6 shrink-0 place-items-center rounded-full bg-warning/15 text-[11.5px] font-semibold text-warning tabular-nums">{index + 1}</span>
                  <span className="min-w-0 pt-0.5">{step}</span>
                </li>
              ))}
              {firewall.appPath && (
                <li className="flex flex-wrap items-center gap-2 pt-1 pl-9">
                  <code className="min-w-0 truncate rounded-md bg-muted/60 px-2 py-1 font-mono text-[11.5px] text-muted-foreground" title={firewall.appPath}>{firewall.appPath}</code>
                  <Button size="sm" variant="outline" onClick={() => void navigator.clipboard.writeText(firewall.appPath ?? "").then(() => setNote({ tone: "muted", text: F.pathCopied }))}>
                    <Copy /> {F.copyPath}
                  </Button>
                </li>
              )}
            </ol>
          )}
          {busy && <p className="text-[12.5px] text-muted-foreground">{F.waitingHint[firewall.guard] ?? F.waitingHint.macos}</p>}
          {!firewall.locked && onManaged && (
            <p className="text-[12.5px] leading-snug text-muted-foreground">
              {F.orManaged}{" "}
              <button type="button" onClick={onManaged} className="cursor-pointer font-medium text-brand-cyan underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
                {F.useManaged}
              </button>
            </p>
          )}
          {note && <p role="status" className={cn("text-[12.5px] leading-snug", note.tone === "destructive" ? "text-destructive" : "text-muted-foreground")}>{note.text}</p>}
        </div>
      </div>
    </section>
  );
}

function Steps({ platform }: { platform: Platform }) {
  const steps = t.mobile.dialog[platform].steps;
  return (
    <ol className="relative">
      {steps.map((step, index) => {
        const Icon = STEP_ICONS[platform][index] ?? ScanLine;
        const last = index === steps.length - 1;
        return (
          <li key={step.title} className="relative flex gap-4 pb-5 last:pb-0">
            {!last && <span aria-hidden="true" className="absolute top-11 bottom-1 left-[19px] w-px bg-gradient-to-b from-brand-violet/40 to-border/20" />}
            <span className="relative grid size-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand-violet/20 via-brand-violet/8 to-brand-cyan/12 text-brand-lavender ring-1 ring-inset ring-brand-violet/30">
              <Icon className="size-[18px]" aria-hidden="true" />
              <span className="absolute -top-1.5 -right-1.5 grid size-[18px] place-items-center rounded-full bg-popover text-[10px] font-semibold text-foreground tabular-nums ring-1 ring-border">{index + 1}</span>
            </span>
            <div className="min-w-0 pt-0.5">
              <p className="text-[13.5px] font-medium text-foreground">{step.title}</p>
              <p className="mt-0.5 text-[12.5px] leading-5 text-muted-foreground">{step.body}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function ManagedLine({ state }: { state: ManagedState }) {
  const D = t.mobile.dialog;
  const tone = state === "ready" ? "bg-emerald-400" : state === "connecting" ? "bg-brand-cyan animate-pulse" : "bg-amber-400";
  return (
    <p className="flex items-start gap-2.5 rounded-xl bg-background/40 px-3 py-2 text-[12px] leading-5 text-muted-foreground ring-1 ring-inset ring-border/60" role="status">
      <span aria-hidden="true" className={cn("mt-[7px] size-1.5 shrink-0 rounded-full", tone)} />
      <span>{D.managedState[state]}</span>
    </p>
  );
}

function ModeCard({ icon: Icon, title, body, selected, onSelect, children }: { icon: LucideIcon; title: string; body: string; selected: boolean; onSelect: () => void; children?: ReactNode }) {
  return (
    <div
      role="radio"
      aria-checked={selected}
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onSelect();
        }
      }}
      style={selected ? SELECTED_BORDER : undefined}
      className={cn(
        "group relative flex cursor-pointer flex-col overflow-hidden rounded-2xl border p-4 text-left outline-none transition-[background-color,border-color,box-shadow,transform] focus-visible:ring-2 focus-visible:ring-ring",
        selected ? "border-transparent shadow-[0_18px_40px_-26px_var(--brand-violet)]" : "border-border/70 bg-card/40 hover:-translate-y-px hover:border-brand-violet/35 hover:bg-card/70",
      )}
    >
      {selected && <span aria-hidden="true" className="pointer-events-none absolute -top-16 -right-12 size-36 rounded-full bg-brand-violet/20 blur-3xl" />}
      <div className="relative flex items-center gap-3">
        <span className={cn("grid size-9 shrink-0 place-items-center rounded-xl ring-1 ring-inset transition-colors", selected ? "bg-brand-violet/20 text-brand-lavender ring-brand-violet/40" : "bg-accent/60 text-muted-foreground ring-border/60")}>
          <Icon className="size-[18px]" aria-hidden="true" />
        </span>
        <p className="min-w-0 flex-1 text-[14px] font-medium text-foreground">{title}</p>
        <span className={cn("grid size-5 shrink-0 place-items-center rounded-full ring-1 ring-inset transition-colors", selected ? "bg-gradient-to-br from-primary-from to-primary-to text-primary-foreground ring-transparent" : "ring-border")}>
          {selected && <Check className="size-3" strokeWidth={3} />}
        </span>
      </div>
      <p className="relative mt-2.5 text-[12.5px] leading-5 text-muted-foreground">{body}</p>
      {children && <div className="relative mt-auto pt-3">{children}</div>}
    </div>
  );
}

function DeviceRow({ device, onUnpair }: { device: MobileDevice; onUnpair: () => void }) {
  const D = t.mobile.dialog;
  return (
    <li className="flex items-center gap-3.5 px-4 py-3.5">
      <span className="relative grid size-10 shrink-0 place-items-center rounded-xl bg-accent/60 text-muted-foreground ring-1 ring-inset ring-border/60">
        <Smartphone className="size-[18px]" aria-hidden="true" />
        {device.connected && <span aria-hidden="true" className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-brand-cyan ring-2 ring-popover shadow-[0_0_8px_rgba(34,211,238,.9)]" />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13.5px] font-medium text-foreground">{device.name}</p>
        <p className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[12px] text-muted-foreground tabular-nums">
          <span className={cn(device.connected && "text-brand-cyan")}>{device.connected ? D.connected : device.lastSeen ? D.lastSeen(formatDateTime(device.lastSeen)) : D.neverSeen}</span>
          <span>{D.pairedAt(formatDateTime(device.pairedAt))}</span>
        </p>
      </div>
      <Button variant="ghost" size="sm" onClick={onUnpair} className="shrink-0 text-muted-foreground hover:text-destructive">
        <Trash2 /> <span className="max-md:sr-only">{D.unpair}</span>
      </Button>
    </li>
  );
}

export function MobileDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const D = t.mobile.dialog;
  const collective = useCollective();
  const { status, credits, refresh: refreshCollective } = collective;
  const managedReady = Boolean(status?.started && (credits?.balance.balanceMicro ?? 0) > 0);
  const [tab, setTab] = useState<Tab>("pair");
  const [platform, setPlatform] = useState<Platform>(guessPlatform);
  const [overview, setOverview] = useState<MobileOverview | null>(null);
  const [mode, setMode] = useState<MobileMode | null>(null);
  const [invitation, setInvitation] = useState<MobileInvitation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [joined, setJoined] = useState<string | null>(null);
  const [unpairing, setUnpairing] = useState<MobileDevice | null>(null);
  const [wizard, setWizard] = useState(false);
  const [buying, setBuying] = useState(false);
  const [firewall, setFirewall] = useState<MobileFirewall | null>(null);
  const known = useRef<Set<string> | null>(null);

  useEffect(() => {
    if (!open) {
      setFirewall(null);
      return;
    }
    let alive = true;
    const look = () => void api.mobileFirewall().then((next) => alive && setFirewall(next)).catch(() => undefined);
    look();
    window.addEventListener("focus", look);
    return () => {
      alive = false;
      window.removeEventListener("focus", look);
    };
  }, [open]);

  const invite = useCallback(async (next: MobileMode) => {
    setInvitation(null);
    try {
      setInvitation(await api.mobileInvite(next));
      setError(null);
    } catch (err) {
      setError(toBackendError(err).message);
    }
  }, []);

  useEffect(() => {
    if (!open) {
      setInvitation(null);
      setMode(null);
      setJoined(null);
      setTab("pair");
      known.current = null;
      return;
    }
    let alive = true;
    const load = () =>
      api
        .mobileOverview()
        .then((loaded) => {
          if (!alive) return;
          const before = known.current;
          const added = before ? loaded.devices.find((device) => !before.has(device.id)) : undefined;
          if (added) setJoined(added.name);
          known.current = new Set(loaded.devices.map((device) => device.id));
          setOverview(loaded);
        })
        .catch((err) => alive && setError(toBackendError(err).message));
    void load();
    let off: (() => void) | undefined;
    api
      .onMobileChanged(() => void load())
      .then((fn) => {
        if (alive) off = fn;
        else fn();
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      off?.();
      void api.mobileCancelInvite().catch(() => undefined);
    };
  }, [open]);

  useEffect(() => {
    if (!open || mode !== null || !overview || status === null) return;
    setMode(overview.devices.length > 0 ? overview.mode : managedReady ? "managed" : "local");
  }, [open, mode, overview, status, managedReady]);

  const deviceCount = overview?.devices.length ?? 0;
  const tunnel = overview?.tunnel ?? null;
  useEffect(() => {
    if (open && mode) void invite(mode);
  }, [open, mode, deviceCount, tunnel, invite]);

  const choose = (next: MobileMode) => {
    if (next === mode) return;
    if (next === "managed" && !managedReady) {
      setWizard(true);
      return;
    }
    setMode(next);
    if (overview && overview.devices.length > 0) void api.mobileSetMode(next).then(setOverview).catch((err) => setError(toBackendError(err).message));
  };

  const devices = overview?.devices ?? [];
  const paged = usePaged(devices, LIST_PAGE);

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
        <DialogContent className="max-w-[860px]">
          <div className="relative shrink-0 border-b border-border/60 px-7 pt-7 pb-5">
            <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand-violet/70 to-transparent" />
            <div className="flex items-start gap-4 pr-8">
              <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-brand-violet/25 via-brand-violet/10 to-brand-cyan/15 ring-1 ring-inset ring-brand-violet/35 shadow-[0_10px_30px_-14px_var(--brand-violet)]">
                <ShardGlowIcon icon={Smartphone} className="size-[22px]" lit />
              </span>
              <div className="min-w-0 pt-0.5">
                <DialogTitle className="text-[18px]">{D.title}</DialogTitle>
                <DialogDescription className="mt-1">{D.description}</DialogDescription>
              </div>
            </div>
            <Segmented<Tab>
              label={D.title}
              value={tab}
              onChange={setTab}
              className="mt-6"
              options={[
                { value: "pair", label: D.tabs.pair },
                { value: "devices", label: D.tabs.devices, count: deviceCount > 0 ? deviceCount : undefined },
              ]}
            />
          </div>

          <div className="min-h-0 overflow-y-auto px-7 pt-7 pb-7 scrollbar-thin [mask-image:linear-gradient(to_bottom,transparent,black_20px)]">
            {error && (
              <Alert tone="destructive" className="mb-5" onDismiss={() => setError(null)}>
                {error}
              </Alert>
            )}
            {firewall && (
              <div className="mb-7 empty:hidden">
                <FirewallCard firewall={firewall} onChange={setFirewall} onManaged={mode === "local" ? () => choose("managed") : undefined} />
              </div>
            )}

            {tab === "pair" ? (
              <div className="space-y-8">
                {joined && (
                  <Alert tone="success" onDismiss={() => setJoined(null)}>
                    <span className="inline-flex items-center gap-2">
                      <CheckCircle2 className="size-4 shrink-0 text-success" aria-hidden="true" />
                      {D.paired(joined)}
                    </span>
                  </Alert>
                )}
                {overview?.tunnel && (
                  <div className="flex items-start gap-3 rounded-xl bg-brand-cyan/[0.07] px-4 py-3 ring-1 ring-inset ring-brand-cyan/25">
                    <Globe2 className="mt-0.5 size-4 shrink-0 text-brand-cyan" aria-hidden="true" />
                    <div className="min-w-0 space-y-1">
                      <p className="text-[13px] font-medium text-foreground">{D.devTunnelTitle}</p>
                      <p className="font-mono text-[12px] break-all text-brand-cyan">{overview.tunnel}</p>
                      <p className="text-[12.5px] leading-relaxed text-muted-foreground">{D.devTunnelBody}</p>
                    </div>
                  </div>
                )}
                <div className="grid gap-9 md:grid-cols-[264px_minmax(0,1fr)] md:items-start">
                  <Qr invitation={invitation} />
                  <div className="min-w-0 space-y-6">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <p className="text-[13px] font-medium text-foreground">{D.platform}</p>
                      <Segmented<Platform>
                        label={D.platform}
                        value={platform}
                        onChange={setPlatform}
                        options={[
                          { value: "ios", label: D.ios.label },
                          { value: "android", label: D.android.label },
                        ]}
                      />
                    </div>
                    <Steps platform={platform} />
                  </div>
                </div>

                <section aria-label={D.mode} className="space-y-3">
                  <p className="text-[13px] font-medium text-foreground">{D.mode}</p>
                  <div role="radiogroup" aria-label={D.mode} className="grid items-stretch gap-3 sm:grid-cols-2">
                    <ModeCard icon={Wifi} title={D.local.title} body={D.local.body} selected={mode === "local"} onSelect={() => choose("local")} />
                    <ModeCard icon={Globe2} title={D.managed.title} body={D.managed.body} selected={mode === "managed"} onSelect={() => choose("managed")}>
                      {!managedReady && status !== null && (
                        <div className="flex items-center justify-between gap-3 rounded-xl bg-background/40 py-2 pr-2 pl-3 ring-1 ring-inset ring-border/60">
                          <span className="text-[12px] leading-5 text-muted-foreground">{D.managedNeeds}</span>
                          <Button
                            variant="tinted"
                            size="sm"
                            className="shrink-0"
                            onClick={(event) => {
                              event.stopPropagation();
                              setWizard(true);
                            }}
                          >
                            {D.managedSetup}
                          </Button>
                        </div>
                      )}
                      {mode === "managed" && overview && overview.managed !== "off" && !(!managedReady && status !== null) && <ManagedLine state={overview.managed} />}
                    </ModeCard>
                  </div>
                </section>

                {overview && !overview.keychain && <Alert tone="warning">{D.noKeychain}</Alert>}
              </div>
            ) : (
              <div className="space-y-4">
                {devices.length === 0 ? (
                  <div className="flex flex-col items-center rounded-2xl border border-dashed border-border/80 px-6 py-12 text-center">
                    <span className="grid size-12 place-items-center rounded-2xl bg-accent/60 text-muted-foreground ring-1 ring-inset ring-border/60">
                      <Smartphone className="size-5" aria-hidden="true" />
                    </span>
                    <p className="mt-4 text-[14px] font-medium text-foreground">{D.emptyTitle}</p>
                    <p className="mt-1 max-w-sm text-[12.5px] leading-5 text-muted-foreground">{D.emptyBody}</p>
                    <Button variant="tinted" size="sm" className="mt-5" onClick={() => setTab("pair")}>
                      <ScanLine /> {D.tabs.pair}
                    </Button>
                  </div>
                ) : (
                  <div className="overflow-hidden rounded-2xl border border-border/70 bg-card/40">
                    <ul className="max-h-[26rem] divide-y divide-border/60 overflow-y-auto scrollbar-thin">
                      {paged.visible.map((device) => (
                        <DeviceRow key={device.id} device={device} onUnpair={() => setUnpairing(device)} />
                      ))}
                    </ul>
                    <ListFooter count={devices.length} page={paged.page} pageCount={paged.pageCount} onPageChange={paged.setPage} />
                  </div>
                )}
                <p className="flex gap-2.5 text-[12px] leading-5 text-muted-foreground">
                  <MoonStar className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                  {D.awake}
                </p>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={unpairing !== null} onOpenChange={(next) => !next && setUnpairing(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{unpairing ? D.unpairTitle(unpairing.name) : ""}</AlertDialogTitle>
            <AlertDialogDescription>{D.unpairBody}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.common.cancel}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive-deep text-white hover:bg-destructive-deep/90"
              onClick={() => {
                const target = unpairing;
                setUnpairing(null);
                if (target) void api.mobileUnpair(target.id).then(setOverview).catch((err) => setError(toBackendError(err).message));
              }}
            >
              <Trash2 /> {D.unpairConfirm}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <SetupWizard
        purpose="sync"
        open={wizard}
        state={collective}
        onClose={() => setWizard(false)}
        onBuy={collective.internal ? undefined : () => setBuying(true)}
        onDone={() => {
          setWizard(false);
          void refreshCollective();
        }}
      />
      {!collective.internal && <BuyCreditsDialog open={buying} target={BUY_TARGET} balance={credits?.balance ?? null} joining={!status?.started} onClose={() => setBuying(false)} onPaid={() => void refreshCollective()} />}
    </>
  );
}
