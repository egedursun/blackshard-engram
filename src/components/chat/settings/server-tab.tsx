import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { AlertTriangle, Archive, Check, Contact, Copy, Gauge, KeyRound, Loader2, Pencil, Timer, Trash2, UserRound, UserX, X } from "lucide-react";

import { t } from "@/i18n";
import { api, toBackendError, type PersonRecord, type ServeKey, type ServeKeyLimits, type ServeMcpMode, type ServeStatus, type WorkLimits } from "@/lib/api";
import { formatBytes, formatDate, formatInteger, formatPercent, formatRelative } from "@/lib/format";
import { HighlightedCode } from "@/components/chat/highlighted-code";
import type { ServeState } from "@/lib/use-serve";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { ConfirmDeleteDialog } from "@/components/clone/confirm-delete-dialog";
import { ErrorNote } from "@/components/chat/shared";
import { Toggle } from "@/components/chat/toggle";
import { useCopy } from "@/components/chat/use-copy";
import { ActivityGroup, StatTile } from "./activity";
import { LIST_PAGE, ListFooter } from "./list-footer";
import { usePaged } from "@/lib/use-paged";
import { Choice, Field, Stepper } from "./fields";
import { useAction } from "@/lib/use-action";
import { IncomingActivity, IncomingSection, useTalkActivity } from "./incoming-section";
import { InlineError } from "@/components/ui/inline-error";
import { Delayed, PanelSkeleton } from "@/components/ui/skeleton";
import { LoadNotice } from "@/components/ui/load-error";
import { Segmented } from "@/components/ui/segmented";
import { LoadError } from "@/components/ui/load-error";
import { PersonCombobox, usePersonLookup } from "@/components/people/person-combobox";

const DEFAULT_PORT = 7731;
const DAY = 86_400_000;
const MAX_RATE = 10_000;
const VALIDITY = { d7: 7, d30: 30, d60: 60, d90: 90, y1: 365, never: 0 } as const;
type Validity = keyof typeof VALIDITY;
const DEFAULT_VALIDITY: Validity = "d90";

const SNIPPET_LANG: Record<OpenAiSnippet | McpClient, string> = { curl: "bash", python: "python", javascript: "javascript", claudeCode: "bash", claudeDesktop: "json", cursor: "json", vscode: "json", codex: "toml", grok: "bash" };

type UsageKind = "openai" | "mcp";
type OpenAiSnippet = "curl" | "python" | "javascript";
type McpClient = "claudeCode" | "claudeDesktop" | "cursor" | "vscode" | "codex" | "grok";
const OPENAI_SNIPPETS: OpenAiSnippet[] = ["curl", "python", "javascript"];
const MCP_CLIENTS: McpClient[] = ["claudeCode", "claudeDesktop", "cursor", "vscode", "codex", "grok"];
const SNIPPET_LABEL: Record<OpenAiSnippet, string> = { curl: "cURL", python: "Python", javascript: "JavaScript" };

function slug(name: string | null): string {
  const map: Record<string, string> = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", â: "a", î: "i", û: "u" };
  const base = (name ?? "")
    .toLocaleLowerCase("tr")
    .replace(/[çğıöşüâîû]/g, (c) => map[c] ?? c)
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return base || "blackshard";
}

function CopyButton({ text, className }: { text: string; className?: string }) {
  const [copied, copy, failed] = useCopy();
  const L = t.chat.settings.server;
  const label = failed ? t.common.copyFailed : copied ? L.copied : L.copy;
  return (
    <Button type="button" variant="ghost" size="sm" className={cn("h-7 shrink-0 gap-1.5 px-2 text-[12px]", failed && "text-destructive", className)} onClick={() => copy(text)} aria-label={label}>
      {failed ? <X className="size-3.5" /> : copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
      <span role={failed ? "alert" : undefined}>{label}</span>
    </Button>
  );
}

function ValueRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center gap-3 rounded-lg bg-background/50 py-1.5 pr-1.5 pl-3 ring-1 ring-inset ring-border/60">
      <span className="w-[132px] shrink-0 text-[12px] text-muted-foreground">{label}</span>
      <code className="min-w-0 flex-1 truncate font-mono text-[12.5px] text-foreground">{value}</code>
      <CopyButton text={value} />
    </div>
  );
}

