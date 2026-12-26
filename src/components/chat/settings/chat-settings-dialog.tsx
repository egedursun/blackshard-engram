import { Fragment, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Blocks, Brain, Check, Clapperboard, Ghost, Link2, Loader2, Network, RotateCcw, Search, Sparkles } from "lucide-react";

import { locale, t } from "@/i18n";
import { api, toBackendError, type ChatSettings, type CodexModel, type GrokModel, type GrokUsage } from "@/lib/api";
import type { ChatConnections } from "@/lib/use-connections";
import type { ServeState } from "@/lib/use-serve";
import type { ChatSpecters } from "@/lib/use-chat-specters";
import type { ToolsState } from "@/lib/use-tools";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ApiConnectionsSection, SubscriptionCard } from "@/components/chat/connections/connections-panel";
import { ErrorNote } from "@/components/chat/shared";
import { Toggle } from "@/components/chat/toggle";
import { ToolsPanel } from "@/components/chat/tools/tools-panel";
import { Field, Stepper } from "./fields";
import { GenerationTab } from "./generation-tab";
import { MediaTab } from "./media-tab";
import { CLAUDE_MODELS, ModelTab } from "./model-tab";
import { ServerTab } from "./server-tab";
import { SpecterTab } from "./specter-tab";

const CONTEXT_MIN = 200_000;
const CONTEXT_MAX = 1_000_000;
const DEFAULT_SETTINGS: ChatSettings = { provider: "claude", model: "haiku", codexModel: "", grokModel: "", apiModel: "", effort: "medium", contextTokens: 250000, maxTurns: 24, queryCount: 5, retrievalSize: 10, association: true, associationSize: 5, autoSpeak: false, talkingFace: null, summaryEvery: 5, specter: "" };

export type SettingsTab = "connection" | "model" | "specter" | "tools" | "generation" | "research" | "media" | "server";

type TabGroup = "mind" | "abilities" | "sharing";

const TABS: { key: SettingsTab; icon: typeof Link2; group: TabGroup }[] = [
  { key: "connection", icon: Link2, group: "mind" },
  { key: "model", icon: Brain, group: "mind" },
  { key: "specter", icon: Ghost, group: "mind" },
  { key: "research", icon: Search, group: "mind" },
  { key: "tools", icon: Blocks, group: "abilities" },
  { key: "media", icon: Clapperboard, group: "abilities" },
  { key: "generation", icon: Sparkles, group: "abilities" },
  { key: "server", icon: Network, group: "sharing" },
];

const TAB_STEP: Record<string, number | "first" | "last"> = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1, Home: "first", End: "last" };

function grokPlan(usage: GrokUsage | null): string {
  const L = t.chat.settings.grokCard;
  if (!usage) return L.plan;
  const parts = [L.planName(usage.plan)];
  if (usage.usedPercent !== null) parts.push(L.used(Math.round(usage.usedPercent), usage.period));
  const money = (cents: number) => new Intl.NumberFormat(locale(), { style: "currency", currency: "USD" }).format(cents / 100);
  if (usage.extra === "limited" && usage.extraLimitCents !== null) parts.push(L.extraLimited(money(usage.extraUsedCents ?? 0), money(usage.extraLimitCents)));
  else if (usage.extra === "unlimited") parts.push(L.extraUnlimited(money(usage.extraUsedCents ?? 0)));
  return parts.join(" · ");
}

function same(a: ChatSettings, b: ChatSettings): boolean {
  return (Object.keys(DEFAULT_SETTINGS) as (keyof ChatSettings)[]).every((k) => a[k] === b[k]);
}

