import { useCallback, useEffect, useRef, useState } from "react";
import { AlarmClock, BellRing, Hand, Loader2, MessageCircleHeart, Users, type LucideIcon } from "lucide-react";

import { t } from "@/i18n";
import { api, toBackendError, type NotificationSettings } from "@/lib/api";
import { ErrorNote } from "@/components/chat/shared";
import { Toggle } from "@/components/chat/toggle";
import { SectionLoadError } from "@/components/ui/load-error";
import { Section } from "@/components/ui/section";
import { Text } from "@/components/ui/typography";
import { Button } from "@/components/ui/button";
import { isRemote } from "@/lib/preview-flag";
import { deviceKind } from "@/lib/platform";
import { PHONE_NOTIFY_EVENT, type PhoneNotifyDetail } from "@/lib/open-page";
import { markAsked, pushSupported } from "@/mobile/push";

const KINDS: { key: keyof NotificationSettings; icon: LucideIcon }[] = [
  { key: "waiting", icon: Hand },
  { key: "proactive", icon: MessageCircleHeart },
  { key: "triggers", icon: AlarmClock },
  { key: "helpers", icon: Users },
];

type Permission = NotificationPermission | "unsupported";

const REGISTER_WAIT_MS = 20_000;

function permission(): Permission {
  return pushSupported() ? Notification.permission : "unsupported";
}

function installed(): boolean {
  return window.matchMedia?.("(display-mode: standalone)").matches === true || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function systemPath(): string {
  const P = t.account.notifications.phone.paths;
  const kind = deviceKind();
  if (kind === "iPhone" || kind === "iPad") return P.ios;
  if (kind === "Android") return installed() ? P.androidApp : P.android(window.location.host);
  return P.other(window.location.host);
}

function registerWithComputer(): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => resolve(false), REGISTER_WAIT_MS);
    const detail: PhoneNotifyDetail = {
      done: (registered) => {
        window.clearTimeout(timer);
        resolve(registered);
      },
    };
    window.dispatchEvent(new CustomEvent(PHONE_NOTIFY_EVENT, { detail }));
  });
}

export function PhoneNotifications() {
  const P = t.account.notifications.phone;
  const [state, setState] = useState<Permission>(permission);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const seen = useRef(state);

  const register = async () => {
    setBusy(true);
    const registered = await registerWithComputer();
    setFailed(!registered);
    setBusy(false);
  };

  useEffect(() => {
    const look = () => {
      const next = permission();
      const before = seen.current;
      seen.current = next;
      setState(next);
      if (next === "granted" && before !== "granted") void register();
    };
    window.addEventListener("focus", look);
    document.addEventListener("visibilitychange", look);
    return () => {
      window.removeEventListener("focus", look);
      document.removeEventListener("visibilitychange", look);
    };
  }, []);

  const allow = async () => {
    markAsked();
    setBusy(true);
    const answer = await Notification.requestPermission().catch(() => Notification.permission);
    seen.current = answer;
    setState(answer);
    if (answer === "granted") await register();
    else setBusy(false);
  };

  const note = state === "unsupported" ? P.unsupported : state === "denied" ? P.denied(systemPath()) : state === "granted" ? (failed ? P.failed : P.on) : P.off;
  const action = state === "default" ? P.allow : state === "granted" && failed ? P.retry : null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-border/50 pb-4" data-testid="phone-notifications">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-brand-cyan/10 text-brand-cyan ring-1 ring-inset ring-brand-cyan/25">
          <BellRing className="size-4" />
        </span>
        <div className="min-w-0 space-y-1">
          <Text variant="label">{P.title}</Text>
          <Text variant="caption" role="status">{note}</Text>
        </div>
      </div>
      {action && (
        <Button variant="outline" size="sm" className="shrink-0" disabled={busy} onClick={() => void (state === "default" ? allow() : register())}>
          {busy ? <Loader2 className="animate-spin" /> : <BellRing />} {busy ? P.asking : action}
        </Button>
      )}
    </div>
  );
}

export function NotificationsSection() {
  const L = t.account.notifications;
  const [settings, setSettings] = useState<NotificationSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const saves = useRef(0);

  const load = useCallback(() => {
    setLoadError(null);
    api
      .notifications()
      .then(setSettings)
      .catch((err) => setLoadError(toBackendError(err).message));
  }, []);

  useEffect(load, [load]);

  const set = (key: keyof NotificationSettings, on: boolean) => {
    if (!settings) return;
    const before = settings[key];
    const next = { ...settings, [key]: on };
    const id = ++saves.current;
    setSettings(next);
    api
      .notificationsSave(next)
      .then((saved) => {
        if (id === saves.current) setSettings(saved);
        setError(null);
      })
      .catch((err) => {
        setError(toBackendError(err).message);
        setSettings((current) => (current && current[key] === on ? { ...current, [key]: before } : current));
      });
  };

  return (
    <Section title={L.title} description={isRemote ? L.descriptionPhone : L.description}>
      <SectionLoadError error={loadError} stale={false} onRetry={load} />
      {error && <ErrorNote>{error}</ErrorNote>}
      {isRemote && <PhoneNotifications />}
      {!loadError && KINDS.map(({ key, icon: Icon }) => (
        <div key={key} className="flex items-center justify-between gap-6 border-b border-border/50 py-4 first:pt-0 last:border-0 last:pb-0">
          <div className="flex min-w-0 items-start gap-3">
            <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-brand-violet/10 text-brand-lavender ring-1 ring-inset ring-brand-violet/25">
              <Icon className="size-4" />
            </span>
            <div className="min-w-0 space-y-1">
              <Text variant="label">{L.kinds[key].title}</Text>
              <Text variant="caption">{L.kinds[key].note}</Text>
            </div>
          </div>
          <Toggle checked={settings?.[key] ?? false} disabled={!settings} onChange={(on) => set(key, on)} label={L.kinds[key].title} hideLabel />
        </div>
      ))}
    </Section>
  );
}
