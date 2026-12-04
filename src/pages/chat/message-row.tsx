import { memo, useMemo } from "react";
import { AlertCircle, FileText, Link2, Loader2, Pause, RotateCcw, Settings2, Volume2 } from "lucide-react";

import { locale, t } from "@/i18n";
import { fileUrl, type ChatMessage, type Photo } from "@/lib/api";
import { formatInteger } from "@/lib/format";
import type { ToolLabel } from "@/lib/use-tools";
import { cn } from "@/lib/utils";
import type { SettingsTab } from "@/components/chat/settings/chat-settings-dialog";
import { Markdown } from "@/components/chat/markdown";
import { ResearchTrace } from "@/components/chat/trace/research-trace";
import { ShardAvatar } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { CopyButton, IconButton } from "./controls";
import { clock, errorAction, messageText, segment } from "./helpers";
import type { SpeechPhase } from "./use-speech";

export const UserMessage = memo(function UserMessage({ message }: { message: ChatMessage }) {
  const text = messageText(message);
  const attachments = message.content.attachments ?? [];
  return (
    <li className="group flex flex-col items-end gap-1.5">
      {attachments.length > 0 && (
        <div className="flex max-w-[80%] flex-wrap justify-end gap-2">
          {attachments.map((a) =>
            a.kind === "image" ? (
              <img key={a.id} src={fileUrl(a.path)} alt={a.name} loading="lazy" className="h-28 max-w-[220px] rounded-xl bg-background/60 object-cover ring-1 ring-inset ring-border/70" />
            ) : (
              <span key={a.id} className="flex max-w-[260px] items-center gap-2 rounded-xl bg-background/60 px-2.5 py-2 text-[12.5px] text-foreground/85 ring-1 ring-inset ring-border/70" title={a.name}>
                <FileText className="size-4 shrink-0 text-brand-lavender" />
                <span className="truncate">{a.name}</span>
              </span>
            ),
          )}
        </div>
      )}
      {text && (
        <div className="max-w-[80%] rounded-2xl rounded-br-md bg-gradient-to-br from-brand-violet/[0.2] to-brand-violet/[0.1] px-4 py-2.5 text-[14.5px] leading-[1.65] whitespace-pre-wrap text-foreground ring-1 ring-inset ring-brand-violet/25 [overflow-wrap:anywhere]">
          {text}
        </div>
      )}
      <div className="flex items-center gap-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
        <span className="text-[11px] text-muted-foreground tabular-nums">{clock(message.createdAt)}</span>
        {text && <CopyButton text={text} />}
      </div>
    </li>
  );
});

function Thinking() {
  return (
    <div className="flex items-center gap-2 py-1 text-[12.5px] text-muted-foreground" role="status">
      <span className="flex gap-1" aria-hidden="true">
        {[0, 1, 2].map((d) => (
          <span key={d} className="size-1.5 animate-bounce rounded-full bg-brand-cyan/80" style={{ animationDelay: `${d * 140}ms` }} />
        ))}
      </span>
      {t.chat.page.recalling}
    </div>
  );
}

export const AssistantMessage = memo(function AssistantMessage({
  message,
  isLast,
  canRegenerate,
  speech,
  canSpeak,
  profileId,
  name,
  initial,
  photos,
  labelFor,
  onRetry,
  onSpeak,
  onOpenSettings,
}: {
  message: ChatMessage;
  isLast: boolean;
  canRegenerate: boolean;
  speech: SpeechPhase | null;
  canSpeak: boolean;
  profileId: string;
  name: string;
  initial: string;
  photos: Map<string, Photo>;
  labelFor: (name: string) => ToolLabel | null;
  onRetry: (message: ChatMessage) => void;
  onSpeak: (message: ChatMessage) => void;
  onOpenSettings: (tab?: SettingsTab) => void;
}) {
  const P = t.chat.page;
  const segments = useMemo(() => segment(message.content.blocks ?? []), [message.content.blocks]);
  const text = useMemo(() => messageText(message), [message]);
  const streaming = message.status === "streaming";
  const speaking = speech !== null;
  const action = message.status === "error" && message.error ? errorAction(message.error) : null;

  return (
    <li className="group">
      <div className="mb-2 flex items-center gap-2">
        <ShardAvatar seed={profileId} initial={initial} className="size-6" />
        <span className="min-w-0 truncate text-[13px] font-semibold text-foreground/90">{name}</span>
        <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">{clock(message.createdAt)}</span>
        {message.status === "stopped" && <span className="shrink-0 rounded-md bg-accent px-1.5 py-px text-[10.5px] text-muted-foreground">{P.stopped}</span>}
      </div>
      <div className="space-y-3 pl-8" aria-busy={streaming || undefined}>
        {segments.map((seg, i) =>
          seg.kind === "tools" ? (
            <ResearchTrace key={`t${i}`} blocks={seg.blocks} photos={photos} live={streaming && i === segments.length - 1} labelFor={labelFor} />
          ) : (
            <Markdown key={`x${i}`} text={seg.text} />
          ),
        )}
        {streaming && segments.length === 0 && <Thinking />}
        {message.status === "error" && message.error && (
          <div className="space-y-2.5 rounded-xl bg-destructive/[0.06] px-3.5 py-3 text-[12.5px] text-destructive ring-1 ring-inset ring-destructive/25" role="alert">
            <p className="flex items-start gap-2 whitespace-pre-line [overflow-wrap:anywhere]">
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <span className="min-w-0">{message.error}</span>
            </p>
            {(action || isLast) && (
              <div className="flex flex-wrap gap-2 pl-6">
                {action === "connection" && (
                  <Button size="sm" variant="outline" onClick={() => onOpenSettings("connection")}>
                    <Link2 /> {P.fixConnection}
                  </Button>
                )}
                {action === "model" && (
                  <Button size="sm" variant="outline" onClick={() => onOpenSettings("model")}>
                    <Settings2 /> {P.changeModel}
                  </Button>
                )}
                {isLast && (
                  <Button size="sm" variant="outline" onClick={() => onRetry(message)} disabled={!canRegenerate}>
                    <RotateCcw /> {t.common.retry}
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
        {!streaming && (
          <div className={cn("-ml-1 flex items-center gap-0.5 transition-opacity", speaking || isLast ? "opacity-100" : "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100")}>
            {text && <CopyButton text={text} />}
            {isLast && message.status !== "error" && (
              <IconButton label={P.regenerate} onClick={() => onRetry(message)} disabled={!canRegenerate}>
                <RotateCcw className="size-3.5" />
              </IconButton>
            )}
            {canSpeak && text && (
              <IconButton label={speaking ? (speech === "play" ? P.stopSpeech : P.preparing) : P.listen} onClick={() => onSpeak(message)} active={speaking}>
                {speech === "play" ? <Pause className="size-3.5" /> : speaking ? <Loader2 className="size-3.5 animate-spin" /> : <Volume2 className="size-3.5" />}
              </IconButton>
            )}
            {message.usage && (
              <span className="ml-2 text-[11px] text-muted-foreground/80 tabular-nums" title={P.usage(formatInteger(message.usage.inputTokens), formatInteger(message.usage.outputTokens))}>
                {P.seconds((message.usage.durationMs / 1000).toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }))}
              </span>
            )}
          </div>
        )}
      </div>
    </li>
  );
});
