import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowLeft, ArrowLeftRight, BellRing, ChevronRight, KeyRound, Loader2, LockKeyhole, Monitor, RefreshCw, ScanLine, Share, Smartphone, SmartphoneNfc, Users, WifiOff } from "lucide-react";

import { setLanguage, t, useLanguage } from "@/i18n";
import { initialOf } from "@/lib/people";
import { connectRemote, type UnlistenFn } from "@/lib/api/core";
import { Aurora } from "@/components/ambient";
import { ShardMark } from "@/components/icons";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { PasswordInput } from "@/components/ui/password-input";
import App, { expectProfile } from "@/App";

import { fileUrlFor, listenForPages, registerWorker, reloadWhenIdle, serveFiles } from "./bridge";
import { PHONE_NOTIFY_EVENT, PHONE_SIGNED_OUT_EVENT, PHONE_SWITCH_EVENT, type PhoneNotifyDetail } from "@/lib/open-page";
import { forgetPairing, Link, RemoteError, savePairing, storedPairing, storedPairings, ticketFrom, type Account, type Hello, type Joined, type Pairing, type Ticket } from "./link";
import { Scanner } from "./scanner";
import { allow, markAsked, register, shouldAsk } from "./push";
import { Delayed, ListSkeleton } from "@/components/ui/skeleton";
import { formatTimeWithSeconds } from "@/lib/format";
import { deviceKind } from "@/lib/platform";

export const MIN_CONNECTING_MS = 1400;
export const REDIAL_MS = 600;

type Screen =
  | { kind: "boot" }
  | { kind: "install" }
  | { kind: "welcome" }
  | { kind: "scan"; message: string | null }
  | { kind: "pairing" }
  | { kind: "connecting" }
  | { kind: "unreachable"; tries: number; at: number }
  | { kind: "locked"; name: string; error: string | null; busy: boolean }
  | { kind: "desktopOld"; desktop: string }
  | { kind: "updating" }
  | { kind: "unpaired" }
  | { kind: "notify"; vapid: string | null }
  | { kind: "accounts"; list: Account[] | null; error: string | null }
  | { kind: "join"; account: Account; error: string | null; busy: boolean }
  | { kind: "ready" };

function standalone(): boolean {
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

function apple(): boolean {
  const homeScreen = typeof (navigator as Navigator & { standalone?: boolean }).standalone === "boolean";
  return homeScreen && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
}

function deviceName(): string {
  const ua = navigator.userAgent;
  const platform = deviceKind();
  const browser = /SamsungBrowser/.test(ua) ? "Samsung Internet" : /EdgA?\//.test(ua) ? "Edge" : /Firefox|FxiOS/.test(ua) ? "Firefox" : /CriOS|Chrome/.test(ua) ? "Chrome" : "Safari";
  return t.mobile.phone.deviceName(platform, browser);
}

function compare(a: string, b: string): number {
  const pa = a.split(/[.-]/).map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.split(/[.-]/).map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return Math.sign(diff);
  }
  return 0;
}

function routeOf(fresh: string[] | undefined, kept: string[] | undefined): string[] {
  return fresh && fresh.length > 0 ? fresh : (kept ?? []);
}

function pairingFrom(ticket: Ticket, hello: Hello): Pairing {
  return { profile: hello.profile, name: hello.name, peer: ticket.k, certhash: ticket.c, port: hello.port || ticket.o, ips: Array.from(new Set([...ticket.i, ...hello.ips])), mode: hello.mode, keychain: hello.keychain, relay: routeOf(hello.relay, ticket.r), stun: routeOf(hello.stun, ticket.s), collective: hello.collective ?? ticket.x ?? null, tunnel: hello.tunnel ?? ticket.w ?? null };
}