function openAiSnippet(kind: OpenAiSnippet, base: string, key: string, prompt: string): string {
  if (kind === "python") {
    return [
      "from openai import OpenAI",
      "",
      "client = OpenAI(",
      `    base_url="${base}",`,
      `    api_key="${key}",`,
      ")",
      "reply = client.chat.completions.create(",
      '    model="blackshard",',
      "    messages=[",
      `        {"role": "user", "content": "${prompt}"},`,
      "    ],",
      ")",
      "print(reply.choices[0].message.content)",
    ].join("\n");
  }
  if (kind === "javascript") {
    return [
      'import OpenAI from "openai";',
      "",
      "const client = new OpenAI({",
      `  baseURL: "${base}",`,
      `  apiKey: "${key}",`,
      "});",
      "const reply = await client.chat.completions.create({",
      '  model: "blackshard",',
      "  messages: [",
      `    { role: "user", content: "${prompt}" },`,
      "  ],",
      "});",
      "console.log(reply.choices[0].message.content);",
    ].join("\n");
  }
  return [
    `curl ${base}/chat/completions \\`,
    `  -H "Authorization: Bearer ${key}" \\`,
    '  -H "Content-Type: application/json" \\',
    "  -d '{",
    '    "model": "blackshard",',
    '    "messages": [',
    `      {"role": "user", "content": "${prompt}"}`,
    "    ]",
    "  }'",
  ].join("\n");
}

function mcpSnippet(client: McpClient, name: string, url: string, key: string, executable: string): string {
  const q = (value: string) => JSON.stringify(value);
  if (client === "claudeCode") {
    return [`claude mcp add --transport http ${name} \\`, `  ${url} \\`, `  --header "Authorization: Bearer ${key}"`].join("\n");
  }
  if (client === "grok") {
    const server = /^[a-z]/.test(name) ? name : `blackshard-${name}`;
    return [`grok mcp add --transport http ${server} \\`, `  ${url} \\`, `  --header "Authorization: Bearer ${key}"`].join("\n");
  }
  if (client === "claudeDesktop") {
    return [
      "{",
      '  "mcpServers": {',
      `    ${q(name)}: {`,
      `      "command": ${q(executable)},`,
      '      "args": ["mcp"],',
      '      "env": {',
      `        "BLACKSHARD_API_KEY": ${q(key)},`,
      `        "BLACKSHARD_MCP_URL": ${q(url)}`,
      "      }",
      "    }",
      "  }",
      "}",
    ].join("\n");
  }
  if (client === "cursor") {
    return ["{", '  "mcpServers": {', `    ${q(name)}: {`, `      "url": ${q(url)},`, `      "headers": { "Authorization": ${q(`Bearer ${key}`)} }`, "    }", "  }", "}"].join("\n");
  }
  if (client === "vscode") {
    return ["{", '  "servers": {', `    ${q(name)}: {`, '      "type": "http",', `      "url": ${q(url)},`, `      "headers": { "Authorization": ${q(`Bearer ${key}`)} }`, "    }", "  }", "}"].join("\n");
  }
  return [`[mcp_servers.${name}]`, `command = ${q(executable)}`, 'args = ["mcp"]', "", `[mcp_servers.${name}.env]`, `BLACKSHARD_API_KEY = ${q(key)}`, `BLACKSHARD_MCP_URL = ${q(url)}`].join("\n");
}

function Code({ code, lang }: { code: string; lang: string }) {
  return (
    <pre className="overflow-x-auto px-3.5 py-3 font-mono text-[11.5px] leading-[1.7] text-foreground/90 scrollbar-thin">
      <code>
        <HighlightedCode code={code} lang={lang} />
      </code>
    </pre>
  );
}

function expiresAt(validity: Validity | "keep", current: number | null): number | null {
  if (validity === "keep") return current;
  const days = VALIDITY[validity];
  return days === 0 ? null : Date.now() + days * DAY;
}

function parseRate(text: string): number | null | undefined {
  const clean = text.replace(/[\s.,']/g, "");
  if (clean === "") return null;
  if (!/^\d+$/.test(clean)) return undefined;
  const n = Number(clean);
  return n >= 1 && n <= MAX_RATE ? n : undefined;
}

function Badge({ tone, icon, children, title }: { tone: "muted" | "warning" | "danger" | "brand"; icon: ReactNode; children: ReactNode; title?: string }) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex h-5 shrink-0 items-center gap-1 rounded-full px-2 text-[11px] font-medium whitespace-nowrap ring-1 ring-inset",
        tone === "muted" && "bg-foreground/[0.04] text-muted-foreground ring-border/70",
        tone === "warning" && "bg-warning/10 text-warning ring-warning/30",
        tone === "danger" && "bg-destructive/10 text-destructive ring-destructive/30",
        tone === "brand" && "bg-brand-violet/10 text-brand-lavender ring-brand-violet/30",
      )}
    >
      {icon}
      {children}
    </span>
  );
}

