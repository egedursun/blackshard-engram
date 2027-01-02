import { useState } from "react";
import { CloudUpload, Coins, Ghost } from "lucide-react";

import { api } from "@/lib/api";
import { t } from "@/i18n";
import { formatCredits, formatDateTime } from "@/lib/format";
import { prefs } from "@/lib/utils";
import type { PageKey } from "@/shell/app-shell";
import { Page } from "@/components/layout/page";
import { TabTile, useTabKeys } from "@/components/ui/tab-tile";
import { Segmented } from "@/components/ui/segmented";
import { useIsPhone } from "@/lib/use-phone";
import { BuyCreditsDialog } from "./collective/buy-credits-dialog";
import { CollectiveStates } from "./collective/collective-states";
import { CreditsPanel } from "./collective/credits-panel";
import { SpectersPanel } from "./collective/specters-panel";
import { SyncPanel } from "./collective/sync-panel";
import { useSpecters, type SpectersState } from "./collective/use-specters";
import { daysLeft, useCollective, type CollectiveState } from "./collective/use-collective";
import { ServerNotices, SupportLine, useServerNotices } from "./collective/server-notices";

type ServerNoticesState = ReturnType<typeof useServerNotices>;

export type Tab = "sync" | "credits" | "specters";
const TABS: Tab[] = ["sync", "credits", "specters"];
const STORE = "blackshard.collective.tab";

const BUY_TARGET = { start: api.collectivePurchase, custom: api.collectiveTopUp, redeem: api.collectiveGiftRedeem };

const keepTogether = (text: string) => text.replace(/ /g, " ");

export function CollectivePage({ profileId, onNavigate }: { profileId: string; onNavigate: (page: PageKey) => void }) {
  return <CollectiveView profileId={profileId} onNavigate={onNavigate} state={useCollective()} specters={useSpecters()} notices={useServerNotices()} />;
}

export function CollectiveView({ profileId, onNavigate, state, specters, notices, initialTab }: { profileId: string; onNavigate: (page: PageKey) => void; state: CollectiveState; specters: SpectersState; notices: ServerNoticesState; initialTab?: Tab }) {
  const L = t.collective;
  const { status, credits, prices, refresh } = state;
  const [tab, setTab] = useState<Tab>(() => {
    const saved = initialTab ?? prefs.get(STORE);
    return TABS.includes(saved as Tab) ? (saved as Tab) : "sync";
  });
  const [buying, setBuying] = useState(false);
  const phone = useIsPhone();
  const buy = state.internal ? undefined : () => setBuying(true);

  const select = (next: Tab) => {
    setTab(next);
    prefs.set(STORE, next);
  };
  const onKeyDown = useTabKeys(TABS, tab, "collective", select);

  const started = status?.started ?? false;
  const syncSub = started ? (status?.lastSyncAt ? L.tiles.sync.last(keepTogether(formatDateTime(status.lastSyncAt))) : L.tiles.sync.never) : L.tiles.sync.offSub;
  const balance = credits?.balance;
  const renewed = status?.note === "keyRotated";
  const creditValue = renewed ? L.tiles.credits.renewed : !status?.creditKey ? L.tiles.credits.noKey : balance ? L.credits(formatCredits(balance.availableMicro)) : "—";
  const creditSub = renewed ? L.tiles.credits.renewedSub : !status?.creditKey ? L.tiles.credits.noKeySub : balance && prices && daysLeft(prices, balance) !== null ? L.tiles.credits.days(daysLeft(prices, balance) ?? 0) : balance ? L.tiles.credits.reserved(formatCredits(balance.reservedMicro)) : "";

  const book = specters.book;
  const onCount = book?.specters.filter((x) => x.on).length ?? 0;
  const specterValue = !book ? "—" : book.paused ? L.tiles.specters.paused : onCount > 0 ? L.tiles.specters.on(onCount) : L.tiles.specters.off;
  const specterSub = book?.paused ? L.tiles.specters.pausedSub : L.tiles.specters.sub;

  const statusState = status ? "ready" : state.error ? "error" : "loading";
  const specterState = book ? "ready" : specters.error || state.error ? "error" : "loading";

  const goPause = () => {
    select("specters");
    window.setTimeout(() => {
      const target = document.getElementById("specters-pause");
      target?.scrollIntoView({ behavior: "smooth", block: "center" });
      target?.querySelector<HTMLElement>("[role=switch]")?.focus();
    }, 60);
  };

  return (
    <Page title={L.title} description={L.description}>
      <div className="mb-5 space-y-3 empty:hidden">
        <ServerNotices notices={notices} />
      </div>
      {phone ? (
        <Segmented<Tab> fill label={L.title} value={tab} onChange={select} options={TABS.map((value) => ({ value, label: L.tiles[value].label }))} />
      ) : (
      <div role="tablist" aria-label={L.title} className="grid gap-3 sm:grid-cols-3">
        <TabTile group="collective" id="sync" active={tab === "sync"} icon={CloudUpload} label={L.tiles.sync.label} value={started ? L.tiles.sync.on : L.tiles.sync.off} tone={started ? undefined : "muted"} sub={syncSub} state={statusState} onSelect={() => select("sync")} onKeyDown={onKeyDown} />
        <TabTile group="collective" id="credits" active={tab === "credits"} icon={Coins} label={L.tiles.credits.label} value={creditValue} tone={status?.creditKey ? undefined : "muted"} sub={creditSub} state={statusState} onSelect={() => select("credits")} onKeyDown={onKeyDown} />
        <TabTile group="collective" id="specters" active={tab === "specters"} icon={Ghost} label={L.tiles.specters.label} value={specterValue} tone={onCount > 0 && !book?.paused ? undefined : "muted"} sub={specterSub} state={specterState} onSelect={() => select("specters")} onKeyDown={onKeyDown} />
      </div>
      )}
      <div className="mt-5 space-y-3 empty:hidden">
        <CollectiveStates state={state} onBuy={buy} />
      </div>
      <div role={phone ? undefined : "tabpanel"} id={`collective-panel-${tab}`} aria-labelledby={phone ? undefined : `collective-tab-${tab}`} className="mt-5 max-md:-mt-3">
        {tab !== "specters" && <p className="mb-3 text-[13px] leading-5 text-muted-foreground">{L.hints[tab]}</p>}
        {tab === "sync" && <SyncPanel profileId={profileId} state={state} onBuy={buy} onPause={goPause} />}
        {tab === "credits" && <CreditsPanel profileId={profileId} state={state} onBuy={buy} />}
        {tab === "specters" && <SpectersPanel state={state} specters={specters} onBuy={buy} onNavigate={onNavigate} />}
      </div>
      {!state.internal && <BuyCreditsDialog open={buying} target={BUY_TARGET} balance={balance ?? null} joining={!started} onClose={() => setBuying(false)} onPaid={() => void refresh()} />}
      <SupportLine notices={notices} />
    </Page>
  );
}
