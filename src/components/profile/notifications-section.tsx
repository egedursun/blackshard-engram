import { useCallback, useEffect, useRef, useState } from "react";
import { AlarmClock, Hand, MessageCircleHeart, Users, type LucideIcon } from "lucide-react";

import { t } from "@/i18n";
import { api, toBackendError, type NotificationSettings } from "@/lib/api";
import { ErrorNote } from "@/components/chat/shared";
import { Toggle } from "@/components/chat/toggle";
import { SectionLoadError } from "@/components/ui/load-error";
import { Section } from "@/components/ui/section";
import { Text } from "@/components/ui/typography";

const KINDS: { key: keyof NotificationSettings; icon: LucideIcon }[] = [
  { key: "waiting", icon: Hand },
  { key: "proactive", icon: MessageCircleHeart },
  { key: "triggers", icon: AlarmClock },
  { key: "helpers", icon: Users },
];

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
    <Section title={L.title} description={L.description}>
      <SectionLoadError error={loadError} stale={false} onRetry={load} />
      {error && <ErrorNote>{error}</ErrorNote>}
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