function refreshed(pairing: Pairing, hello: Hello): Pairing {
  const ips = Array.from(new Set([...pairing.ips, ...hello.ips]));
  return { ...pairing, name: hello.name, port: hello.port || pairing.port, ips, mode: hello.mode, keychain: hello.keychain, relay: routeOf(hello.relay, pairing.relay), stun: routeOf(hello.stun, pairing.stun), collective: hello.collective ?? pairing.collective ?? null, tunnel: hello.tunnel ?? pairing.tunnel ?? null };
}

const UPDATE_GUARD = "blackshard.mobile.updated";

const RISE = "motion-safe:animate-[bs-rise_0.7s_cubic-bezier(0.2,0.8,0.2,1)_both]";

function Crystal({ busy, icon }: { busy?: boolean; icon?: ReactNode }) {
  return (
    <span className={cn("relative grid size-[96px] place-items-center", !busy && "motion-safe:animate-[bs-float_6s_ease-in-out_infinite]")}>
      <span aria-hidden="true" className="absolute -inset-6 rounded-full bg-[radial-gradient(closest-side,color-mix(in_oklab,var(--brand-violet)_55%,transparent),transparent)] blur-xl motion-safe:animate-[bs-halo_3.2s_ease-in-out_infinite]" />
      <span aria-hidden="true" className="absolute inset-0 overflow-hidden rounded-[30px]">
        <span className={cn("absolute -inset-[60%] bg-[conic-gradient(from_0deg,var(--brand-violet),var(--brand-cyan),var(--brand-pink),var(--brand-lavender),var(--brand-violet))]", busy ? "motion-safe:animate-[spin_2.4s_linear_infinite]" : "opacity-70 motion-safe:animate-[spin_9s_linear_infinite]")} />
      </span>
      <span className="relative grid size-[90px] place-items-center rounded-[27px] bg-[linear-gradient(150deg,#1d1745,#0b0e1f_60%,#1f0f29)] ring-1 ring-inset ring-white/10">
        <span aria-hidden="true" className="absolute inset-x-4 top-1.5 h-4 rounded-full bg-white/10 blur-[4px]" />
        {icon ?? <ShardMark className="h-11 w-auto" />}
      </span>
    </span>
  );
}

function Link2Devices() {
  const P = t.mobile.phone;
  const node = (Icon: typeof Smartphone, label: string) => (
    <span className="flex flex-col items-center gap-2">
      <span className="grid size-11 place-items-center rounded-2xl bg-card/70 text-foreground/85 ring-1 ring-inset ring-border/70 backdrop-blur">
        <Icon className="size-5" aria-hidden="true" />
      </span>
      <span className="text-[11.5px] text-muted-foreground">{label}</span>
    </span>
  );
  return (
    <div aria-hidden="true" className="flex items-start gap-3">
      {node(Smartphone, P.phoneLabel)}
      <span className="relative mt-[21px] h-[2px] w-28 overflow-hidden rounded-full bg-gradient-to-r from-brand-violet/35 via-brand-cyan/35 to-brand-pink/35">
        <span className="absolute inset-y-0 left-0 w-1/4 rounded-full bg-gradient-to-r from-transparent via-white to-transparent shadow-[0_0_12px_rgba(255,255,255,.8)] motion-safe:animate-[bs-beam_1.8s_cubic-bezier(0.45,0,0.55,1)_infinite]" />
        <span className="absolute inset-y-0 left-0 w-1/4 rounded-full bg-gradient-to-r from-transparent via-brand-cyan to-transparent motion-safe:animate-[bs-beam_1.8s_cubic-bezier(0.45,0,0.55,1)_0.9s_infinite]" />
      </span>
      {node(Monitor, P.desktopLabel)}
    </div>
  );
}

function sendError(err: unknown, fallback: string): string {
  if (err instanceof RemoteError && err.code === "unreachable") return t.mobile.phone.sendUnreachable;
  if (err instanceof RemoteError && err.message) return err.message;
  return fallback;
}

function pairingOf(joined: Joined): Pairing {
  const h = joined.hello;
  return { profile: h.profile, name: h.name, peer: joined.peer, certhash: joined.certhash, port: h.port, ips: h.ips, mode: h.mode, keychain: h.keychain, relay: h.relay ?? [], stun: h.stun ?? [], collective: h.collective ?? null, tunnel: h.tunnel ?? null };
}

