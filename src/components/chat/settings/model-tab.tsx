import { useMemo } from "react";
import { Link2, Plus } from "lucide-react";

import { t } from "@/i18n";
import type { ChatProvider, ChatSettings, CodexModel, GrokModel } from "@/lib/api";
import { PROVIDER_LABEL, type ChatConnections } from "@/lib/use-connections";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { GatewayProgress } from "@/components/chat/connections/connections-panel";
import { ApiModelPicker, formatContext } from "./api-model-picker";
import { Choice, Field, Radio } from "./fields";
import { Delayed, ListSkeleton } from "@/components/ui/skeleton";
import { LoadNotice } from "@/components/ui/load-error";

export const CLAUDE_MODELS = [
  { id: "haiku", name: "Haiku", note: "haiku" },
  { id: "sonnet", name: "Sonnet", note: "sonnet" },
  { id: "opus", name: "Opus", note: "opus" },
  { id: "fable", name: "Fable", note: "fable" },
] as const;

type Effort = ChatSettings["effort"];
const ORDER: Effort[] = ["low", "medium", "high", "xhigh", "max"];
const PROVIDERS: ChatProvider[] = ["claude", "codex", "grok", "api"];

function mappedEffort(requested: Effort, supported: string[]): Effort | null {
  const list = ORDER.filter((e) => supported.includes(e));
  if (list.length === 0) return null;
  if (list.includes(requested)) return requested;
  const lower = list.filter((e) => ORDER.indexOf(e) <= ORDER.indexOf(requested));
  return lower.length ? lower[lower.length - 1] : list[0];
}

