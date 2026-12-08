import { useEffect, useState } from "react";
import { CheckCircle2, Copy, FolderOpen, Loader2, TriangleAlert } from "lucide-react";

import { t } from "@/i18n";
import { api, toBackendError, type AgentTrigger, type TriggerKind } from "@/lib/api";
import { todayIso } from "@/lib/format";
import { useServe } from "@/lib/use-serve";
import { useCopy } from "@/components/chat/use-copy";
import { cn } from "@/lib/utils";
import { ErrorNote } from "@/components/chat/shared";
import { Button } from "@/components/ui/button";
import { DateField } from "@/components/ui/date-field";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Textarea } from "@/components/ui/textarea";

const KINDS: TriggerKind[] = ["at", "cron", "webhook", "folder", "watch"];
const PRESETS = { weekdays: "0 9 * * 1-5", daily: "0 8 * * *", weekly: "0 10 * * 1", hourly: "0 * * * *" } as const;

function Field({ label, htmlFor, children, help }: { label: string; htmlFor?: string; children: React.ReactNode; help?: string }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-[12.5px] font-medium text-foreground/90">
        {label}
      </label>
      {children}
      {help && <p className="text-[11.5px] leading-5 text-muted-foreground">{help}</p>}
    </div>
  );
}

export function TriggerDialog({ open, onOpenChange, onCreated, editing = null }: { open: boolean; onOpenChange: (open: boolean) => void; onCreated: () => void; editing?: AgentTrigger | null }) {
  const L = t.automation.dialog;
  const K = t.automation.triggers;
  const [name, setName] = useState("");
  const [kind, setKind] = useState<TriggerKind>("cron");
  const [day, setDay] = useState(todayIso());
  const [time, setTime] = useState("09:00");
  const [cron, setCron] = useState<string>(PRESETS.weekdays);
  const [folder, setFolder] = useState<string | null>(null);
  const [source, setSource] = useState<"command" | "url">("command");
  const [command, setCommand] = useState("");
  const [url, setUrl] = useState("");
  const [prompt, setPrompt] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<AgentTrigger | null>(null);
  const serve = useServe();
  const [copied, copy] = useCopy();
  const serving = Boolean(serve.status?.running);
  const origin = (() => {
    const address = serve.status?.config.lan ? (serve.status?.lanAddress ?? serve.status?.address) : serve.status?.address;
    try {
      return address ? new URL(address).origin : null;
    } catch {
      return null;
    }
  })();

  useEffect(() => {
    if (!open) return;
    const at = editing?.spec.at?.replace("T", " ") ?? null;
    setName(editing?.name ?? "");
    setKind(editing?.kind ?? "cron");
    setDay(at ? at.slice(0, 10) : todayIso());
    setTime(at ? at.slice(11, 16) : "09:00");
    setCron(editing?.spec.cron ?? PRESETS.weekdays);
    setFolder(editing?.spec.folder ?? null);
    setSource(editing?.spec.url ? "url" : "command");
    setCommand(editing?.spec.command ?? "");
    setUrl(editing?.spec.url ?? "");
    setPrompt(editing?.prompt ?? "");
    setError(null);
    setCreated(null);
  }, [open, editing]);

  const watchReady = source === "command" ? command.trim() !== "" : /^wss?:\/\/\S+$/.test(url.trim());
  const ready = name.trim() && prompt.trim() && (kind !== "folder" || folder) && (kind !== "cron" || cron.trim()) && (kind !== "at" || (day && time)) && (kind !== "watch" || watchReady);

  const submit = async () => {
    if (!ready || saving) return;
    setSaving(true);
    try {
      const input = {
        name: name.trim(),
        kind,
        prompt: prompt.trim(),
        at: kind === "at" ? `${day} ${time}` : null,
        cron: kind === "cron" ? cron.trim() : null,
        folder: kind === "folder" ? folder : null,
        command: kind === "watch" && source === "command" ? command.trim() : null,
        url: kind === "watch" && source === "url" ? url.trim() : null,
      };
      if (editing) {
        await api.triggerUpdate(editing.id, input);
        onCreated();
        onOpenChange(false);
      } else {
        const made = await api.triggerCreate(input);
        onCreated();
        if (made.kind === "webhook") setCreated(made);
        else onOpenChange(false);
      }
    } catch (err) {
      setError(toBackendError(err).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(94vw,36rem)]">
        {created ? (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <CheckCircle2 className="size-5 text-success" /> {L.createdTitle}
              </DialogTitle>
              <DialogDescription>{L.createdDescription(created.name)}</DialogDescription>
            </DialogHeader>
            <DialogBody>
              {created.url ? (
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <p className="text-[12.5px] font-medium text-foreground/90">{L.webhookUrl}</p>
                    <div className="flex items-center gap-2">
                      <code className="min-w-0 flex-1 truncate rounded-md bg-background/70 px-2.5 py-2 font-mono text-[12px] text-foreground/90 ring-1 ring-inset ring-border/60">{created.url}</code>
                      <Button size="sm" variant="outline" onClick={() => copy(created.url!)}>
                        <Copy /> {copied ? t.common.copied : K.copyUrl}
                      </Button>
                    </div>
                    <p className="text-[11.5px] leading-5 text-muted-foreground">{L.webhookSecret}</p>
                  </div>
                  <div className="space-y-1.5">
                    <p className="text-[12.5px] font-medium text-foreground/90">{L.webhookTry}</p>
                    <pre className="overflow-x-auto rounded-md bg-background/70 px-3 py-2.5 font-mono text-[11.5px] leading-5 text-foreground/85 ring-1 ring-inset ring-border/60 scrollbar-thin">{`curl -X POST '${created.url}' \\\n  -H 'Content-Type: application/json' \\\n  -d '{"event": "${L.webhookSample}"}'`}</pre>
                  </div>
                </div>
              ) : (
                <p className="flex items-start gap-2 rounded-lg bg-warning/[0.07] px-3 py-2.5 text-[12px] leading-5 text-warning ring-1 ring-inset ring-warning/25">
                  <TriangleAlert className="mt-0.5 size-4 shrink-0" /> {L.webhookOff}
                </p>
              )}
            </DialogBody>
            <DialogFooter>
              <span />
              <Button onClick={() => onOpenChange(false)}>{L.done}</Button>
            </DialogFooter>
          </>
        ) : (
          <>
        <DialogHeader>
          <DialogTitle>{editing ? L.editTitle : L.title}</DialogTitle>
          <DialogDescription>{editing ? L.editDescription : L.description}</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <form
            id="trigger-form"
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <Field label={L.name} htmlFor="trigger-name">
              <Input id="trigger-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={L.namePlaceholder} maxLength={120} autoFocus />
            </Field>
            <Field label={L.kind} help={K.kindHints[kind]}>
              <Segmented value={kind} onChange={setKind} label={L.kind} options={KINDS.map((value) => ({ value, label: K.kinds[value] }))} />
            </Field>
            {kind === "at" && (
              <Field label={L.at}>
                <div className="flex items-center gap-2">
                  <DateField label={L.at} value={day} onChange={(v) => setDay(v ?? todayIso())} min={todayIso()} className="flex-1" />
                  <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} aria-label={L.at} className="w-32 tabular-nums" />
                </div>
              </Field>
            )}
            {kind === "cron" && (
              <Field label={L.cron} htmlFor="trigger-cron" help={L.cronHelp}>
                <Input id="trigger-cron" value={cron} onChange={(e) => setCron(e.target.value)} placeholder={L.cronPlaceholder} className="font-mono" spellCheck={false} />
                <div className="flex flex-wrap gap-1.5">
                  {(Object.keys(PRESETS) as (keyof typeof PRESETS)[]).map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setCron(PRESETS[key])}
                      className={cn("cursor-pointer rounded-full px-2.5 py-1 text-[11.5px] ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring", cron === PRESETS[key] ? "bg-brand-violet/15 text-brand-lavender ring-brand-violet/35" : "text-muted-foreground ring-border hover:bg-accent")}
                    >
                      {L.cronPresets[key]}
                    </button>
                  ))}
                </div>
              </Field>
            )}
            {kind === "folder" && (
              <Field label={L.folder}>
                <div className="flex items-center gap-2">
                  <code className="min-w-0 flex-1 truncate rounded-md bg-background/70 px-2.5 py-2 font-mono text-[12px] text-foreground/85 ring-1 ring-inset ring-border/60" title={folder ?? undefined}>
                    {folder ?? L.noFolder}
                  </code>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      void api
                        .pickFolder(folder ?? undefined)
                        .then((path) => path && setFolder(path))
                        .catch((err) => setError(toBackendError(err).message))
                    }
                  >
                    <FolderOpen /> {L.pickFolder}
                  </Button>
                </div>
              </Field>
            )}
            {kind === "watch" && (
              <Field label={L.watchSource} help={source === "command" ? L.commandHelp : L.urlHelp}>
                <Segmented value={source} onChange={setSource} label={L.watchSource} options={[{ value: "command", label: L.sources.command }, { value: "url", label: L.sources.url }]} />
                {source === "command" ? (
                  <Textarea value={command} onChange={(e) => setCommand(e.target.value)} placeholder={L.commandPlaceholder} rows={3} className="min-h-20 font-mono text-[12.5px]" spellCheck={false} aria-label={L.sources.command} />
                ) : (
                  <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="wss://…" className="font-mono" spellCheck={false} aria-label={L.sources.url} />
                )}
              </Field>
            )}
            {kind === "webhook" &&
              (editing?.url ? (
                <div className="flex items-center gap-2">
                  <code className="min-w-0 flex-1 truncate rounded-md bg-background/70 px-2.5 py-2 font-mono text-[12px] text-foreground/90 ring-1 ring-inset ring-border/60">{editing.url}</code>
                  <Button type="button" size="sm" variant="outline" onClick={() => copy(editing.url!)}>
                    <Copy /> {copied ? t.common.copied : K.copyUrl}
                  </Button>
                </div>
              ) : serving && origin ? (
                <p className="rounded-lg bg-background/50 px-3 py-2.5 text-[12px] leading-5 text-muted-foreground ring-1 ring-inset ring-border/50">
                  {L.webhookOn} <code className="font-mono text-[11.5px] text-foreground/85">{`${origin}/hooks/…`}</code>
                </p>
              ) : (
                <p className="flex items-start gap-2 rounded-lg bg-warning/[0.07] px-3 py-2.5 text-[12px] leading-5 text-warning ring-1 ring-inset ring-warning/25">
                  <TriangleAlert className="mt-0.5 size-4 shrink-0" /> {L.webhookOff}
                </p>
              ))}
            <Field label={L.prompt} htmlFor="trigger-prompt" help={L.promptHelp}>
              <Textarea id="trigger-prompt" value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder={L.promptPlaceholder} rows={4} />
            </Field>
            {error && <ErrorNote>{error}</ErrorNote>}
          </form>
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {L.cancel}
          </Button>
          <Button type="submit" form="trigger-form" disabled={!ready || saving}>
            {saving && <Loader2 className="animate-spin" />} {editing ? L.save : L.create}
          </Button>
        </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