function AccountAvatar({ account }: { account: Pick<Account, "name" | "photo" | "profile"> }) {
  let hue = 0;
  for (const c of account.profile) hue = (hue * 31 + c.charCodeAt(0)) % 360;
  if (account.photo) return <img src={account.photo} alt="" className="size-12 shrink-0 rounded-2xl object-cover ring-1 ring-white/15" />;
  return (
    <span className="grid size-12 shrink-0 place-items-center rounded-2xl text-[18px] font-semibold text-white ring-1 ring-white/15" style={{ background: `linear-gradient(140deg, oklch(0.5 0.15 ${hue}), oklch(0.4 0.12 ${(hue + 50) % 360}))` }}>
      {initialOf(account.name)}
    </span>
  );
}

function PasswordNote({ id, error, help }: { id: string; error: string | null; help: string }) {
  return error ? (
    <p id={id} role="alert" className="text-left text-[13px] leading-5 text-destructive">
      {error}
    </p>
  ) : (
    <p id={id} className="text-left text-[12.5px] leading-5 text-muted-foreground">
      {help}
    </p>
  );
}

function Stage({ icon, title, body, children, busy, hint }: { icon?: ReactNode; title: string; body?: ReactNode; children?: ReactNode; busy?: boolean; hint?: string }) {
  return (
    <div className="relative flex min-h-full flex-col overflow-hidden px-6 pt-[max(var(--safe-head),3rem)] pb-[max(var(--safe-bottom),2rem)]">
      <Aurora />
      <div className="relative z-10 flex flex-1 flex-col items-center justify-center text-center">
        <span className={RISE}>
          <Crystal busy={busy} icon={icon} />
        </span>
        <h1 className={cn("mt-9 max-w-[22rem] text-[25px] leading-[1.15] font-semibold tracking-[-0.02em] text-foreground [animation-delay:90ms]", RISE)}>{title}</h1>
        {body && <div className={cn("mt-3 max-w-[22rem] text-[14.5px] leading-6 text-muted-foreground [animation-delay:160ms]", RISE)}>{body}</div>}
        {busy && (
          <div className={cn("mt-10 flex flex-col items-center gap-5 [animation-delay:220ms]", RISE)}>
            <Link2Devices />
            {hint && <p className="max-w-[18rem] text-[12.5px] leading-5 text-muted-foreground/90">{hint}</p>}
          </div>
        )}
      </div>
      {children && <div className={cn("relative z-10 mx-auto flex w-full max-w-[22rem] flex-col gap-3 [animation-delay:260ms]", RISE)}>{children}</div>}
    </div>
  );
}