function ExpiryBadge({ expiresAt: at }: { expiresAt: number | null }) {
  const L = t.chat.settings.server;
  const icon = <Timer className="size-3" />;
  if (at === null) return <Badge tone="muted" icon={icon}>{L.noExpiry}</Badge>;
  const left = at - Date.now();
  if (left <= 0) return <Badge tone="danger" icon={icon}>{L.expired}</Badge>;
  const label = left < DAY ? L.hoursLeft(Math.max(1, Math.ceil(left / 3_600_000))) : L.daysLeft(Math.ceil(left / DAY));
  return (
    <Badge tone={left < 7 * DAY ? "warning" : "muted"} icon={icon} title={L.expiresOn(formatDate(at))}>
      {label}
    </Badge>
  );
}

function LimitFields({ validity, onValidity, rate, onRate, keep, disabled, idPrefix }: { validity: Validity | "keep"; onValidity: (v: Validity | "keep") => void; rate: string; onRate: (v: string) => void; keep: boolean; disabled: boolean; idPrefix: string }) {
  const L = t.chat.settings.server;
  const invalid = parseRate(rate) === undefined;
  return (
    <div className="space-y-1.5">
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="space-y-1" htmlFor={`${idPrefix}-validity`}>
          <span className="block text-[12px] font-medium text-foreground/85">{L.validity}</span>
          <Select id={`${idPrefix}-validity`} value={validity} onChange={(e) => onValidity(e.target.value as Validity | "keep")} disabled={disabled}>
            {keep && <option value="keep">{L.keepValidity}</option>}
            {(Object.keys(VALIDITY) as Validity[]).map((v) => (
              <option key={v} value={v}>
                {L.validityOptions[v]}
              </option>
            ))}
          </Select>
        </label>
        <div className="space-y-1">
          <label className="block space-y-1" htmlFor={`${idPrefix}-rate`}>
            <span className="block text-[12px] font-medium text-foreground/85">{L.rateLimit}</span>
            <div className="relative">
              <Input id={`${idPrefix}-rate`} inputMode="numeric" value={rate} onChange={(e) => onRate(e.target.value)} placeholder={L.rateLimitPlaceholder} disabled={disabled} aria-invalid={invalid} className="h-9 pr-24 tabular-nums" aria-describedby={`${idPrefix}-rate-hint`} />
              <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-[12px] text-muted-foreground">{L.perMinute}</span>
            </div>
          </label>
          <p id={`${idPrefix}-rate-hint`} className={cn("text-[12px] leading-5", invalid ? "text-destructive" : "text-muted-foreground")}>
            {invalid ? L.rateLimitInvalid : L.rateLimitHint}
          </p>
        </div>
      </div>
    </div>
  );
}

function OwnerPending({ missing }: { missing: boolean }) {
  const L = t.chat.settings.server;
  return missing ? (
    <span className="flex min-w-0 items-center gap-2 px-1 text-foreground">
      <UserX className="size-4 shrink-0 text-warning" aria-hidden="true" />
      <span className="truncate">{L.keyPersonDeleted}</span>
    </span>
  ) : (
    <span className="flex min-w-0 items-center gap-2 px-1 text-muted-foreground">
      <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden="true" />
      <span className="truncate">{L.keyPersonLoading}</span>
    </span>
  );
}

