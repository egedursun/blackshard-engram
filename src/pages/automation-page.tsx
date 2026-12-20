import { useMemo, useState } from "react";
import { AlarmClock, ListChecks, MessageCircleHeart } from "lucide-react";

import { t } from "@/i18n";
import { formatDateTime } from "@/lib/format";
import { TabTile, useTabKeys } from "@/components/ui/tab-tile";
import { Page } from "@/components/layout/page";
import { Segmented } from "@/components/ui/segmented";
import { useIsPhone } from "@/lib/use-phone";
import { ErrorNote } from "@/components/chat/shared";
import { ProactivePanel, useProactive } from "./automation/proactive-section";
import { TasksPanel } from "./automation/tasks-section";
import { TriggersPanel } from "./automation/triggers-section";
import { useAutomation } from "./automation/use-automation";

type Tab = "tasks" | "triggers" | "proactive";
const TABS: Tab[] = ["tasks", "triggers", "proactive"];
const STORE = "blackshard.automation.tab";

function initialTab(): Tab {
  try {
    const saved = window.localStorage.getItem(STORE);
    return TABS.includes(saved as Tab) ? (saved as Tab) : "tasks";
  } catch {
    return "tasks";
  }
}

const keepTogether = (text: string) => text.replace(/ /g, "\u00a0");

export function AutomationPage({ name, onOpenChat }: { name: string; onOpenChat: (sessionId: string) => void }) {
  const L = t.automation;
  const { tasks, triggers, failed, error, act, loadTasks, loadTriggers } = useAutomation();
  const proactive = useProactive();
  const [tab, setTab] = useState<Tab>(initialTab);
  const phone = useIsPhone();

  const select = (next: Tab) => {
    setTab(next);
    try {
      window.localStorage.setItem(STORE, next);
    } catch {
      return;
    }
  };

  const onKeyDown = useTabKeys(TABS, tab, "automation", select);

  const summary = useMemo(() => {
    const list = tasks ?? [];
    const open = list.filter((x) => x.status === "open" || x.status === "in_progress").length;
    const done = list.filter((x) => x.status === "done").length;
    const cancelled = list.filter((x) => x.status === "cancelled").length;
    const active = (triggers ?? []).filter((x) => x.enabled);
    const next = active
      .map((x) => x.nextRunAt)
      .filter((x): x is number => x !== null)
      .sort((a, b) => a - b)[0];
    return { open, done, cancelled, total: list.length, active: active.length, next: next ? keepTogether(formatDateTime(next)) : null };
  }, [tasks, triggers]);

  const pv = proactive.view;
  const tileState = (data: unknown, fail: string | null) => (data !== null ? "ready" : fail ? "error" : "loading") as "ready" | "error" | "loading";
  const reaching = pv?.settings.enabled ?? false;

  return (
    <Page title={L.title} description={L.description(name)}>
      {error && <ErrorNote>{error}</ErrorNote>}
      {phone ? (
        <Segmented<Tab>
          fill
          label={L.title}
          value={tab}
          onChange={select}
          options={[
            { value: "tasks", label: L.tiles.tasks.label, count: tasks ? summary.open : undefined },
            { value: "triggers", label: L.tiles.triggers.label, count: triggers ? summary.active : undefined },
            { value: "proactive", label: L.tiles.proactive.short },
          ]}
        />
      ) : (
      <div role="tablist" aria-label={L.title} className="grid gap-3 sm:grid-cols-3">
        <TabTile group="automation" id="tasks" active={tab === "tasks"} icon={ListChecks} label={L.tiles.tasks.label} value={L.tiles.tasks.value(summary.open)} sub={L.tiles.tasks.sub(summary.done, summary.cancelled, summary.total)} hint={L.tasks.hint} state={tileState(tasks, failed.tasks)} onSelect={() => select("tasks")} onKeyDown={onKeyDown} />
        <TabTile group="automation" id="triggers" active={tab === "triggers"} icon={AlarmClock} label={L.tiles.triggers.label} value={L.tiles.triggers.value(summary.active)} sub={L.tiles.triggers.sub(summary.next)} hint={L.triggers.hint} state={tileState(triggers, failed.triggers)} onSelect={() => select("triggers")} onKeyDown={onKeyDown} />
        <TabTile
          group="automation"
          id="proactive"
          active={tab === "proactive"}
          icon={MessageCircleHeart}
          label={L.tiles.proactive.label}
          value={reaching ? L.tiles.proactive.on : L.tiles.proactive.off}
          tone={reaching ? undefined : "muted"}
          state={tileState(pv, proactive.loadError)}
          sub={L.tiles.proactive.sub(reaching && pv ? L.proactive.everyText(pv.settings.every, pv.settings.unit) : null, reaching && pv?.nextAt ? keepTogether(formatDateTime(pv.nextAt)) : null)}
          onSelect={() => select("proactive")}
          onKeyDown={onKeyDown}
        />
      </div>
      )}
      <div role={phone ? undefined : "tabpanel"} id={`automation-panel-${tab}`} aria-labelledby={phone ? undefined : `automation-tab-${tab}`} className="mt-5 max-md:-mt-3">
        {tab === "proactive" && (
          <div className="mb-3">
            <p className="text-[13px] leading-5 text-muted-foreground">{L.proactive.panelHint}</p>
          </div>
        )}
        {tab === "tasks" && <TasksPanel tasks={tasks} failed={failed.tasks} onRetry={loadTasks} act={act} onOpenChat={onOpenChat} />}
        {tab === "triggers" && <TriggersPanel triggers={triggers} failed={failed.triggers} act={act} onOpenChat={onOpenChat} onChanged={loadTriggers} />}
        {tab === "proactive" && <ProactivePanel name={name} state={proactive} onOpenChat={onOpenChat} />}
      </div>
    </Page>
  );
}