export function Phone() {
  useLanguage();
  const P = t.mobile.phone;
  const [screen, setScreen] = useState<Screen>({ kind: "boot" });
  const [pairing, setPairing] = useState<Pairing | null>(() => storedPairing());
  const link = useRef<Link | null>(null);
  const files = useRef<UnlistenFn | null>(null);
  const [password, setPassword] = useState("");
  const tries = useRef(0);
  const vapid = useRef<string | null>(null);
  const connectStarted = useRef(0);

  const unreachableNow = useCallback(() => {
    tries.current += 1;
    const wait = Math.max(0, MIN_CONNECTING_MS - (Date.now() - connectStarted.current));
    window.setTimeout(() => setScreen({ kind: "unreachable", tries: tries.current, at: Date.now() }), wait);
  }, []);

  const fail = useCallback(
    (err: unknown) => {
      if (err instanceof RemoteError && err.code === "unpaired") {
        const here = storedPairing();
        if (here) forgetPairing(here.profile);
        setScreen({ kind: "unpaired" });
      }
      else if (err instanceof RemoteError && err.code === "locked") setScreen((current) => ({ kind: "locked", name: current.kind === "locked" ? current.name : (storedPairing()?.name ?? ""), error: null, busy: false }));
      else unreachableNow();
    },
    [unreachableNow],
  );

  const arrive = useCallback(
    async (hello: Hello, current: Pairing) => {
      expectProfile(hello.profile);
      vapid.current = hello.vapid ?? null;
      setLanguage(hello.language);
      const next = refreshed(current, hello);
      savePairing(next);
      setPairing(next);
      const order = compare(hello.desktop, __APP_VERSION__);
      if (order < 0) {
        setScreen({ kind: "desktopOld", desktop: hello.desktop });
        return;
      }
      if (order > 0) {
        setScreen({ kind: "updating" });
        if (sessionStorage.getItem(UPDATE_GUARD) !== hello.desktop) {
          sessionStorage.setItem(UPDATE_GUARD, hello.desktop);
          const registration = await navigator.serviceWorker?.getRegistration().catch(() => undefined);
          await registration?.update().catch(() => undefined);
          if (reloadWhenIdle()) return;
        }
      }
      if (hello.locked) {
        setScreen({ kind: "locked", name: hello.name, error: null, busy: false });
        return;
      }
      if (shouldAsk()) {
        setScreen({ kind: "notify", vapid: hello.vapid ?? null });
        return;
      }
      if (link.current) void register(link.current, hello.vapid).catch(() => undefined);
      tries.current = 0;
      setScreen({ kind: "ready" });
    },
    [],
  );

  const open = useCallback(
    async (current: Pairing) => {
      connectStarted.current = Date.now();
      setScreen({ kind: "connecting" });
      await link.current?.stop().catch(() => undefined);
      const next = new Link(current);
      link.current = next;
      files.current?.();
      files.current = serveFiles(next);
      connectRemote({
        call: (cmd, args) => next.call(cmd, args).catch((err) => {
          if (err instanceof RemoteError && (err.code === "locked" || err.code === "unpaired")) fail(err);
          throw err;
        }),
        upload: (cmd, bytes, headers) => next.upload(cmd, bytes, headers),
        subscribe: (event, handler) => next.subscribe(event, handler),
        fileUrl: (path) => fileUrlFor(path),
        stage: (file, name) => next.stage(file, name),
      });
      try {
        await arrive(await next.hello(), current);
      } catch (err) {
        fail(err);
      }
    },
    [arrive, fail],
  );

  const [pending, setPending] = useState<Ticket | null>(null);
  const pair = useCallback(
    async (ticket: Ticket) => {
      setPending(ticket);
      setScreen({ kind: "pairing" });
      const next = new Link(ticket);
      try {
        const hello = await next.pair(ticket.t, deviceName());
        await next.stop();
        const made = pairingFrom(ticket, hello);
        savePairing(made);
        setPairing(made);
        setPending(null);
        history.replaceState(null, "", window.location.pathname + window.location.search);
        await open(made);
      } catch (err) {
        await next.stop().catch(() => undefined);
        if (err instanceof RemoteError && err.code === "pairing") setScreen({ kind: "scan", message: err.message });
        else fail(err);
      }
    },
    [fail, open],
  );

  const booted = useRef(false);
  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    listenForPages();
    void (async () => {
      await registerWorker();
      const ticket = ticketFrom(window.location.hash);
      if (apple() && !standalone()) {
        setScreen({ kind: "install" });
        return;
      }
      if (ticket) {
        await pair(ticket);
        return;
      }
      const saved = storedPairing();
      if (saved) await open(saved);
      else setScreen({ kind: "welcome" });
    })();
  }, [open, pair]);

  useEffect(() => {
    const signedOut = () => {
      const current = link.current;
      const saved = storedPairing();
      if (!current || !saved) return;
      setScreen({ kind: "connecting" });
      void current
        .hello()
        .then((hello) => arrive(hello, saved))
        .catch(fail);
    };
    window.addEventListener(PHONE_SIGNED_OUT_EVENT, signedOut);
    return () => window.removeEventListener(PHONE_SIGNED_OUT_EVENT, signedOut);
  }, [arrive, fail]);

  useEffect(() => {
    const current = link.current;
    if (!current || screen.kind !== "ready") return;
    return current.onStatus((up) => {
      if (up) return;
      setTimeout(() => {
        void current
          .connect()
          .then(() => undefined)
          .catch(() => {
            connectStarted.current = Date.now();
            unreachableNow();
          });
      }, REDIAL_MS);
    });
  }, [screen.kind, unreachableNow]);

  const scanned = useCallback(
    (text: string) => {
      const ticket = ticketFrom(text.includes("#") ? text.slice(text.indexOf("#")) : text);
      if (!ticket) {
        setScreen({ kind: "scan", message: P.notTicket });
        return;
      }
      void pair(ticket);
    },
    [P.notTicket, pair],
  );

  const unlock = async (event: FormEvent) => {
    event.preventDefault();
    if (screen.kind !== "locked" || !link.current || !pairing || !password) return;
    setScreen({ ...screen, busy: true, error: null });
    try {
      const hello = await link.current.unlock(password);
      setPassword("");
      await arrive(hello, pairing);
    } catch (err) {
      if (err instanceof RemoteError && err.code === "unpaired") fail(err);
      else setScreen({ ...screen, busy: false, error: sendError(err, P.sendUnreachable) });
    }
  };

  const showAccounts = useCallback(async () => {
    setScreen({ kind: "accounts", list: null, error: null });
    const here = pairing?.profile;
    let removed = false;
    let failure: unknown = null;
    try {
      const list = (await link.current?.accounts()) ?? [];
      setScreen({ kind: "accounts", list, error: null });
      return;
    } catch (err) {
      removed = err instanceof RemoteError && err.code === "unpaired";
      failure = err;
    }
    if (removed) {
      for (const other of storedPairings().filter((p) => p.profile !== here)) {
        const next = new Link(other);
        try {
          const list = await next.accounts();
          await link.current?.stop().catch(() => undefined);
          link.current = next;
          setScreen({ kind: "accounts", list: list.map((account) => ({ ...account, current: false })), error: null });
          return;
        } catch (err) {
          await next.stop().catch(() => undefined);
          failure = err;
        }
      }
    }
    const known: Account[] = storedPairings()
      .filter((p) => !removed || p.profile !== here)
      .map((p) => ({ profile: p.profile, name: p.name, photo: null, paired: true, locked: true, current: p.profile === here }));
    setScreen({ kind: "accounts", list: known, error: failure instanceof RemoteError && failure.message ? failure.message : P.accountsOffline });
  }, [P.accountsOffline, pairing?.profile]);

  useEffect(() => {
    const onNotify = (event: Event) => {
      const done = (event as CustomEvent<PhoneNotifyDetail>).detail?.done;
      const current = link.current;
      if (!current) {
        done?.(false);
        return;
      }
      register(current, vapid.current).then(
        (registered) => done?.(registered),
        () => done?.(false),
      );
    };
    window.addEventListener(PHONE_NOTIFY_EVENT, onNotify);
    return () => window.removeEventListener(PHONE_NOTIFY_EVENT, onNotify);
  }, []);

  useEffect(() => {
    const onSwitch = () => void showAccounts();
    window.addEventListener(PHONE_SWITCH_EVENT, onSwitch);
    return () => window.removeEventListener(PHONE_SWITCH_EVENT, onSwitch);
  }, [showAccounts]);

  const chooseAccount = async (account: Account) => {
    const saved = storedPairings().find((p) => p.profile === account.profile);
    if (saved && account.paired) {
      setPassword("");
      void open(saved);
      return;
    }
    setPassword("");
    setScreen({ kind: "join", account, error: null, busy: false });
  };

  const joinAccount = async (event: FormEvent) => {
    event.preventDefault();
    if (screen.kind !== "join" || !link.current || !password) return;
    setScreen({ ...screen, busy: true, error: null });
    try {
      const joined = await link.current.join(screen.account.profile, password);
      setPassword("");
      const next = pairingOf(joined);
      savePairing(next);
      setPairing(next);
      void open(next);
    } catch (err) {
      setScreen({ ...screen, busy: false, error: sendError(err, P.joinFailed) });
    }
  };

  const route = pairing ? { mode: pairing.mode, collective: pairing.collective ?? null, peer: pairing.peer } : pending ? { mode: pending.m, collective: pending.x ?? null, peer: pending.k } : null;
  const managed = route?.mode === "managed";
  const statusUrl = managed && route.collective ? `${route.collective}/v1/mobile/${encodeURIComponent(route.peer)}` : null;
  const [managedIssue, setManagedIssue] = useState<"balance" | "sync" | "rotated" | null>(null);
  const unreachable = screen.kind === "unreachable";
  useEffect(() => {
    if (!unreachable || !statusUrl) {
      setManagedIssue(null);
      return;
    }
    const stop = new AbortController();
    void fetch(statusUrl, { signal: stop.signal })
      .then((response) => (response.ok ? (response.json() as Promise<{ availability?: string }>) : null))
      .then((status) => setManagedIssue(status?.availability === "balance" ? "balance" : status?.availability === "sync" ? "sync" : status?.availability === "rotated" ? "rotated" : null))
      .catch(() => undefined);
    return () => stop.abort();
  }, [unreachable, statusUrl]);
  const unreachableBody = useMemo(
    () => (
      <>
        {managedIssue && <p className="mb-2 font-medium text-foreground">{managedIssue === "balance" ? P.managedBalance : managedIssue === "rotated" ? P.managedRotated : P.managedSync}</p>}
        <p>{managed ? P.unreachableManaged : P.unreachableLocal}</p>
        {pairing && !pairing.keychain && <p className="mt-2">{P.unlockOnDesktop}</p>}
        {screen.kind === "unreachable" && screen.tries > 1 && (
          <p key={screen.at} role="status" className="mt-4 inline-flex animate-[bs-rise_0.45s_cubic-bezier(0.2,0.8,0.2,1)_both] items-center gap-2 rounded-full bg-warning/10 px-3.5 py-1.5 text-[12.5px] font-medium text-warning ring-1 ring-inset ring-warning/30">
            <RefreshCw className="size-3.5" aria-hidden="true" />
            {P.stillUnreachable(formatTimeWithSeconds(screen.at), screen.tries)}
          </p>
        )}
      </>
    ),
    [P, managed, managedIssue, pairing, screen],
  );

  switch (screen.kind) {
    case "boot":
    case "connecting":
      return tries.current > 0 ? <Stage busy title={P.retrying} hint={P.retryingHint(tries.current + 1)} /> : <Stage busy title={P.connecting} hint={P.connectingHint} />;
    case "pairing":
      return <Stage busy title={P.pairing} hint={P.pairingHint} />;
    case "updating":
      return <Stage busy title={P.updating} hint={P.updatingHint} />;
    case "install":
      return (
        <Stage icon={<Share className="size-8 text-white drop-shadow-[0_0_10px_rgba(167,139,250,.8)]" aria-hidden="true" />} title={P.installTitle} body={<p>{P.installBody}</p>}>
          <ol className="space-y-3 rounded-2xl bg-card/70 p-5 text-left text-[14px] leading-6 text-foreground/90 ring-1 ring-inset ring-border/70 backdrop-blur-xl">
            {P.installSteps.map((step, index) => (
              <li key={step} className="flex gap-3.5">
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-brand-violet/20 text-[12px] font-semibold text-brand-lavender tabular-nums">{index + 1}</span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
        </Stage>
      );
    case "welcome":
      return (
        <Stage title={P.welcomeTitle} body={<p>{P.welcomeBody}</p>}>
          <Button size="lg" className="h-12 rounded-xl text-[15px]" onClick={() => setScreen({ kind: "scan", message: null })}>
            <ScanLine /> {P.scan}
          </Button>
        </Stage>
      );
    case "scan":
      return <Scanner message={screen.message} onCode={scanned} onCancel={() => setScreen(pairing ? { kind: "unreachable", tries: tries.current, at: Date.now() } : { kind: "welcome" })} />;
    case "unreachable":
      return (
        <Stage icon={<WifiOff className="size-8 text-white drop-shadow-[0_0_10px_rgba(167,139,250,.8)]" aria-hidden="true" />} title={P.unreachableTitle} body={unreachableBody}>
          <Button size="lg" className="h-12 rounded-xl text-[15px]" onClick={() => (pairing ? void open(pairing) : pending && void pair(pending))}>
            <RefreshCw /> {P.retry}
          </Button>
          <Button size="lg" variant="outline" className="h-12 rounded-xl text-[15px]" onClick={() => setScreen({ kind: "scan", message: P.rescanHint })}>
            <ScanLine /> {P.rescan}
          </Button>
        </Stage>
      );
    case "unpaired":
      return (
        <Stage icon={<SmartphoneNfc className="size-8 text-white drop-shadow-[0_0_10px_rgba(167,139,250,.8)]" aria-hidden="true" />} title={P.unpairedTitle} body={<p>{P.unpairedBody}</p>}>
          <Button size="lg" className="h-12 rounded-xl text-[15px]" onClick={() => setScreen({ kind: "scan", message: null })}>
            <ScanLine /> {P.rescan}
          </Button>
          {storedPairings().some((p) => p.profile !== pairing?.profile) && (
            <Button size="lg" variant="outline" className="h-12 rounded-xl text-[15px]" onClick={() => void showAccounts()}>
              <ArrowLeftRight /> {P.switchAccount}
            </Button>
          )}
        </Stage>
      );
    case "desktopOld":
      return (
        <Stage icon={<RefreshCw className="size-8 text-white drop-shadow-[0_0_10px_rgba(167,139,250,.8)]" aria-hidden="true" />} title={P.desktopOldTitle} body={<p>{P.desktopOldBody(__APP_VERSION__, screen.desktop)}</p>}>
          <Button size="lg" variant="outline" className="h-12 rounded-xl text-[15px]" onClick={() => pairing && void open(pairing)}>
            <RefreshCw /> {P.retry}
          </Button>
        </Stage>
      );
    case "locked":
      return (
        <Stage icon={<LockKeyhole className="size-8 text-white drop-shadow-[0_0_10px_rgba(167,139,250,.8)]" aria-hidden="true" />} title={P.lockedTitle(screen.name)} body={<p>{P.lockedBody}</p>}>
          <form onSubmit={(event) => void unlock(event)} className="flex flex-col gap-3">
            <PasswordInput autoFocus autoComplete="current-password" aria-label={P.password} aria-describedby="phone-password-note" placeholder={P.password} value={password} onChange={(event) => setPassword(event.target.value)} invalid={screen.error !== null} className="h-12 rounded-xl text-[15px]" />
            <PasswordNote id="phone-password-note" error={screen.error} help={P.passwordHelp(screen.name)} />
            <Button type="submit" size="lg" className="h-12 rounded-xl text-[15px]" disabled={screen.busy || password.length === 0}>
              {screen.busy ? <Loader2 className="animate-spin" /> : <LockKeyhole />} {P.unlock}
            </Button>
            <Button type="button" size="lg" variant="outline" className="h-12 rounded-xl text-[15px]" disabled={screen.busy} onClick={() => void showAccounts()}>
              <ArrowLeftRight /> {P.switchAccount}
            </Button>
          </form>
        </Stage>
      );
    case "notify":
      return (
        <Stage icon={<BellRing className="size-8 text-white drop-shadow-[0_0_10px_rgba(167,139,250,.8)]" aria-hidden="true" />} title={P.notifyTitle} body={<p>{P.notifyBody}</p>}>
          <Button
            size="lg"
            className="h-12 rounded-xl text-[15px]"
            onClick={() => {
              const current = link.current;
              const vapid = screen.vapid;
              setScreen({ kind: "ready" });
              if (current) void allow(current, vapid);
            }}
          >
            <BellRing /> {P.notifyAllow}
          </Button>
          <Button
            size="lg"
            variant="outline"
            className="h-12 rounded-xl text-[15px]"
            onClick={() => {
              markAsked();
              setScreen({ kind: "ready" });
            }}
          >
            {P.notifyLater}
          </Button>
        </Stage>
      );
    case "accounts":
      return (
        <Stage icon={<Users className="size-8 text-white drop-shadow-[0_0_10px_rgba(167,139,250,.8)]" aria-hidden="true" />} title={P.accountsTitle} body={<p>{P.accountsBody}</p>}>
          {screen.error && <p role="alert" className="rounded-xl bg-warning/10 px-4 py-3 text-left text-[13px] leading-5 text-warning ring-1 ring-inset ring-warning/30">{screen.error}</p>}
          {screen.list === null ? (
            <Delayed>
              <ListSkeleton rows={3} lines={2} lead className="text-left" />
            </Delayed>
          ) : (
            <ul className="max-h-[46vh] space-y-2 overflow-y-auto rounded-2xl bg-card/60 p-2 text-left ring-1 ring-inset ring-border/70 backdrop-blur-xl">
              {screen.list.map((account) => (
                <li key={account.profile}>
                  <button type="button" onClick={() => void chooseAccount(account)} className="flex w-full cursor-pointer items-center gap-3.5 rounded-xl px-3 py-3 text-left outline-none transition-colors active:bg-white/[0.06] focus-visible:ring-2 focus-visible:ring-ring">
                    <AccountAvatar account={account} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15.5px] font-medium text-foreground">{account.name}</span>
                      <span className={cn("block text-[12.5px]", !account.paired ? "text-brand-cyan" : account.locked ? "text-muted-foreground" : "text-success")}>
                        {account.current && !account.locked ? P.accountHere : !account.paired ? P.accountAdd : account.locked ? P.accountLocked : P.accountOpen}
                      </span>
                    </span>
                    {!account.paired ? <KeyRound className="size-4 shrink-0 text-brand-cyan" /> : <ChevronRight className="size-4 shrink-0 text-muted-foreground" />}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="text-[12.5px] leading-5 text-muted-foreground">{P.accountsDesktop}</p>
          {pairing && (
            <Button size="lg" variant="outline" className="h-12 rounded-xl text-[15px]" onClick={() => void open(pairing)}>
              <ArrowLeft /> {P.accountsBack}
            </Button>
          )}
        </Stage>
      );
    case "join":
      return (
        <Stage icon={<AccountAvatar account={screen.account} />} title={P.joinTitle(screen.account.name)} body={<p>{P.joinBody}</p>}>
          <form onSubmit={(event) => void joinAccount(event)} className="flex flex-col gap-3">
            <PasswordInput autoFocus autoComplete="current-password" aria-label={P.password} aria-describedby="phone-password-note" placeholder={P.password} value={password} onChange={(event) => setPassword(event.target.value)} invalid={screen.error !== null} className="h-12 rounded-xl text-[15px]" />
            <PasswordNote id="phone-password-note" error={screen.error} help={P.passwordHelp(screen.account.name)} />
            <Button type="submit" size="lg" className="h-12 rounded-xl text-[15px]" disabled={screen.busy || password.length === 0}>
              {screen.busy ? <Loader2 className="animate-spin" /> : <ArrowLeftRight />} {screen.busy ? P.joining : P.join}
            </Button>
            <Button type="button" size="lg" variant="outline" className="h-12 rounded-xl text-[15px]" disabled={screen.busy} onClick={() => void showAccounts()}>
              <ArrowLeft /> {P.accountsBack}
            </Button>
          </form>
        </Stage>
      );
    case "ready":
      return <App />;
  }
}