function KeyRow({ item, onRevoke, onSave, onForgetSpeaker, onKeep }: { item: ServeKey; onRevoke: () => void; onSave: (limits: ServeKeyLimits, personId: string | null) => Promise<void>; onForgetSpeaker: () => Promise<unknown>; onKeep: (keep: boolean) => Promise<unknown> }) {
  const L = t.chat.settings.server;
  const forget = useAction();
  const keeping = useAction();
  const { person: owner, missing, loading } = usePersonLookup(item.personId);
  const [editing, setEditing] = useState(false);
  const [validity, setValidity] = useState<Validity | "keep">("keep");
  const [rate, setRate] = useState("");
  const [person, setPerson] = useState<PersonRecord | null>(null);
  const [chosen, setChosen] = useState(false);
  const [keep, setKeep] = useState(item.keep);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const expired = item.expiresAt !== null && item.expiresAt <= Date.now();

  function open() {
    setValidity(expired ? DEFAULT_VALIDITY : "keep");
    setRate(item.rateLimit === null ? "" : String(item.rateLimit));
    setPerson(owner);
    setChosen(false);
    setKeep(item.keep);
    setSaveError(null);
    keeping.clear();
    setEditing(true);
  }

  function choose(next: PersonRecord | null) {
    setPerson(next);
    setChosen(true);
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    const rateLimit = parseRate(rate);
    if (rateLimit === undefined || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      await onSave({ rateLimit, expiresAt: expiresAt(validity, item.expiresAt) }, chosen ? (person?.id ?? null) : item.personId);
      if (keep !== item.keep) {
        if (!(await keeping.run(() => onKeep(keep)))) return;
      }
      setEditing(false);
    } catch (err) {
      setSaveError(toBackendError(err).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <li className="px-3.5 py-3">
      <div className="flex items-start gap-3 max-md:flex-wrap">
        <KeyRound className={cn("mt-0.5 size-4 shrink-0", expired ? "text-muted-foreground/60" : "text-brand-lavender")} />
        <div className="min-w-0 flex-1 space-y-1">
          <p className="flex min-w-0 items-baseline gap-2">
            <span className={cn("truncate text-[13px] font-medium", expired ? "text-muted-foreground" : "text-foreground")}>{item.name}</span>
            <code className="shrink-0 font-mono text-[11.5px] text-muted-foreground">{item.hint}</code>
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            <ExpiryBadge expiresAt={item.expiresAt} />
            <Badge tone={item.rateLimit === null ? "muted" : "brand"} icon={<Gauge className="size-3" />}>
              {item.rateLimit === null ? L.unlimited : L.limitBadge(formatInteger(item.rateLimit))}
            </Badge>
            {owner && (
              <Badge tone="muted" icon={<Contact className="size-3" />} title={L.keyPersonHint}>
                {L.keyPersonBadge(owner.name)}
              </Badge>
            )}
            {missing && (
              <Badge tone="warning" icon={<UserX className="size-3" />} title={L.keyPersonMissingHint}>
                {L.keyPersonMissing}
              </Badge>
            )}
            {item.keep && (
              <Badge tone="brand" icon={<Archive className="size-3" />} title={L.keepConversationsHint}>
                {L.keepBadge}
              </Badge>
            )}
            {item.speaker && (
              <span className="inline-flex items-center gap-1 rounded-full bg-success/10 py-0.5 pr-1 pl-2 text-[11px] font-medium text-success ring-1 ring-inset ring-success/25" title={L.keySpeakerHint}>
                <UserRound className="size-3" />
                {L.keySpeaker(item.speaker)}
                <button type="button" onClick={() => void forget.run(onForgetSpeaker)} disabled={forget.busy} aria-label={L.forgetSpeaker(item.speaker)} title={L.forgetSpeaker(item.speaker)} className="grid size-4 cursor-pointer place-items-center rounded-full outline-none transition-colors hover:bg-success/20 focus-visible:ring-2 focus-visible:ring-ring">
                  <X className="size-3" />
                </button>
              </span>
            )}
          </div>
          <InlineError message={forget.error} />
          <p className="text-[11.5px] leading-4 text-muted-foreground">
            {L.createdAt(formatRelative(item.createdAt))} · {item.lastUsedAt ? L.lastUsed(formatRelative(item.lastUsedAt)) : L.neverUsed}
          </p>
        </div>
        {!editing && (
          <div className="flex shrink-0 items-center gap-0.5 max-md:-ml-2 max-md:basis-full max-md:pl-7">
            <Button type="button" variant="ghost" size="sm" className="h-8 gap-1.5 text-[12px] text-muted-foreground hover:text-foreground" onClick={open}>
              <Pencil className="size-3.5" /> {L.edit}
            </Button>
            <Button type="button" variant="ghost" size="sm" className="h-8 gap-1.5 text-[12px] text-muted-foreground hover:text-destructive" onClick={onRevoke}>
              <Trash2 className="size-3.5" /> {L.revoke}
            </Button>
          </div>
        )}
      </div>
      {editing && (
        <form onSubmit={(e) => void save(e)} className="mt-3 space-y-3 rounded-lg bg-background/50 p-3 ring-1 ring-inset ring-border/60">
          <LimitFields validity={validity} onValidity={setValidity} rate={rate} onRate={setRate} keep={!expired} disabled={saving} idPrefix={`key-${item.id}`} />
          <div className="space-y-1">
            <span className="block text-[12px] font-medium text-foreground/85">{L.keyPerson}</span>
            <PersonCombobox value={chosen ? person : owner} onChange={choose} label={L.keyPerson} placeholder={L.keyPersonNone} empty={!chosen && (missing || loading) ? <OwnerPending missing={missing} /> : undefined} noneLabel={L.keyPersonNone} noneIcon={<UserX />} disabled={saving} className="w-full" />
            <p className="text-[12px] leading-5 text-muted-foreground">{missing && !chosen ? L.keyPersonMissingHint : L.keyPersonHint}</p>
          </div>
          <div className="border-t border-border/50 pt-2.5">
            <Toggle checked={keep} onChange={setKeep} disabled={saving} label={L.keepConversations} description={L.keepConversationsHint} />
            <InlineError message={keeping.error} />
          </div>
          <InlineError message={saveError} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" className="h-8" onClick={() => setEditing(false)} disabled={saving}>
              {t.common.cancel}
            </Button>
            <Button type="submit" size="sm" className="h-8" disabled={saving || parseRate(rate) === undefined}>
              {saving && <Loader2 className="animate-spin" />} {L.save}
            </Button>
          </div>
        </form>
      )}
    </li>
  );
}

function stateOf(status: ServeStatus) {
  const L = t.chat.settings.server;
  const { config } = status;
  if (!config.enabled) return { tone: "off", label: L.stopped } as const;
  if (status.error) return { tone: "error", label: t.chat.overview.apiError } as const;
  if (!status.running) return { tone: "starting", label: L.starting } as const;
  if (!config.openai && !config.mcp) return { tone: "blocked", label: L.noService } as const;
  if (config.openai && !config.mcp && status.blocker) return { tone: "blocked", label: L.waiting } as const;
  return { tone: "ok", label: L.running } as const;
}

const GB = 1024 * 1024 * 1024;

function DiskMeter({ used, limitGb }: { used: number; limitGb: number }) {
  const W = t.chat.settings.server.work;
  const fraction = limitGb > 0 ? used / (limitGb * GB) : 0;
  const pct = Math.min(100, fraction * 100);
  const tone = fraction >= 1 ? "full" : fraction >= 0.8 ? "near" : "ok";
  const label = used > 0 && pct < 1 ? W.under : formatPercent(Math.floor(pct));
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <p className="min-w-0 tabular-nums">
          <span className="text-[17px] font-semibold text-foreground">{formatBytes(used)}</span>
          <span className="ml-1.5 text-[12.5px] text-muted-foreground">{W.of(`${formatInteger(limitGb)} GB`)}</span>
        </p>
        <span className={cn("shrink-0 text-[12px] font-medium tabular-nums", tone === "full" ? "text-destructive" : tone === "near" ? "text-warning" : "text-muted-foreground")}>{label}</span>
      </div>
      <div role="meter" aria-label={W.meter} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} className="mt-2.5 h-2 overflow-hidden rounded-full bg-muted">
        <div
          className={cn("h-full rounded-full transition-[width] duration-500 ease-out", tone === "full" ? "bg-destructive" : tone === "near" ? "bg-warning" : "bg-gradient-to-r from-brand-violet to-brand-cyan")}
          style={{ width: `${used > 0 ? Math.max(pct, 1.5) : 0}%` }}
        />
      </div>
      {tone !== "ok" && <p className={cn("mt-2 text-[11.5px] leading-4", tone === "full" ? "text-destructive" : "text-warning")}>{tone === "full" ? W.full : W.near}</p>}
    </div>
  );
}

