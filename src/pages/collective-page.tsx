import { useState } from "react";
import { CloudUpload, Coins } from "lucide-react";

import { api } from "@/lib/api";
import { t } from "@/i18n";
import { formatCredits, formatDateTime } from "@/lib/format";
import { prefs } from "@/lib/utils";
import { Page } from "@/components/layout/page";
import { TabTile, useTabKeys } from "@/components/ui/tab-tile";
import { BuyCreditsDialog } from "./collective/buy-credits-dialog";
import { CollectiveStates } from "./collective/collective-states";
import { CreditsPanel } from "./collective/credits-panel";
import { SyncPanel } from "./collective/sync-panel";
import { daysLeft, useCollective } from "./collective/use-collective";

type Tab = "sync" | "credits";
const TABS: Tab[] = ["sync", "credits"];
const STORE = "blackshard.collective.tab";

const BUY_TARGET = { start: api.collectivePurchase, custom: api.collectiveTopUp };

const keepTogether = (text: string) => text.replace(/ /g, " ");

export function CollectivePage({ profileId }: { profileId: string }) {
  const L = t.collective;
  const state = useCollective();
  const { status, credits, prices, refresh } = state;
  const [tab, setTab] = useState<Tab>(() => {
    const saved = prefs.get(STORE);
    return TABS.includes(saved as Tab) ? (saved as Tab) : "sync";
  });
  const [buying, setBuying] = useState(false);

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

  return (
    <Page title={L.title} description={L.description}>
      <div role="tablist" aria-label={L.title} className="grid gap-3 sm:grid-cols-2">
        <TabTile group="collective" id="sync" active={tab === "sync"} icon={CloudUpload} label={L.tiles.sync.label} value={started ? L.tiles.sync.on : L.tiles.sync.off} tone={started ? undefined : "muted"} sub={syncSub} onSelect={() => select("sync")} onKeyDown={onKeyDown} />
        <TabTile group="collective" id="credits" active={tab === "credits"} icon={Coins} label={L.tiles.credits.label} value={creditValue} tone={status?.creditKey ? undefined : "muted"} sub={creditSub} onSelect={() => select("credits")} onKeyDown={onKeyDown} />
      </div>
      <div className="mt-5 space-y-3 empty:hidden">
        <CollectiveStates state={state} onBuy={() => setBuying(true)} />
      </div>
      <div role="tabpanel" id={`collective-panel-${tab}`} aria-labelledby={`collective-tab-${tab}`} className="mt-5">
        <p className="mb-3 text-[13px] leading-5 text-muted-foreground">{tab === "sync" ? L.hints.sync : L.hints.credits}</p>
        {tab === "sync" ? <SyncPanel profileId={profileId} state={state} onBuy={() => setBuying(true)} /> : <CreditsPanel profileId={profileId} state={state} onBuy={() => setBuying(true)} />}
      </div>
      <BuyCreditsDialog open={buying} target={BUY_TARGET} balance={balance ?? null} joining={!started} onClose={() => setBuying(false)} onPaid={() => void refresh()} />
    </Page>
  );
}