export function ModelTab({
  draft,
  patch,
  custom,
  setCustom,
  connections,
  codexModels,
  codexError,
  grokModels,
  grokError,
  onConnect,
}: {
  draft: ChatSettings;
  patch: (p: Partial<ChatSettings>) => void;
  custom: boolean;
  setCustom: (custom: boolean) => void;
  connections: ChatConnections;
  codexModels: CodexModel[] | null;
  codexError: string | null;
  grokModels: GrokModel[] | null;
  grokError: string | null;
  onConnect: () => void;
}) {
  const L = t.chat.settings;
  const { codex, grok, apis } = connections;
  const providerReady = connections.isConnected(draft.provider);
  const efforts = ORDER.map((value) => ({ value, ...L.efforts[value] }));

  const supportedEfforts: string[] | null = useMemo(() => {
    if (draft.provider === "claude" || draft.provider === "grok") return ORDER;
    if (draft.provider === "codex") {
      const model = codexModels?.find((m) => m.id === draft.codexModel) ?? codexModels?.[0];
      return model && model.efforts.length ? model.efforts : ORDER;
    }
    const model = apis.models?.find((m) => m.id === draft.apiModel);
    return model ? model.efforts : null;
  }, [draft.provider, draft.codexModel, draft.apiModel, codexModels, apis.models]);
  const effective = supportedEfforts ? mappedEffort(draft.effort, supportedEfforts) : null;
  const label = (e: Effort | null) => efforts.find((x) => x.value === e)?.label ?? "";
  const effortNote =
    draft.provider === "api" && supportedEfforts && supportedEfforts.length === 0
      ? L.effortUnsupported
      : draft.provider === "api" && !supportedEfforts
        ? L.effortPickModel
        : draft.provider === "grok"
          ? L.grokEffortNote
          : effective && effective !== draft.effort
          ? L.effortMapped(label(draft.effort), label(effective))
          : (efforts.find((e) => e.value === draft.effort)?.note ?? "");

  return (
    <div className="space-y-7">
      <Field title={L.provider} description={L.providerHint}>
        <div className="grid grid-cols-4 gap-2 max-lg:grid-cols-2 max-md:grid-cols-1">
          {PROVIDERS.map((key) => {
            const connected = connections.isConnected(key);
            const selected = draft.provider === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => patch({ provider: key })}
                aria-pressed={selected}
                className={cn(
                  "flex min-w-0 cursor-pointer flex-col items-start gap-1 rounded-xl px-3.5 py-3 text-left max-md:flex-row max-md:items-center max-md:justify-between max-md:gap-3 ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                  selected ? "bg-brand-violet/[0.1] ring-brand-violet/50" : "bg-background/40 ring-border/60 hover:bg-accent/40",
                )}
              >
                <span className="flex w-full items-center justify-between gap-2 max-md:w-auto max-md:flex-row-reverse max-md:justify-end">
                  <span className="truncate text-[13.5px] font-medium text-foreground">{PROVIDER_LABEL[key]}</span>
                  <span className={cn("size-1.5 shrink-0 rounded-full", connected ? "bg-success" : "bg-muted-foreground/40")} aria-hidden="true" />
                </span>
                <span className="text-[11.5px] leading-4 text-muted-foreground">{connected ? L.providerHints[key] : L.notConnected}</span>
              </button>
            );
          })}
        </div>
        {connections.ready && !providerReady && (
          <div className="flex items-center justify-between gap-3 rounded-lg bg-warning/[0.07] px-3 py-2 ring-1 ring-inset ring-warning/25">
            <p className="text-[12.5px] text-warning">{L.notConnectedYet(PROVIDER_LABEL[draft.provider])}</p>
            <Button variant="outline" size="sm" onClick={onConnect} className="shrink-0">
              <Link2 /> {L.connect}
            </Button>
          </div>
        )}
      </Field>

      {draft.provider === "claude" && (
        <Field title={L.claudeModel}>
          <div className="grid gap-2" role="listbox" aria-label={L.claudeModelsLabel}>
            {CLAUDE_MODELS.map((m) => (
              <Choice
                key={m.id}
                selected={!custom && draft.model === m.id}
                onSelect={() => {
                  setCustom(false);
                  patch({ model: m.id });
                }}
                title={m.name}
                note={L.claudeNotes[m.note]}
                meta={<code className="hidden font-mono text-[11px] text-muted-foreground/80 sm:block">{m.id}</code>}
              />
            ))}
            <div className={cn("rounded-xl px-3.5 py-3 ring-1 ring-inset transition-colors", custom ? "bg-brand-violet/[0.1] ring-brand-violet/50" : "bg-background/40 ring-border/60")}>
              <button type="button" role="option" aria-selected={custom} onClick={() => setCustom(true)} className="flex w-full cursor-pointer items-center gap-3 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <Radio selected={custom} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13.5px] font-medium text-foreground">{L.otherModel}</span>
                  <span className="block text-[12px] text-muted-foreground">{L.otherModelHint}</span>
                </span>
              </button>
              {custom && <Input autoFocus value={draft.model} onChange={(e) => patch({ model: e.target.value })} placeholder={L.otherModelPlaceholder} spellCheck={false} autoComplete="off" maxLength={120} aria-label={L.otherModel} className="mt-3 font-mono text-[13px]" />}
            </div>
          </div>
        </Field>
      )}

      {draft.provider === "codex" && (
        <Field title={L.codexModel} description={L.codexModelHint}>
          {!codex.connected ? (
            <p className="text-[12.5px] text-muted-foreground">{L.codexConnectFirst}</p>
          ) : codexError ? (
            <LoadNotice title={t.ui.loadError.section} detail={codexError} />
          ) : !codexModels ? (
            <Delayed>
              <ListSkeleton rows={3} lines={2} className="-mx-3.5" />
            </Delayed>
          ) : (
            <div className="grid gap-2" role="listbox" aria-label={L.codexModelsLabel}>
              {codexModels.map((m, i) => (
                <Choice
                  key={m.id}
                  selected={draft.codexModel === m.id || (!draft.codexModel && i === 0)}
                  onSelect={() => patch({ codexModel: m.id })}
                  title={m.name}
                  note={m.description ?? m.id}
                  meta={formatContext(m.contextWindow) && <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">{formatContext(m.contextWindow)}</span>}
                />
              ))}
            </div>
          )}
        </Field>
      )}

      {draft.provider === "grok" && (
        <Field title={L.grokModel} description={L.grokModelHint}>
          {!grok.connected ? (
            <p className="text-[12.5px] text-muted-foreground">{L.grokConnectFirst}</p>
          ) : grokError ? (
            <LoadNotice title={t.ui.loadError.section} detail={grokError} />
          ) : !grokModels ? (
            <Delayed>
              <ListSkeleton rows={3} lines={2} className="-mx-3.5" />
            </Delayed>
          ) : (
            <div className="space-y-4" role="listbox" aria-label={L.grokModelsLabel}>
              {[true, false].map((included) => {
                const group = grokModels.filter((m) => m.included === included);
                if (group.length === 0) return null;
                return (
                  <div key={String(included)} className="space-y-2">
                    <p className="text-[11.5px] font-medium tracking-wide text-muted-foreground uppercase">{included ? L.grokIncluded : L.grokBilled}</p>
                    <div className="grid gap-2">
                      {group.map((m) => (
                        <Choice
                          key={m.id}
                          selected={draft.grokModel === m.id || (!draft.grokModel && m.default)}
                          onSelect={() => patch({ grokModel: m.id })}
                          title={m.name}
                          note={m.default ? L.grokDefaultNote : included ? L.grokIncludedNote : L.grokBilledNote}
                        />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Field>
      )}

      {draft.provider === "api" && (
        <Field title={L.apiModel} description={L.apiModelHint}>
          {!apis.connected ? (
            <div className="flex items-center justify-between gap-3 rounded-xl bg-background/40 px-3.5 py-3 ring-1 ring-inset ring-border/60">
              <p className="text-[12.5px] text-muted-foreground">{L.apiConnectFirst}</p>
              <Button variant="outline" size="sm" onClick={onConnect} className="shrink-0">
                <Plus /> {L.addConnection}
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              {apis.modelsLoading && apis.gateway?.downloading && <GatewayProgress downloaded={apis.gateway.downloaded} total={apis.gateway.total} />}
              <ApiModelPicker models={apis.models} value={draft.apiModel} onChange={(apiModel) => patch({ apiModel })} loading={apis.modelsLoading} error={apis.modelsError} onRefresh={() => void apis.loadModels(true)} />
            </div>
          )}
        </Field>
      )}

      <Field title={L.effort} description={effortNote}>
        <div role="radiogroup" aria-label={L.effort} className="grid grid-cols-5 gap-0.5 rounded-xl bg-input p-1 ring-1 ring-inset ring-border max-md:grid-cols-3 max-md:gap-1">
          {efforts.map((e) => {
            const available = Boolean(supportedEfforts?.includes(e.value));
            const active = draft.effort === e.value;
            const applied = effective === e.value && !active;
            return (
              <button
                key={e.value}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={!available && !active}
                onClick={() => patch({ effort: e.value })}
                title={e.note}
                className={cn(
                  "h-8 min-w-0 cursor-pointer truncate rounded-lg px-1 text-center text-[12.5px] whitespace-nowrap outline-none max-md:h-9 transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-35",
                  active
                    ? available || supportedEfforts === null
                      ? "bg-accent font-medium text-foreground shadow-sm"
                      : "bg-accent/60 text-muted-foreground line-through decoration-muted-foreground/60"
                    : applied
                      ? "text-foreground ring-1 ring-inset ring-brand-violet/45"
                      : "text-muted-foreground hover:text-foreground",
                )}
              >
                {e.label}
              </button>
            );
          })}
        </div>
      </Field>
    </div>
  );
}