function SpecterWork() {
  const W = t.chat.settings.server.work;
  const [limits, setLimits] = useState<WorkLimits | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    api
      .spectersLimits()
      .then((l) => alive && setLimits(l))
      .catch((err) => alive && setError(toBackendError(err).message));
    return () => {
      alive = false;
    };
  }, [attempt]);
  if (!limits) return error ? <LoadError compact title={t.ui.loadError.section} detail={error} onRetry={() => {
    setError(null);
    setAttempt((n) => n + 1);
  }} className="py-4" /> : <Delayed><PanelSkeleton lines={2} /></Delayed>;
  return (
    <Field title={W.title} description={W.hint}>
      <Stepper
        label={W.label}
        hint=""
        top={<DiskMeter used={limits.usedBytes} limitGb={limits.limits.workDiskGb} />}
        value={limits.limits.workDiskGb}
        min={1}
        max={2000}
        onChange={(workDiskGb) => {
          setError(null);
          api
            .spectersSetLimits({ workDiskGb })
            .then(setLimits)
            .catch((err) => setError(toBackendError(err).message));
        }}
      />
      {error && <ErrorNote>{error}</ErrorNote>}
    </Field>
  );
}

export function ServerTab({ serve, onChooseModel }: { serve: ServeState; onChooseModel: () => void }) {
  const talk = useTalkActivity();
  const L = t.chat.settings.server;
  const { status } = serve;
  const keyPages = usePaged(status?.keys ?? [], LIST_PAGE);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [personError, setPersonError] = useState<string | null>(null);
  const [keysError, setKeysError] = useState<string | null>(null);
  const [port, setPort] = useState(String(status?.config.port ?? DEFAULT_PORT));
  const [name, setName] = useState("");
  const [newPerson, setNewPerson] = useState<PersonRecord | null>(null);
  const [validity, setValidity] = useState<Validity | "keep">(DEFAULT_VALIDITY);
  const [rate, setRate] = useState("");
  const [creating, setCreating] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<ServeKey | null>(null);
  const [usage, setUsage] = useState<UsageKind>("mcp");
  const [snippet, setSnippet] = useState<OpenAiSnippet>("curl");
  const [client, setClient] = useState<McpClient>("claudeCode");

  const savedPort = status?.config.port ?? DEFAULT_PORT;
  useEffect(() => setPort(String(savedPort)), [savedPort]);

  const parsedPort = Number(port);
  const portValid = /^\d+$/.test(port.trim()) && parsedPort >= 1024 && parsedPort <= 65535;
  const portChanged = portValid && parsedPort !== savedPort;
  const base = status?.address ?? `http://127.0.0.1:${savedPort}/v1`;
  const mcpUrl = status?.mcpAddress ?? `http://127.0.0.1:${savedPort}/mcp`;
  const serverName = slug(status?.persona ?? null);
  const code = useMemo(
    () => (usage === "openai" ? openAiSnippet(snippet, base, L.keyPlaceholder, L.examplePrompt) : mcpSnippet(client, serverName, mcpUrl, L.keyPlaceholder, status?.executable ?? "blackshard")),
    [usage, snippet, client, base, mcpUrl, serverName, status?.executable, L],
  );

  async function apply(next: Partial<ServeStatus["config"]>) {
    if (!status) return;
    setBusy(true);
    setError(null);
    try {
      await serve.configure({ ...status.config, ...next });
    } catch (err) {
      setError(toBackendError(err).message);
    } finally {
      setBusy(false);
    }
  }

  async function create(e: FormEvent) {
    e.preventDefault();
    const rateLimit = parseRate(rate);
    if (!name.trim() || creating || rateLimit === undefined) return;
    setCreating(true);
    setCreateError(null);
    setPersonError(null);
    try {
      const created = await serve.createKey(name, { rateLimit, expiresAt: expiresAt(validity, null) });
      setSecret(created.secret);
      setName("");
      setRate("");
      setValidity(DEFAULT_VALIDITY);
      setNewPerson(null);
      if (newPerson) {
        try {
          await serve.setPerson(created.key.id, newPerson.id);
        } catch (err) {
          setPersonError(L.keyMadePersonFailed(toBackendError(err).message));
        }
      }
    } catch (err) {
      setCreateError(toBackendError(err).message);
    } finally {
      setCreating(false);
    }
  }

  async function save(item: ServeKey, limits: ServeKeyLimits, personId: string | null) {
    await serve.updateKey(item.id, limits);
    if (personId !== item.personId) await serve.setPerson(item.id, personId);
  }

  async function revoke(item: ServeKey) {
    setRevoking(null);
    setKeysError(null);
    try {
      await serve.revokeKey(item.id);
    } catch (err) {
      setKeysError(toBackendError(err).message);
    }
  }

  if (!status) {
    return serve.error ? (
      <LoadNotice title={t.ui.loadError.section} detail={serve.error} />
    ) : (
      <Delayed>
        <PanelSkeleton lines={4} />
      </Delayed>
    );
  }

  const { config } = status;
  const enabled = config.enabled;
  const { tone, label } = stateOf(status);
  const apiBlocked = enabled && config.openai && status.blocker !== null;
  const serviceOn = usage === "openai" ? config.openai : config.mcp;

  return (
    <div className="space-y-7">
      <div className="space-y-1.5">
        <p className="text-[12.5px] leading-5 text-muted-foreground">{L.intro}</p>
        <p className="text-[12.5px] leading-5 text-muted-foreground">{L.subscriptionTerms}</p>
      </div>

      <section className="space-y-3 rounded-xl bg-background/40 p-4 ring-1 ring-inset ring-border/60">
        <div className="flex items-start gap-3 max-md:flex-col-reverse max-md:gap-2">
          <Toggle checked={enabled} onChange={(next) => void apply({ enabled: next })} disabled={busy} label={L.enable} description={L.enableHint} className="min-w-0 flex-1" />
          <span
            className={cn(
              "mt-0.5 inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-medium ring-1 ring-inset max-md:mt-0 max-md:self-end",
              tone === "ok" && "bg-success/10 text-success ring-success/30",
              tone === "blocked" && "bg-warning/10 text-warning ring-warning/30",
              tone === "error" && "bg-destructive/10 text-destructive ring-destructive/30",
              (tone === "off" || tone === "starting") && "bg-foreground/[0.04] text-muted-foreground ring-border/70",
            )}
          >
            {busy ? <Loader2 className="size-3 animate-spin" /> : <span className={cn("size-1.5 rounded-full", tone === "ok" ? "bg-success" : tone === "blocked" ? "bg-warning" : tone === "error" ? "bg-destructive" : "bg-muted-foreground/60")} />}
            {label}
          </span>
        </div>
        {enabled && status.running && (status.address || status.mcpAddress) && (
          <div className="space-y-1.5">
            {status.address && <ValueRow label={L.address} value={status.address} />}
            {status.mcpAddress && <ValueRow label={L.mcpAddress} value={status.mcpAddress} />}
            {status.lanAddress && <ValueRow label={L.lanAddress} value={status.lanAddress} />}
            {status.lanMcpAddress && <ValueRow label={L.lanMcpAddress} value={status.lanMcpAddress} />}
          </div>
        )}
        {status.error && <ErrorNote>{status.error}</ErrorNote>}
      </section>

      <Field title={L.services}>
        <div className="divide-y divide-border/60 rounded-xl bg-background/40 ring-1 ring-inset ring-border/60">
          <div className="space-y-3 p-4">
            <Toggle checked={config.openai} onChange={(openai) => void apply({ openai })} disabled={busy} label={L.openai} description={L.openaiHint} />
            {config.openai && enabled && status.running && <ValueRow label={L.model} value={status.model} />}
            {apiBlocked && status.blocker && (
              <div className="flex items-start gap-3 rounded-lg bg-warning/[0.07] px-3 py-2.5 ring-1 ring-inset ring-warning/25">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
                <p className="min-w-0 flex-1 text-[12.5px] leading-5 text-foreground/85">{L.blockers[status.blocker]}</p>
                {status.blocker !== "signed_out" && (
                  <Button type="button" size="sm" variant="outline" className="h-8 shrink-0" onClick={onChooseModel}>
                    {L.chooseModel}
                  </Button>
                )}
              </div>
            )}
          </div>
          <div className="space-y-3 p-4">
            <Toggle checked={config.mcp} onChange={(mcp) => void apply({ mcp })} disabled={busy} label={L.mcp} description={L.mcpHint} />
            {config.mcp && (
              <div className="space-y-2">
                <p className="text-[12px] font-medium text-foreground/85">{L.mcpMode}</p>
                <div className="grid min-w-0 grid-cols-1 gap-2" role="listbox" aria-label={L.mcpMode}>
                  {(["persona", "narrator"] as ServeMcpMode[]).map((mode) => (
                    <Choice key={mode} selected={config.mcpMode === mode} onSelect={() => config.mcpMode !== mode && void apply({ mcpMode: mode })} title={L.mcpModes[mode].title} note={L.mcpModes[mode].note} />
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </Field>

      <Field title={L.network}>
        <div className="space-y-2.5 rounded-xl bg-background/40 p-4 ring-1 ring-inset ring-border/60">
          <form
            className="space-y-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              if (portChanged) void apply({ port: parsedPort });
            }}
          >
            <label htmlFor="serve-port" className="block text-[13px] font-medium text-foreground">
              {L.port}
            </label>
            <div className="flex items-center gap-2">
              <Input id="serve-port" inputMode="numeric" value={port} onChange={(e) => setPort(e.target.value)} disabled={busy} aria-invalid={port.trim() !== "" && !portValid} className="h-9 w-[140px] tabular-nums" aria-describedby="serve-port-hint" />
              <Button type="submit" variant="outline" size="sm" className="h-9" disabled={busy || !portChanged}>
                {L.applyPort}
              </Button>
            </div>
            <p id="serve-port-hint" className="text-[12px] text-muted-foreground">
              {L.portHint}
            </p>
          </form>
          <div className="border-t border-border/60 pt-3">
            <Toggle checked={config.lan} onChange={(lan) => void apply({ lan })} disabled={busy} label={L.lan} description={L.lanHint} />
          </div>
        </div>
      </Field>

      <Field title={L.keys} description={L.keysHint}>
        <div className="space-y-3">
          <form onSubmit={(e) => void create(e)} className="space-y-3 rounded-xl bg-background/40 p-4 ring-1 ring-inset ring-border/60">
            <label className="block space-y-1" htmlFor="serve-key-name">
              <span className="block text-[12px] font-medium text-foreground/85">{L.keyName}</span>
              <Input id="serve-key-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder={L.keyNamePlaceholder} className="h-9" disabled={creating} />
            </label>
            <LimitFields validity={validity} onValidity={setValidity} rate={rate} onRate={setRate} keep={false} disabled={creating} idPrefix="serve-new" />
            <div className="space-y-1">
              <span className="block text-[12px] font-medium text-foreground/85">{L.keyPerson}</span>
              <PersonCombobox value={newPerson} onChange={setNewPerson} label={L.keyPerson} placeholder={L.keyPersonNone} noneLabel={L.keyPersonNone} noneIcon={<UserX />} disabled={creating} className="w-full" />
              <p className="text-[12px] leading-5 text-muted-foreground">{L.keyPersonHint}</p>
            </div>
            {createError && <ErrorNote>{createError}</ErrorNote>}
            <div className="flex justify-end">
              <Button type="submit" size="sm" className="h-9" disabled={!name.trim() || creating || parseRate(rate) === undefined}>
                {creating ? <Loader2 className="animate-spin" /> : <KeyRound />} {L.createKey}
              </Button>
            </div>
          </form>
          {secret && (
            <div className="space-y-2.5 rounded-xl bg-brand-violet/[0.08] p-3.5 ring-1 ring-inset ring-brand-violet/35" role="status">
              <div>
                <p className="text-[13px] font-semibold text-foreground">{L.newKeyTitle}</p>
                <p className="text-[12px] text-muted-foreground">{L.newKeyHint}</p>
              </div>
              <div className="flex items-center gap-2 rounded-lg bg-background/70 py-1.5 pr-1.5 pl-3 ring-1 ring-inset ring-border/70">
                <code className="min-w-0 flex-1 font-mono text-[12.5px] break-all text-foreground select-all">{secret}</code>
                <CopyButton text={secret} />
              </div>
              {personError && <ErrorNote>{personError}</ErrorNote>}
              <div className="flex justify-end">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8"
                  onClick={() => {
                    setSecret(null);
                    setPersonError(null);
                  }}
                >
                  {L.done}
                </Button>
              </div>
            </div>
          )}
          {status.keys.length === 0 ? (
            <p className="rounded-xl bg-background/40 px-3.5 py-3 text-[12.5px] text-muted-foreground ring-1 ring-inset ring-border/60">{L.noKeys}</p>
          ) : (
            <div className="overflow-hidden rounded-xl bg-background/40 ring-1 ring-inset ring-border/60">
              <ul className="divide-y divide-border/60">
                {keyPages.visible.map((item) => (
                  <KeyRow key={item.id} item={item} onRevoke={() => setRevoking(item)} onSave={(limits, personId) => save(item, limits, personId)} onForgetSpeaker={() => serve.forgetSpeaker(item.id)} onKeep={(keep) => serve.setKeep(item.id, keep)} />
                ))}
              </ul>
              <ListFooter count={status.keys.length} page={keyPages.page} pageCount={keyPages.pageCount} onPageChange={keyPages.setPage} />
            </div>
          )}
          {keysError && <ErrorNote>{keysError}</ErrorNote>}
        </div>
      </Field>

      <Field title={L.activity} description={L.activityHint}>
        <div className="space-y-2.5">
          <ActivityGroup title={L.apiActivity}>
            <StatTile label={L.requestsLabel} value={formatInteger(status.requests)} sub={L.thisSession} />
            <StatTile label={L.nowLabel} value={status.active > 0 ? L.activeRequests(status.active) : L.idle} live={status.active > 0} />
            <StatTile label={L.lastLabel} value={status.lastRequestAt ? formatRelative(status.lastRequestAt) : L.never} muted={!status.lastRequestAt} />
          </ActivityGroup>
          <IncomingActivity activity={talk.activity} />
        </div>
      </Field>

      <Field title={L.usage} description={usage === "openai" ? L.usageHint : L.mcpUsageHint(status.persona ?? "BlackShard")}>
        <div className="space-y-2">
          <Segmented options={(["mcp", "openai"] as UsageKind[]).map((v) => ({ value: v, label: L.usageKinds[v] }))} value={usage} onChange={setUsage} label={L.usage} />
          <div className="overflow-hidden rounded-xl bg-background/60 ring-1 ring-inset ring-border/60">
            <div className="border-b border-border/60 px-2 py-1.5">
              {usage === "openai" ? (
                <Segmented options={OPENAI_SNIPPETS.map((v) => ({ value: v, label: SNIPPET_LABEL[v] }))} value={snippet} onChange={setSnippet} label={L.usageKinds.openai} />
              ) : (
                <Segmented options={MCP_CLIENTS.map((v) => ({ value: v, label: L.mcpClients[v].label }))} value={client} onChange={setClient} label={L.usageKinds.mcp} />
              )}
            </div>
            <div className="flex items-start gap-3 border-b border-border/60 py-1.5 pr-1.5 pl-3.5">
              <p className="min-w-0 flex-1 py-1 text-[12px] leading-5 text-muted-foreground">{usage === "openai" ? L.openaiClients[snippet] : L.mcpClients[client].hint}</p>
              <CopyButton text={code} />
            </div>
            <Code code={code} lang={SNIPPET_LANG[usage === "openai" ? snippet : client]} />
          </div>
          {!serviceOn && <p className="text-[12px] text-warning">{L.serviceOff[usage]}</p>}
        </div>
      </Field>

      <IncomingSection activity={talk.activity} onLimits={(limits) => talk.setActivity((a) => (a ? { ...a, limits } : a))} />

      <SpecterWork />

      {error && <ErrorNote>{error}</ErrorNote>}

      <ConfirmDeleteDialog
        open={revoking !== null}
        title={L.revokeTitle}
        body={revoking ? L.revokeBody(revoking.name) : ""}
        cancelLabel={t.common.cancel}
        confirmLabel={L.revoke}
        onCancel={() => setRevoking(null)}
        onConfirm={() => revoking && void revoke(revoking)}
      />
    </div>
  );
}
