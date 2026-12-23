import { memo, useEffect, useState, type ReactNode } from "react";
import { AlertCircle, Bot, FileText, MessageSquareOff, PencilLine, RotateCcw } from "lucide-react";

import type { MessageView } from "../protocol";
import { Button } from "../ui/button";
import { CopyButton, IconButton } from "../ui/chat/controls";
import { Markdown } from "../ui/chat/markdown";
import { ShardAvatar } from "../ui/icons";
import { cn } from "../ui/utils";
import { size } from "./controller";
import { useController, usePanel, useTr } from "./hooks";
import { say, when } from "./strings";

function Clock({ at }: { at: number }) {
  const c = useController();
  const lang = usePanel((p) => p.ui.lang);
  return (
    <time dateTime={new Date(at).toISOString()} className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
      {when(lang, at, c.now())}
    </time>
  );
}

function Countdown({ at }: { at: number }) {
  const c = useController();
  const tr = useTr();
  const left = () => Math.max(0, Math.ceil((at - c.now()) / 1000));
  const [n, setN] = useState(left);
  useEffect(() => {
    const id = setInterval(() => setN(left()), 1000);
    return () => clearInterval(id);
  });
  return (
    <span data-countdown className="tabular-nums">
      {tr("retryIn", { n })}
    </span>
  );
}

function Thinking() {
  const tr = useTr();
  return (
    <div className="flex items-center gap-2 py-1 text-[12.5px] text-muted-foreground" role="status" aria-label={tr("answering")}>
      <span className="flex gap-1" aria-hidden="true">
        {[0, 1, 2].map((d) => (
          <span key={d} className="size-1.5 animate-bounce rounded-full bg-brand-cyan/80" style={{ animationDelay: `${d * 140}ms` }} />
        ))}
      </span>
      {tr("thinking")}
    </div>
  );
}