export function ChatSettingsDialog({
  open,
  onOpenChange,
  settings,
  onSaved,
  connections,
  tools,
  serve,
  specters,
  initialTab,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  settings: ChatSettings | null;
  onSaved: (s: ChatSettings) => void;
  connections: ChatConnections;
  tools: ToolsState;
  serve: ServeState;
  specters: ChatSpecters;
  initialTab?: SettingsTab;
}) {
  const [tab, setTab] = useState<SettingsTab>("connection");
  const [draft, setDraft] = useState<ChatSettings>(settings ?? DEFAULT_SETTINGS);
  const [custom, setCustom] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [codexModels, setCodexModels] = useState<CodexModel[] | null>(null);
  const [codexError, setCodexError] = useState<string | null>(null);
  const codexLoading = useRef(false);
  const [grokModels, setGrokModels] = useState<GrokModel[] | null>(null);
  const [grokError, setGrokError] = useState<string | null>(null);
  const grokLoading = useRef(false);
  const wasOpen = useRef(false);
  const [justSaved, setJustSaved] = useState(false);
  useEffect(() => {
    if (!justSaved) return;
    const timer = window.setTimeout(() => setJustSaved(false), 1800);
    return () => window.clearTimeout(timer);
  }, [justSaved]);
  const navRef = useRef<HTMLElement>(null);
  const { claude, codex, grok, apis } = connections;
  const L = t.chat.settings;

  useEffect(() => {
    if (open && !wasOpen.current) {
      const current = settings ?? DEFAULT_SETTINGS;
      setDraft(current);
      setCustom(!CLAUDE_MODELS.some((m) => m.id === current.model));
      setError(null);
      setCodexError(null);
      setGrokError(null);
      setJustSaved(false);
      setTab(initialTab ?? (connections.isConnected(current.provider) ? "model" : "connection"));
      void specters.refresh();
    }
    wasOpen.current = open;
  }, [open, settings, initialTab, connections, specters]);

  useEffect(() => {
    if (!open || !codex.connected || codexModels || codexError || codexLoading.current) return;
    codexLoading.current = true;
    api
      .codexModels()
      .then(setCodexModels)
      .catch((err) => setCodexError(toBackendError(err).message))
      .finally(() => {
        codexLoading.current = false;
      });
  }, [open, codex.connected, codexModels, codexError]);

  const grokAccount = grok.status?.account ?? null;
  useEffect(() => {
    setGrokModels(null);
    setGrokError(null);
  }, [grok.connected, grokAccount]);

  useEffect(() => {
    if (!open || !grok.connected || grokModels || grokError || grokLoading.current) return;
    grokLoading.current = true;
    api
      .grokModels()
      .then(setGrokModels)
      .catch((err) => setGrokError(toBackendError(err).message))
      .finally(() => {
        grokLoading.current = false;
      });
  }, [open, grok.connected, grokModels, grokError]);

  const { loadModels, models: apiModels, modelsLoading, modelsError, connected: apiConnected } = apis;
  useEffect(() => {
    if (open && tab === "model" && draft.provider === "api" && apiConnected && !apiModels && !modelsLoading && !modelsError) {
      void loadModels(false);
    }
  }, [open, tab, draft.provider, apiConnected, apiModels, modelsLoading, modelsError, loadModels]);

  const patch = (p: Partial<ChatSettings>) => {
    setJustSaved(false);
    setDraft((d) => ({ ...d, ...p }));
  };
  const dirty = !same(draft, settings ?? DEFAULT_SETTINGS);
  const providerReady = connections.isConnected(draft.provider);
  const invalid = draft.provider === "claude" && custom && !draft.model.trim();
  const appliesLive = tab === "tools" || tab === "connection" || tab === "server" || tab === "generation";
  const serveStatus = serve.status;

  function onTabKey(e: KeyboardEvent<HTMLDivElement>) {
    const at = TABS.findIndex((item) => item.key === tab);
    const step = TAB_STEP[e.key];
    const next = step === undefined ? null : step === "first" ? 0 : step === "last" ? TABS.length - 1 : (at + step + TABS.length) % TABS.length;
    if (next === null) return;
    e.preventDefault();
    setTab(TABS[next].key);
    navRef.current?.querySelector<HTMLElement>(`#chat-settings-tab-${TABS[next].key}`)?.focus();
  }

  async function save() {
    if (invalid) return;
    setSaving(true);
    setError(null);
    try {
      const saved = await api.saveChatSettings({ ...draft, model: draft.model.trim(), codexModel: draft.codexModel.trim(), grokModel: draft.grokModel.trim(), apiModel: draft.apiModel.trim() });
      onSaved(saved);
      setDraft(saved);
      setJustSaved(true);
    } catch (err) {
      setError(toBackendError(err).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent
        className="max-w-[900px]"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          requestAnimationFrame(() => navRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus({ preventScroll: true }));
        }}
      >
        <div className="grid h-[min(660px,calc(100vh-6rem))] grid-cols-[208px_minmax(0,1fr)] max-md:h-[calc(88dvh-3rem)] max-md:grid-cols-1 max-md:grid-rows-[auto_minmax(0,1fr)]">
          <nav ref={navRef} className="flex min-h-0 flex-col gap-1 border-r border-border/70 bg-background/30 p-3 max-md:flex-row max-md:gap-1.5 max-md:overflow-x-auto max-md:border-r-0 max-md:border-b max-md:px-4 max-md:pt-3.5 max-md:pr-4 max-md:pb-3 max-md:scrollbar-none max-md:[mask-image:linear-gradient(to_left,transparent_0,black_28px)]" aria-label={L.sections}>
            <div className="px-2.5 pt-2 pb-4 max-md:sr-only">
              <DialogTitle>{L.title}</DialogTitle>
              <DialogDescription className="mt-1 text-[12px]">{L.description}</DialogDescription>
            </div>
            <div role="tablist" aria-label={L.title} aria-orientation="vertical" className="contents" onKeyDown={onTabKey}>
            {TABS.map((item, index) => {
              const Icon = item.icon;
              const active = tab === item.key;
              const opens = index === 0 || TABS[index - 1].group !== item.group;
              return (
                <Fragment key={item.key}>
                  {opens && (
                    <div role="presentation" aria-hidden="true" className={cn("px-2.5 pb-1 text-[10.5px] font-medium tracking-[0.08em] text-muted-foreground/60 uppercase max-md:hidden", index === 0 ? "pt-0" : "pt-4")}>
                      {L.tabGroups[item.group]}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => setTab(item.key)}
                    role="tab"
                    id={`chat-settings-tab-${item.key}`}
                    aria-controls="chat-settings-panel"
                    aria-selected={active}
                    tabIndex={active ? 0 : -1}
                    className={cn(
                      "flex h-9 shrink-0 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-[13px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring max-md:h-11 max-md:gap-2 max-md:rounded-full max-md:px-3.5 max-md:text-[14px] max-md:ring-1 max-md:ring-inset",
                      active ? "bg-accent font-medium text-foreground max-md:bg-brand-violet/15 max-md:ring-brand-violet/40" : "text-muted-foreground hover:bg-accent/50 hover:text-foreground max-md:ring-border/70",
                    )}
                  >
                    <Icon className="size-4 shrink-0" />
                    <span className="min-w-0 flex-1 truncate text-left max-md:flex-none max-md:overflow-visible">{L.tabs[item.key]}</span>
                    {item.key === "connection" && connections.ready && <span className={cn("size-1.5 shrink-0 rounded-full", connections.anyConnected ? "bg-success" : "bg-warning")} aria-hidden="true" />}
                    {item.key === "model" && connections.ready && !providerReady && <span className="size-1.5 shrink-0 rounded-full bg-warning" aria-hidden="true" />}
                    {item.key === "tools" && tools.servers && <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">{tools.activeCount}</span>}
                    {item.key === "server" && serveStatus?.config.enabled && <span className={cn("size-1.5 shrink-0 rounded-full", serveStatus.error ? "bg-destructive" : serveStatus.blocker ? "bg-warning" : serveStatus.running ? "bg-success" : "bg-muted-foreground/60")} aria-hidden="true" />}
                  </button>
                </Fragment>
              );
            })}
            </div>
          </nav>

          <div className="flex min-h-0 flex-col">
            <div className="flex h-[60px] shrink-0 items-center border-b border-border/70 pr-16 pl-7 max-md:hidden">
              <h2 className="truncate text-[15px] font-semibold text-foreground">{tab === "research" ? L.research.title : tab === "server" ? L.server.title : L.tabs[tab]}</h2>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-7 pt-6 pb-6 scrollbar-thin max-md:px-4 max-md:pt-5" role="tabpanel" id="chat-settings-panel" aria-label={L.tabs[tab]}>
              {tab === "connection" && (
                <div className="space-y-7">
                  <Field title={L.subscriptions} description={L.subscriptionsHint}>
                    <div className="grid grid-cols-1 gap-2.5">
                      <SubscriptionCard conn={claude} title="Claude Code" vendor="Claude Code" plan={L.claudeCard.plan} description={L.claudeCard.description} loginLabel={L.claudeCard.login} selected={draft.provider === "claude"} />
                      <SubscriptionCard conn={codex} title="Codex" vendor="Codex" plan={codex.status?.authMethod === "api_key" ? L.codexCard.apiKeyPlan : L.codexCard.plan} description={L.codexCard.description} loginLabel={L.codexCard.login} selected={draft.provider === "codex"} />
                      <SubscriptionCard conn={grok} title="Grok Build" vendor="Grok Build" plan={grokPlan(grok.status?.usage ?? null)} description={L.grokCard.description} loginLabel={L.grokCard.login} selected={draft.provider === "grok"} />
                    </div>
                  </Field>
                  <Field title={L.apiConnections} description={L.apiConnectionsHint}>
                    <ApiConnectionsSection apis={apis} />
                  </Field>
                </div>
              )}

              {tab === "model" && <ModelTab draft={draft} patch={patch} custom={custom} setCustom={setCustom} connections={connections} codexModels={codexModels} codexError={codexError} grokModels={grokModels} grokError={grokError} onConnect={() => setTab("connection")} />}

              {tab === "specter" && <SpecterTab value={draft.specter} onChange={(specter) => patch({ specter })} specters={specters} />}

              {tab === "tools" && <ToolsPanel tools={tools} specterName={settings?.specter ? specters.nameOf(settings.specter) : null} />}

              {tab === "generation" && <GenerationTab />}

              {tab === "server" && <ServerTab serve={serve} onChooseModel={() => setTab("model")} />}

              {tab === "research" && (
                <section className="space-y-3">
                  <p className="text-[12.5px] leading-5 text-muted-foreground">{L.research.hint}</p>
                  <div className="grid gap-3">
                    <Stepper label={L.research.queries.label} hint={L.research.queries.hint} value={draft.queryCount} min={1} max={10} onChange={(queryCount) => patch({ queryCount })} unit="1 – 10" />
                    <Stepper label={L.research.results.label} hint={L.research.results.hint} value={draft.retrievalSize} min={3} max={50} onChange={(retrievalSize) => patch({ retrievalSize })} unit="3 – 50" />
                    <Stepper
                      label={L.research.association.size.label}
                      hint={L.research.association.size.hint}
                      value={draft.associationSize}
                      min={1}
                      max={10}
                      onChange={(associationSize) => patch({ associationSize })}
                      unit="1 – 10"
                      top={
                        <div className="flex items-start justify-between gap-4">
                          <div className="min-w-0 space-y-1">
                            <h3 className="text-[13px] font-medium text-foreground/90">{L.research.association.label}</h3>
                            <p className="text-[11.5px] leading-4 text-muted-foreground">{L.research.association.hint}</p>
                          </div>
                          <div className="shrink-0 pt-0.5">
                            <Toggle hideLabel checked={draft.association} onChange={(association) => patch({ association })} label={L.research.association.label} />
                          </div>
                        </div>
                      }
                    />
                    <Stepper label={L.research.turns.label} hint={L.research.turns.hint} value={draft.maxTurns} min={1} max={100} onChange={(maxTurns) => patch({ maxTurns })} unit="1 – 100" />
                    <Stepper
                      label={L.research.context.label}
                      hint={draft.provider === "codex" ? L.research.context.codexHint : draft.provider === "grok" ? L.research.context.grokHint : L.research.context.hint}
                      value={draft.contextTokens}
                      min={CONTEXT_MIN}
                      max={CONTEXT_MAX}
                      step={10000}
                      onChange={(contextTokens) => patch({ contextTokens })}
                      unit={L.research.tokenRange(CONTEXT_MIN.toLocaleString(locale()), CONTEXT_MAX.toLocaleString(locale()))}
                    />
                    <Stepper label={L.research.summary.label} hint={L.research.summary.hint} value={draft.summaryEvery} min={1} max={50} onChange={(summaryEvery) => patch({ summaryEvery })} unit={L.research.summary.unit} />
                  </div>
                </section>
              )}

              {tab === "media" && <MediaTab autoSpeak={draft.autoSpeak} onAutoSpeak={(autoSpeak) => patch({ autoSpeak })} talkingFace={draft.talkingFace} onTalkingFace={(talkingFace) => patch({ talkingFace })} />}

              {error && <ErrorNote className="mt-5">{error}</ErrorNote>}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 px-7 py-4 max-md:px-4 max-md:py-3">
              {appliesLive ? (
                <p className="min-w-0 text-[12px] text-muted-foreground">{tab === "tools" ? L.toolsApplied : tab === "server" ? L.server.applied : tab === "generation" ? L.generation.applied : L.connectionsApplied}</p>
              ) : (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setDraft({ ...DEFAULT_SETTINGS, provider: draft.provider, codexModel: draft.codexModel, grokModel: draft.grokModel, apiModel: draft.apiModel });
                    setCustom(false);
                  }}
                  disabled={saving}
                >
                  <RotateCcw /> {L.defaults}
                </Button>
              )}
              <div className="flex shrink-0 gap-2">
                <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={saving}>
                  {dirty ? t.common.cancel : t.common.close}
                </Button>
                {(dirty || justSaved || !appliesLive) && (
                  <Button onClick={() => void save()} disabled={saving || !dirty || invalid} className={cn(justSaved && !dirty && "disabled:opacity-100")}>
                    {saving ? <Loader2 className="animate-spin" /> : justSaved && !dirty ? <Check className="text-success" /> : null} {justSaved && !dirty ? L.saved : t.common.save}
                  </Button>
                )}
              </div>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
