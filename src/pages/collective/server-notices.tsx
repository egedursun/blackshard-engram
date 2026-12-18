import { useEffect, useState } from "react";
import { LifeBuoy, Megaphone, Wrench, X } from "lucide-react";

import { api, type CollectiveLocalized, type CollectiveNotices } from "@/lib/api";
import { t } from "@/i18n";
import { language } from "@/i18n/runtime";
import { formatDateTime } from "@/lib/format";
import { prefs } from "@/lib/utils";
import { StateCard } from "./state-card";

const DISMISSED = "blackshard.collective.announcements.dismissed";

function pick(text: CollectiveLocalized): string {
  const tr = language() === "tr";
  return ((tr ? text.tr : text.en) || text.en || text.tr).trim();
}

function dismissed(): number[] {
  try {
    const raw = JSON.parse(prefs.get(DISMISSED) ?? "[]");
    return Array.isArray(raw) ? raw.filter((n): n is number => typeof n === "number") : [];
  } catch {
    return [];
  }
}

export function useServerNotices() {
  const [notices, setNotices] = useState<CollectiveNotices | null>(null);
  useEffect(() => {
    let live = true;
    const load = () => api.collectiveNotices().then((n) => live && setNotices(n), () => live && setNotices(null));
    load();
    const timer = window.setInterval(load, 5 * 60_000);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, []);
  return notices;
}

export function ServerNotices({ notices }: { notices: CollectiveNotices | null }) {
  const N = t.collective.notices;
  const [hidden, setHidden] = useState<number[]>(dismissed);
  if (!notices) return null;
  const hide = (id: number) => {
    const next = [...hidden, id];
    setHidden(next);
    prefs.set(DISMISSED, JSON.stringify(next.slice(-50)));
  };
  const shown = notices.announcements.filter((a) => !hidden.includes(a.id));
  return (
    <>
      {notices.maintenance && (
        <StateCard tone="warning" icon={Wrench} title={N.maintenanceTitle} body={pick(notices.maintenance.message) || N.maintenanceBody}>
          {notices.maintenance.until ? <p className="text-[12.5px] text-muted-foreground">{N.until(formatDateTime(notices.maintenance.until))}</p> : null}
        </StateCard>
      )}
      {shown.map((a) => (
        <StateCard
          key={a.id}
          tone="info"
          icon={Megaphone}
          title={pick(a.title)}
          body={pick(a.body)}
          actions={
            <button type="button" onClick={() => hide(a.id)} className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] text-muted-foreground outline-none hover:bg-white/[0.05] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
              <X className="size-3.5" aria-hidden="true" />
              {N.dismiss}
            </button>
          }
        />
      ))}
    </>
  );
}

export function SupportLine({ notices }: { notices: CollectiveNotices | null }) {
  const address = notices?.supportAddress;
  if (!address) return null;
  return (
    <p className="mt-8 flex items-center gap-2 text-[12.5px] text-muted-foreground">
      <LifeBuoy className="size-3.5 shrink-0" aria-hidden="true" />
      <span>
        {t.collective.notices.support}{" "}
        <a href={`mailto:${address}`} className="text-brand-cyan underline-offset-2 hover:underline">
          {address}
        </a>
      </span>
    </p>
  );
}