function Sent({ m }: { m: MessageView }) {
  if (!m.attachments.length) return null;
  return (
    <ul className="flex max-w-[85%] flex-wrap justify-end gap-2">
      {m.attachments.map((a) => (
        <li key={a.attachment_id} className="flex max-w-[240px] items-center gap-2 rounded-xl bg-background/60 py-1.5 pr-2.5 pl-1.5 ring-1 ring-inset ring-border/70">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-violet/12 text-brand-lavender">
            <FileText className="size-4" />
          </span>
          <span className="min-w-0">
            <span data-chip-name className="block truncate text-[12.5px] text-foreground/90">{a.name}</span>
            <span className="block text-[11px] text-muted-foreground">{size(a.size)}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

function ErrorNote({ m, last }: { m: MessageView; last: boolean }) {
  const c = useController();
  const tr = useTr();
  const lang = usePanel((p) => p.ui.lang);
  const e = m.error!;
  if (e.next_try_at !== null) {
    return (
      <div data-error="waiting" className="flex flex-wrap items-center gap-x-2 gap-y-1 py-1 text-[12.5px] text-warning" role="status">
        <RotateCcw className="size-3.5 shrink-0 animate-spin [animation-direction:reverse] [animation-duration:2s]" aria-hidden="true" />
        <span>{say(lang, e.error)}</span>
        <Countdown at={e.next_try_at} />
        {e.detail && <span className="basis-full pl-5 text-muted-foreground">{e.detail}</span>}
      </div>
    );
  }
  if (m.status !== "error") {
    return (
      <div data-error="soft" className="flex items-start gap-2 rounded-xl bg-accent/40 px-3.5 py-2.5 text-[12.5px] text-muted-foreground ring-1 ring-inset ring-border/60">
        <MessageSquareOff className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        <span className="min-w-0">
          {say(lang, e.error)}
          {e.detail && <span className="block text-muted-foreground/80">{e.detail}</span>}
        </span>
      </div>
    );
  }
  return (
    <div data-error="error" className="space-y-2.5 rounded-xl bg-destructive/[0.06] px-3.5 py-3 text-[12.5px] text-destructive ring-1 ring-inset ring-destructive/25" role="alert">
      <p className="flex items-start gap-2 whitespace-pre-line [overflow-wrap:anywhere]">
        <AlertCircle className="mt-0.5 size-4 shrink-0" />
        <span className="min-w-0">
          {say(lang, e.error)}
          {e.detail && <span data-detail className="mt-0.5 block text-destructive/80">{e.detail}</span>}
        </span>
      </p>
      {e.retry && (
        <div className="flex flex-wrap gap-2 pl-6">
          <Button size="sm" variant="outline" onClick={() => void c.retry(m.message_id)} className={cn(!last && "opacity-90")}>
            <RotateCcw /> {tr("retry")}
          </Button>
        </div>
      )}
    </div>
  );
}

function fullTime(lang: string, at: number): string {
  return new Date(at).toLocaleString(lang === "tr" ? "tr-TR" : "en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

function Actions({ children, shown, className }: { children: ReactNode; shown: boolean; className?: string }) {
  const tr = useTr();
  return (
    <div role="group" aria-label={tr("messageActions")} className={cn("flex items-center gap-0.5 transition-opacity duration-150", shown ? "opacity-100" : "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100", className)}>
      {children}
    </div>
  );
}

function PersonMessage({ m, head, tail }: { m: MessageView; head: boolean; tail: boolean }) {
  const c = useController();
  const tr = useTr();
  const lang = usePanel((p) => p.ui.lang);
  return (
    <div className="group flex flex-col items-end gap-1.5">
      <Sent m={m} />
      {m.text && (
        <div className="flex max-w-[85%] items-end justify-end gap-1">
          <Actions shown={false} className="mb-0.5 shrink-0">
            <IconButton label={tr("reuse")} onClick={() => c.reuse(m.text)}>
              <PencilLine className="size-3.5" />
            </IconButton>
            <CopyButton text={m.text} />
          </Actions>
          <div
            data-body
            title={fullTime(lang, m.created_at)}
            className={cn(
              "min-w-0 rounded-2xl rounded-br-md bg-gradient-to-br from-brand-violet/[0.22] to-brand-violet/[0.1] px-4 py-2.5 text-[14.5px] leading-[1.65] whitespace-pre-wrap text-foreground shadow-[0_8px_24px_-18px_var(--brand-violet)] ring-1 ring-inset ring-brand-violet/25 [overflow-wrap:anywhere]",
              !head && "rounded-tr-md",
            )}
            data-selectable
          >
            {m.text}
          </div>
        </div>
      )}
      {(tail || m.status === "queued") && (
        <div className="flex items-center gap-1.5 pr-1">
          {m.status === "queued" && (
            <span data-badge className="rounded-md bg-brand-cyan/10 px-1.5 py-px text-[10.5px] font-medium text-brand-cyan ring-1 ring-inset ring-brand-cyan/25">
              {tr("queued")}
            </span>
          )}
          {tail && <Clock at={m.created_at} />}
        </div>
      )}
    </div>
  );
}

function RobotsLine({ m }: { m: MessageView }) {
  const tr = useTr();
  return (
    <p data-robots className="flex items-center justify-center gap-2 py-1 text-[12px] text-muted-foreground">
      <Bot className="size-3.5 shrink-0" aria-hidden="true" />
      <span>{tr("robotsReported")}</span>
      <Clock at={m.created_at} />
    </p>
  );
}

function AgentMessage({ m, streaming, name, head, tail }: { m: MessageView; streaming: boolean; name: string; head: boolean; tail: boolean }) {
  const tr = useTr();
  const lang = usePanel((p) => p.ui.lang);
  const silent = m.status === "silent";
  const live = m.status === "streaming";
  return (
    <div className="group relative">
      {head && (
        <div className="mb-1.5 flex items-center gap-2">
          <ShardAvatar seed="engram-world" initial={name.slice(0, 1).toLocaleUpperCase()} className="size-6 rounded-full text-[10.5px]" />
          <span className="min-w-0 truncate text-[13px] font-semibold text-foreground/90">{name}</span>
          <span title={fullTime(lang, m.created_at)}>
            <Clock at={m.created_at} />
          </span>
          {m.status === "partial" && (
            <span data-badge className="shrink-0 rounded-md bg-accent px-1.5 py-px text-[10.5px] text-muted-foreground">
              {tr("partial")}
            </span>
          )}
        </div>
      )}
      <div className="space-y-3 pl-8" aria-busy={live || undefined}>
        {!head && m.status === "partial" && (
          <span data-badge className="inline-block rounded-md bg-accent px-1.5 py-px text-[10.5px] text-muted-foreground">
            {tr("partial")}
          </span>
        )}
        {silent ? (
          <p className="flex items-center gap-2 text-[13px] text-muted-foreground italic">
            <MessageSquareOff className="size-4 shrink-0" /> {tr("silent")}
          </p>
        ) : m.text ? (
          <div data-caret={streaming || undefined}>
            <Markdown text={m.text} files={m.files} className={cn(streaming && "stream-caret")} />
          </div>
        ) : live ? (
          <Thinking />
        ) : null}
        {m.error && <ErrorNote m={m} last />}
        {!live && m.text && (
          <Actions shown={tail && !silent} className={tail ? "-mt-1 -ml-1.5" : "absolute -top-3 right-0 z-10 rounded-lg bg-popover/95 p-0.5 shadow-[0_8px_20px_-10px_color-mix(in_oklab,var(--background)_95%,transparent)] ring-1 ring-inset ring-border/80 backdrop-blur-xl"}>
            <CopyButton text={m.text} />
          </Actions>
        )}
      </div>
    </div>
  );
}

export const MessageRow = memo(function MessageRow({ id, head = true, tail = true }: { id: number; head?: boolean; tail?: boolean }) {
  const m = usePanel((c) => c.message(id));
  const streaming = usePanel((c) => c.state.chat.answering?.message_id === id && c.message(id)?.status === "streaming");
  const name = usePanel((c) => c.state.world?.name || c.tr("agent"));
  if (!m) return null;
  return (
    <li data-id={id} data-status={m.status} data-role={m.role} data-head={head || undefined} className={cn("[contain-intrinsic-size:auto_96px] [content-visibility:auto]", head ? "pt-6 first:pt-0 [[data-day]+&]:pt-3" : "pt-1.5")}>
      {m.role === "person" ? (
        <PersonMessage m={m} head={head} tail={tail} />
      ) : m.role === "robots" ? (
        <RobotsLine m={m} />
      ) : (
        <AgentMessage m={m} streaming={streaming || m.status === "streaming"} name={name} head={head} tail={tail} />
      )}
    </li>
  );
});
