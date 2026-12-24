import { useEffect, useRef, useState, type FormEvent } from "react";
import { Braces, Check, CheckCircle2, Loader2, Plug, Plus, ShieldAlert, X } from "lucide-react";

import { t } from "@/i18n";
import { toBackendError, type ToolTestResult } from "@/lib/api";
import type { ToolsState } from "@/lib/use-tools";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Segmented } from "@/components/ui/segmented";
import { Textarea } from "@/components/ui/textarea";
import { useReveal } from "@/components/chat/connections/api-connection-form";
import { draftComplete, draftProblem, newPair, parseConfig, splitCommand, toInput, type Draft, type Pair, type Parsed } from "@/components/chat/tools/mcp-config";
import { BackButton, ErrorNote, Monogram } from "@/components/chat/shared";

const LABEL = "block text-[12.5px] font-medium text-muted-foreground";

function PairsEditor({ label, hint, pairs, onChange, keyPlaceholder, disabled }: { label: string; hint: string; pairs: Pair[]; onChange: (p: Pair[]) => void; keyPlaceholder: string; disabled: boolean }) {
  const L = t.chat.tools;
  const update = (id: number, patch: (p: Pair) => Pair) => onChange(pairs.map((x) => (x.id === id ? patch(x) : x)));
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-3">
        <span className="text-[12.5px] font-medium text-muted-foreground">{label}</span>
        <button type="button" onClick={() => onChange([...pairs, newPair()])} disabled={disabled} className="flex cursor-pointer items-center gap-1 rounded-sm text-[12px] text-brand-lavender outline-none hover:underline focus-visible:underline disabled:cursor-not-allowed disabled:opacity-50">
          <Plus className="size-3" /> {t.common.add}
        </button>
      </div>
      {pairs.length === 0 ? (
        <p className="text-[11.5px] leading-4 text-muted-foreground/80">{hint}</p>
      ) : (
        <div className="space-y-1.5">
          {pairs.map((p) => (
            <div key={p.id} className="grid grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)_auto] items-center gap-1.5">
              <Input value={p.key} onChange={(e) => update(p.id, (x) => ({ ...x, key: e.target.value, stored: x.stored && e.target.value === x.key }))} placeholder={keyPlaceholder} spellCheck={false} autoComplete="off" disabled={disabled} className="h-9 font-mono text-[12.5px]" aria-label={L.pairName(label)} />
              <PasswordInput value={p.value} onChange={(e) => update(p.id, (x) => ({ ...x, value: e.target.value }))} placeholder={p.stored ? L.storedValue : L.value} autoComplete="off" spellCheck={false} disabled={disabled} className="h-9 font-mono text-[12.5px]" aria-label={L.pairValue(label)} />
              <button type="button" onClick={() => onChange(pairs.filter((x) => x.id !== p.id))} disabled={disabled} aria-label={L.removeRow} title={L.removeRow} className="grid size-9 cursor-pointer place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40">
                <X className="size-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function TestOutcome({ result }: { result: ToolTestResult }) {
  const L = t.chat.tools;
  if (result.needsAuth) {
    return <p className="rounded-lg bg-warning/[0.07] px-3 py-2 text-[12.5px] leading-5 text-warning ring-1 ring-inset ring-warning/25">{L.testNeedsAuth}</p>;
  }
  if (!result.ok) return <ErrorNote>{result.error ?? L.testFailed}</ErrorNote>;
  const risky = result.tools.filter((x) => x.destructive).length;
  return (
    <div className="space-y-2 rounded-lg bg-success/[0.06] px-3 py-2.5 ring-1 ring-inset ring-success/25" role="status">
      <p className="flex items-center gap-2 text-[12.5px] font-medium text-success">
        <CheckCircle2 className="size-3.5" /> {L.testOk(result.tools.length)}
      </p>
      {result.tools.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {result.tools.slice(0, 24).map((tool) => (
            <span key={tool.name} className={cn("max-w-full truncate rounded-md px-1.5 py-0.5 font-mono text-[11px] ring-1 ring-inset", tool.destructive ? "bg-warning/10 text-warning ring-warning/20" : "bg-background/60 text-foreground/80 ring-border/60")} title={tool.destructive ? `${tool.name} · ${L.destructiveTitle}` : tool.name}>
              {tool.name}
            </span>
          ))}
          {result.tools.length > 24 && <span className="px-1 text-[11px] text-muted-foreground">+{result.tools.length - 24}</span>}
        </div>
      )}
      {risky > 0 && (
        <p className="flex items-start gap-2 text-[11.5px] leading-4 text-warning">
          <ShieldAlert className="mt-px size-3.5 shrink-0" /> {L.destructiveNote}
        </p>
      )}
    </div>
  );
}

export function ServerEditor({ initial, tools, onClose, onSaved }: { initial: Draft; tools: ToolsState; onClose: () => void; onSaved: (message: string) => void }) {
  const L = t.chat.tools;
  const [mode, setMode] = useState<"form" | "json">("form");
  const [draft, setDraft] = useState<Draft>(initial);
  const [json, setJson] = useState("");
  const [parsed, setParsed] = useState<{ items: Parsed[]; skipped: string[] } | null>(null);
  const [busy, setBusy] = useState<"test" | "save" | null>(null);
  const [result, setResult] = useState<ToolTestResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ref = useReveal<HTMLFormElement>();
  const alive = useRef(true);
  const testRun = useRef(0);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const patch = (p: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...p }));
    setResult(null);
    testRun.current += 1;
    if (busy === "test") setBusy(null);
  };
  const problem = draftProblem(draft);
  const valid = draftComplete(draft) && problem === null;
  const locked = busy === "save";

  async function test() {
    const run = ++testRun.current;
    setBusy("test");
    setError(null);
    setResult(null);
    try {
      const outcome = await tools.test(toInput(draft));
      if (alive.current && run === testRun.current) setResult(outcome);
    } catch (err) {
      if (alive.current && run === testRun.current) setError(toBackendError(err).message);
    } finally {
      if (alive.current && run === testRun.current) setBusy(null);
    }
  }

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (!valid || busy === "save") return;
    testRun.current += 1;
    setBusy("save");
    setError(null);
    try {
      const saved = await tools.save(toInput(draft));
      if (alive.current) onSaved(draft.id ? L.updated(saved.name) : L.added(saved.name, saved.state === "auth"));
    } catch (err) {
      if (!alive.current) return;
      setError(toBackendError(err).message);
      setBusy(null);
    }
  }

  async function importAll(list: Parsed[]) {
    setBusy("save");
    setError(null);
    const failed: string[] = [];
    const remaining: Parsed[] = [];
    for (const item of list) {
      try {
        await tools.save(toInput(item.draft));
      } catch (err) {
        failed.push(`${item.name}: ${toBackendError(err).message}`);
        remaining.push(item);
      }
    }
    if (!alive.current) return;
    setBusy(null);
    if (failed.length === 0) {
      onSaved(L.addedMany(list.length));
      return;
    }
    setParsed({ items: remaining, skipped: [] });
    setError(failed.join("\n"));
  }

  function parse() {
    setError(null);
    try {
      const outcome = parseConfig(json);
      if (initial.id) {
        const only = outcome.items.length === 1 ? outcome.items[0].draft : null;
        if (!only) {
          setParsed(null);
          setError(L.jsonEditOne);
        } else if (only.kind !== initial.kind) {
          setParsed(null);
          setError(L.jsonEditKind);
        } else {
          setDraft({ ...only, id: initial.id, name: draft.name.trim() ? draft.name : only.name });
          setJson("");
          setResult(null);
          setMode("form");
          setParsed(null);
        }
        return;
      }
      if (outcome.items.length > 0) setJson("");
      if (outcome.items.length === 1 && outcome.skipped.length === 0) {
        setDraft({ ...outcome.items[0].draft, id: initial.id });
        setResult(null);
        setMode("form");
        setParsed(null);
      } else {
        setParsed(outcome);
      }
    } catch (err) {
      setParsed(null);
      setError(err instanceof Error ? err.message : L.jsonInvalid);
    }
  }

  return (
    <form ref={ref} onSubmit={submit} className="scroll-mb-4 space-y-4 rounded-xl bg-background/40 p-4 ring-1 ring-inset ring-border/60" noValidate>
      <div className="flex items-center gap-3">
        <BackButton onClick={onClose} disabled={locked} label={t.common.back} />
        <div className="min-w-0 flex-1">
          <h4 className="truncate text-[14px] font-semibold text-foreground">{initial.id ? L.editTitle(initial.name) : L.addTitle}</h4>
          <p className="text-[12px] text-muted-foreground">{L.editorHint}</p>
        </div>
      </div>
      <Segmented
        value={mode}
        onChange={(next) => {
          setMode(next);
          setError(null);
        }}
        label={initial.id ? L.modeEdit : L.mode}
        options={[
          { value: "form", label: L.modeForm },
          { value: "json", label: L.modeJson },
        ]}
        fill
      />

      {mode === "json" ? (
        <div className="space-y-2.5">
          <Textarea
            value={json}
            onChange={(e) => {
              setJson(e.target.value);
              setParsed(null);
              setError(null);
            }}
            rows={9}
            spellCheck={false}
            autoComplete="off"
            placeholder={L.jsonPlaceholder}
            className="font-mono text-[12px] leading-5"
            aria-label={L.jsonLabel}
            disabled={locked}
          />
          <p className="text-[11.5px] leading-4 text-muted-foreground">{L.jsonHint}</p>
          {parsed && (
            <div className="space-y-2 rounded-lg bg-background/50 p-3 ring-1 ring-inset ring-border/60">
              <p className="text-[12.5px] font-medium text-foreground">{L.found(parsed.items.length)}</p>
              <ul className="space-y-1">
                {parsed.items.map((p, i) => (
                  <li key={`${p.name}-${i}`} className="flex min-w-0 items-center gap-2 text-[12.5px]">
                    <Monogram label={p.name} seed={p.name} className="size-6 rounded-md text-[10px]" />
                    <span className="shrink-0 font-medium text-foreground/90">{p.name}</span>
                    <span className="min-w-0 truncate font-mono text-[11px] text-muted-foreground">{p.draft.kind === "http" ? p.draft.url : [p.draft.command, ...p.draft.args.split("\n")].join(" ")}</span>
                  </li>
                ))}
              </ul>
              {parsed.skipped.length > 0 && <p className="text-[11.5px] leading-4 text-warning">{L.jsonSkipped(parsed.skipped.join(", "))}</p>}
              {parsed.items.some((p) => p.draft.kind === "stdio") && (
                <p className="flex items-start gap-2 text-[11.5px] leading-4 text-muted-foreground">
                  <ShieldAlert className="mt-px size-3.5 shrink-0 text-warning" /> {L.stdioWarning}
                </p>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3.5">
          <div className="space-y-1.5">
            <label htmlFor="tool-name" className={LABEL}>
              {L.name}
            </label>
            <Input id="tool-name" value={draft.name} onChange={(e) => patch({ name: e.target.value })} placeholder={L.namePlaceholder} disabled={locked} maxLength={60} autoComplete="off" />
          </div>
          <div className="space-y-1.5">
            <span className={LABEL}>{L.transport}</span>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={L.transport}>
              {(
                [
                  { value: "stdio", ...L.stdio },
                  { value: "http", ...L.http },
                ] as const
              ).map((o) => {
                const selected = draft.kind === o.value;
                return (
                  <button
                    key={o.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    disabled={locked || (Boolean(initial.id) && !selected)}
                    onClick={() => patch({ kind: o.value })}
                    className={cn(
                      "flex cursor-pointer flex-col items-start gap-0.5 rounded-lg px-3 py-2.5 text-left ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-45",
                      selected ? "bg-brand-violet/[0.1] ring-brand-violet/50" : "bg-background/40 ring-border/60 hover:bg-accent/40",
                    )}
                  >
                    <span className="text-[13px] font-medium text-foreground">{o.title}</span>
                    <span className="text-[11.5px] text-muted-foreground">{o.note}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {draft.kind === "stdio" ? (
            <>
              <div className="space-y-1.5">
                <label htmlFor="tool-command" className={LABEL}>
                  {L.command}
                </label>
                <Input
                  id="tool-command"
                  value={draft.command}
                  onChange={(e) => patch({ command: e.target.value })}
                  onBlur={() => {
                    const parts = splitCommand(draft.command);
                    if (parts.length > 1 && !draft.args.trim()) patch({ command: parts[0], args: parts.slice(1).join("\n") });
                  }}
                  placeholder={L.commandPlaceholder}
                  spellCheck={false}
                  autoComplete="off"
                  disabled={locked}
                  className="font-mono text-[13px]"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="tool-args" className={LABEL}>
                  {L.args} <span className="font-normal text-muted-foreground/70">· {L.argsHint}</span>
                </label>
                <Textarea id="tool-args" value={draft.args} onChange={(e) => patch({ args: e.target.value })} rows={3} placeholder={L.argsPlaceholder} spellCheck={false} disabled={locked} className="min-h-[84px] font-mono text-[12.5px] leading-5" />
              </div>
              <PairsEditor label={L.env} hint={L.envHint} pairs={draft.env} onChange={(env) => patch({ env })} keyPlaceholder={L.envKey} disabled={locked} />
              <p className="flex items-start gap-2 text-[11.5px] leading-4 text-muted-foreground">
                <ShieldAlert className="mt-px size-3.5 shrink-0 text-warning" /> {L.stdioWarning}
              </p>
            </>
          ) : (
            <>
              <div className="space-y-1.5">
                <label htmlFor="tool-url" className={LABEL}>
                  {L.url}
                </label>
                <Input id="tool-url" inputMode="url" value={draft.url} onChange={(e) => patch({ url: e.target.value })} placeholder={L.urlPlaceholder} spellCheck={false} autoComplete="off" disabled={locked} aria-invalid={problem === L.urlInvalid || undefined} className="font-mono text-[13px]" />
              </div>
              <PairsEditor label={L.headers} hint={L.headersHint} pairs={draft.headers} onChange={(headers) => patch({ headers })} keyPlaceholder="Authorization" disabled={locked} />
            </>
          )}

          {problem && <p className="text-[12px] leading-5 text-destructive">{problem}</p>}
          {result && <TestOutcome result={result} />}
        </div>
      )}

      {error && <ErrorNote>{error}</ErrorNote>}

      <div className="flex items-center justify-between gap-3 border-t border-border/60 pt-3.5">
        {mode === "json" ? (
          <>
            <p className="min-w-0 text-[11.5px] text-muted-foreground">{initial.id ? L.jsonEditFooter : L.jsonFooter}</p>
            {parsed ? (
              <Button type="button" size="sm" onClick={() => void importAll(parsed.items)} disabled={busy !== null || parsed.items.length === 0} className="shrink-0">
                {busy === "save" ? <Loader2 className="animate-spin" /> : <Check />} {L.addAll}
              </Button>
            ) : (
              <Button type="button" size="sm" onClick={parse} disabled={!json.trim()} className="shrink-0">
                <Braces /> {L.parse}
              </Button>
            )}
          </>
        ) : (
          <>
            <Button type="button" variant="outline" size="sm" onClick={() => void test()} disabled={!valid || busy !== null}>
              {busy === "test" ? <Loader2 className="animate-spin" /> : <Plug />} {busy === "test" ? L.testing : L.test}
            </Button>
            <Button type="submit" size="sm" disabled={!valid || busy === "save"}>
              {busy === "save" ? <Loader2 className="animate-spin" /> : <Check />} {t.common.save}
            </Button>
          </>
        )}
      </div>
    </form>
  );
}
