import { useMemo, useState, type KeyboardEvent } from "react";
import { AlarmClock, ListChecks, MessageCircleHeart, type LucideIcon } from "lucide-react";

import { t } from "@/i18n";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Page } from "@/components/layout/page";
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

function Tile({ id, active, icon: Icon, label, value, sub, tone, onSelect, onKeyDown }: { id: Tab; active: boolean; icon: LucideIcon; label: string; value: string; sub: string; tone?: "muted"; onSelect: () => void; onKeyDown: (e: KeyboardEvent) => void }) {
  return (
    <button
      type="button"
      role="tab"
      id={`automation-tab-${id}`}
      aria-selected={active}
      aria-controls={`automation-panel-${id}`}
      tabIndex={active ? 0 : -1}
      onClick={onSelect}
      onKeyDown={onKeyDown}
      className={cn(
        "flex min-w-0 cursor-pointer items-start gap-3.5 rounded-2xl px-4 py-3.5 text-left ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
        active ? "bg-brand-violet/[0.09] ring-brand-violet/40" : "bg-card/30 ring-border/70 hover:bg-accent/40",
      )}
    >
      <span className={cn("grid size-10 shrink-0 place-items-center rounded-xl ring-1 ring-inset", active ? "bg-brand-violet/15 text-brand-lavender ring-brand-violet/30" : "bg-accent/60 text-muted-foreground ring-border/60")}>
        <Icon className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[12.5px] text-muted-foreground">{label}</span>
        <span className={cn("block text-[19px] leading-7 font-semibold tabular-nums", tone === "muted" ? "text-muted-foreground" : "text-foreground")}>{value}</span>
        <span className="line-clamp-2 block text-[11.5px] leading-4 text-muted-foreground tabular-nums">{sub}</span>
      </span>
    </button>
  );
}

export function AutomationPage({ name, onOpenChat }: { name: string; onOpenChat: (sessionId: string) => void }) {
  const L = t.automation;
  const { tasks, triggers, error, act, loadTriggers } = useAutomation();
  const proactive = useProactive();
  const [tab, setTab] = useState<Tab>(initialTab);

  const select = (next: Tab) => {
    setTab(next);
    try {
      window.localStorage.setItem(STORE, next);
    } catch {
      return;
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = TABS[(TABS.indexOf(tab) + step + TABS.length) % TABS.length];
    select(next);
    document.getElementById(`automation-tab-${next}`)?.focus();
  };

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
  const reaching = pv?.settings.enabled ?? false;

  return (
    <Page title={L.title} description={L.description(name)}>
      {error && <ErrorNote>{error}</ErrorNote>}
      <div role="tablist" aria-label={L.title} className="grid gap-3 sm:grid-cols-3">
        <Tile id="tasks" active={tab === "tasks"} icon={ListChecks} label={L.tiles.tasks.label} value={L.tiles.tasks.value(summary.open)} sub={L.tiles.tasks.sub(summary.done, summary.cancelled, summary.total)} onSelect={() => select("tasks")} onKeyDown={onKeyDown} />
        <Tile id="triggers" active={tab === "triggers"} icon={AlarmClock} label={L.tiles.triggers.label} value={L.tiles.triggers.value(summary.active)} sub={L.tiles.triggers.sub(summary.next)} onSelect={() => select("triggers")} onKeyDown={onKeyDown} />
        <Tile
          id="proactive"
          active={tab === "proactive"}
          icon={MessageCircleHeart}
          label={L.tiles.proactive.label}
          value={reaching ? L.tiles.proactive.on : L.tiles.proactive.off}
          tone={reaching ? undefined : "muted"}
          sub={L.tiles.proactive.sub(reaching && pv ? L.proactive.everyText(pv.settings.every, pv.settings.unit) : null, reaching && pv?.nextAt ? keepTogether(formatDateTime(pv.nextAt)) : null)}
          onSelect={() => select("proactive")}
          onKeyDown={onKeyDown}
        />
      </div>
      <div role="tabpanel" id={`automation-panel-${tab}`} aria-labelledby={`automation-tab-${tab}`} className="mt-5">
        <div className="mb-3">
          <p className="text-[13px] leading-5 text-muted-foreground">{tab === "tasks" ? L.tasks.hint : tab === "triggers" ? L.triggers.hint : L.proactive.panelHint}</p>
        </div>
        {tab === "tasks" && <TasksPanel tasks={tasks} act={act} onOpenChat={onOpenChat} />}
        {tab === "triggers" && <TriggersPanel triggers={triggers} act={act} onOpenChat={onOpenChat} onChanged={loadTriggers} />}
        {tab === "proactive" && <ProactivePanel name={name} state={proactive} onOpenChat={onOpenChat} />}
      </div>
    </Page>
  );
}
