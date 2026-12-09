import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Check, Cloud, ExternalLink, Loader2, Server, X } from "lucide-react";

import { t } from "@/i18n";
import { toBackendError, type ApiConnection, type ApiProviderInfo } from "@/lib/api";
import { providerLabel, type ApiConnections } from "@/lib/use-connections";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { WEB_ONLY } from "@/components/chat/links";
import { LinkFailed, useOpenLink } from "@/components/chat/use-open-link";
import { BackButton, ErrorNote, Monogram } from "@/components/chat/shared";

export function useReveal<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, []);
  return ref;
}

export function ConnectionForm({ provider, existing, apis, onDone, onBack }: { provider: ApiProviderInfo; existing: ApiConnection | null; apis: ApiConnections; onDone: (message: string, warning?: boolean) => void; onBack: () => void }) {
  const L = t.chat.connections;
  const link = useOpenLink();
  const label = providerLabel(provider.kind, provider.label);
  const reveal = useReveal<HTMLFormElement>();
  const [key, setKey] = useState("");
  const [url, setUrl] = useState(existing?.baseUrl ?? provider.defaultUrl ?? "");
  const [busy, setBusy] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const needsKey = provider.auth === "key";
  const allowsKey = provider.auth !== "url";
  const needsUrl = provider.auth !== "key";
  const canSave = (!needsKey || key.trim().length > 0 || Boolean(existing?.hasKey)) && (!needsUrl || url.trim().length > 0);

  async function clearKey() {
    setClearing(true);
    setError(null);
    try {
      await apis.clearKey(provider.kind);
      if (alive.current) onDone(L.keyRemoved(label));
    } catch (err) {
      if (!alive.current) return;
      setError(toBackendError(err).message);
      setClearing(false);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!canSave || busy) return;
    setBusy(true);
    setError(null);
    try {
      await apis.save(provider.kind, key.trim() || null, needsUrl ? url.trim() : null);
      setKey("");
      const models = await apis.loadModels(true);
      const count = models?.filter((m) => m.provider === provider.kind).length ?? 0;
      if (alive.current) onDone(models === null ? L.savedNoModels(label) : count > 0 ? L.connectedModels(label, count) : L.savedEmpty(label), models === null || count === 0);
    } catch (err) {
      if (!alive.current) return;
      setError(toBackendError(err).message);
      setBusy(false);
    }
  }

  return (
    <form ref={reveal} onSubmit={submit} className="scroll-mb-4 space-y-4 rounded-xl bg-background/40 p-4 ring-1 ring-inset ring-border/60">
      <div className="flex items-center gap-3">
        <BackButton onClick={onBack} disabled={busy} label={t.common.back} />
        <Monogram label={label} seed={provider.kind} />
        <div className="min-w-0">
          <h4 className="truncate text-[14px] font-semibold text-foreground">{existing ? L.editTitle(label) : L.connectTitle(label)}</h4>
          <p className="text-[12px] text-muted-foreground">{provider.local ? L.localHint : L.keyHint}</p>
        </div>
      </div>

      {needsUrl && (
        <div className="space-y-1.5">
          <label htmlFor="api-url" className="block text-[12.5px] font-medium text-muted-foreground">
            {L.serverUrl}
          </label>
          <Input id="api-url" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder={provider.defaultUrl ?? "http://localhost:8000"} spellCheck={false} autoComplete="off" disabled={busy} className="font-mono text-[13px]" />
        </div>
      )}
      {allowsKey && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="api-key" className="block text-[12.5px] font-medium text-muted-foreground">
              {needsKey ? L.apiKey : L.apiKeyOptional}
            </label>
            {provider.keyUrl && (
              <span className="flex items-center gap-2">
                <LinkFailed show={link.failed !== null} />
                <button type="button" onClick={() => link.open(provider.keyUrl, WEB_ONLY)} className="flex cursor-pointer items-center gap-1 rounded-sm text-[12px] text-brand-lavender outline-none hover:underline focus-visible:underline">
                  {L.getKey} <ExternalLink className="size-3" />
                </button>
              </span>
            )}
          </div>
          <PasswordInput id="api-key" value={key} onChange={(e) => setKey(e.target.value)} placeholder={existing?.hasKey ? L.storedKey(existing.keyHint ?? "••••") : L.pasteKey} disabled={busy || clearing} autoComplete="off" spellCheck={false} className="font-mono text-[13px]" />
          {existing?.hasKey && provider.auth === "urlkey" && (
            <button type="button" onClick={() => void clearKey()} disabled={busy || clearing} className="cursor-pointer rounded-sm text-[12px] text-muted-foreground outline-none hover:text-destructive focus-visible:text-destructive disabled:cursor-not-allowed disabled:opacity-50">
              {clearing ? L.removing : L.removeStoredKey}
            </button>
          )}
        </div>
      )}

      {error && <ErrorNote>{error}</ErrorNote>}

      <div className="flex items-center justify-between gap-3 border-t border-border/60 pt-3.5">
        <p className="min-w-0 text-[11.5px] text-muted-foreground">{L.saveHint}</p>
        <Button type="submit" size="sm" disabled={!canSave || busy || clearing} className="shrink-0">
          {busy ? <Loader2 className="animate-spin" /> : <Check />} {busy ? L.connecting : L.saveAndTest}
        </Button>
      </div>
    </form>
  );
}

export function ProviderPicker({ providers, taken, onPick, onCancel }: { providers: ApiProviderInfo[]; taken: Set<string>; onPick: (p: ApiProviderInfo) => void; onCancel: () => void }) {
  const L = t.chat.connections;
  const ref = useReveal<HTMLDivElement>();
  const groups = useMemo(
    () => [
      { key: "cloud", title: L.cloud, icon: Cloud, items: providers.filter((p) => !p.local) },
      { key: "local", title: L.selfHosted, icon: Server, items: providers.filter((p) => p.local) },
    ],
    [providers, L],
  );
  return (
    <div ref={ref} className="scroll-mb-4 space-y-4 rounded-xl bg-background/40 p-4 ring-1 ring-inset ring-border/60">
      <div className="flex items-center justify-between gap-3">
        <h4 className="text-[14px] font-semibold text-foreground">{L.pickProvider}</h4>
        <Button variant="ghost" size="sm" onClick={onCancel}>
          <X /> {t.common.cancel}
        </Button>
      </div>
      {providers.length === 0 && (
        <p className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" /> {L.loading}
        </p>
      )}
      {groups
        .filter((g) => g.items.length > 0)
        .map((g) => {
          const Icon = g.icon;
          return (
            <div key={g.key} className="space-y-2">
              <p className="flex items-center gap-1.5 text-[12px] font-medium text-muted-foreground">
                <Icon className="size-3.5" /> {g.title}
              </p>
              <div className="grid grid-cols-2 gap-2">
                {g.items.map((p) => {
                  const name = providerLabel(p.kind, p.label);
                  return (
                    <button
                      key={p.kind}
                      type="button"
                      onClick={() => onPick(p)}
                      title={name}
                      className="flex min-w-0 cursor-pointer items-center gap-2.5 rounded-lg bg-background/50 px-2.5 py-2 text-left ring-1 ring-inset ring-border/60 outline-none transition-colors hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Monogram label={name} seed={p.kind} className="size-7 rounded-lg text-[11px]" />
                      <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-foreground/90">{name}</span>
                      {taken.has(p.kind) && <Check className="size-3.5 shrink-0 text-success" />}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
    </div>
  );
}
