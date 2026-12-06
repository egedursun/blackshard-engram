import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, ArrowDown, Link2, Loader2, MessageSquarePlus, Settings2, X } from "lucide-react";

import { locale, t } from "@/i18n";
import { api, type ChatMessage, type ChatSession, type FaceClone, type FaceStatus, type Photo, type VoiceClone } from "@/lib/api";
import { formatRelative } from "@/lib/format";
import { PROVIDER_LABEL, sessionTitle, shortModelName, useChatConnections } from "@/lib/use-connections";
import { useTools } from "@/lib/use-tools";
import { useServe } from "@/lib/use-serve";
import { useSearchStatus } from "@/lib/use-search-status";
import { useEngrave } from "@/lib/use-engrave";
import { cn } from "@/lib/utils";
import { ChatSettingsDialog, type SettingsTab } from "@/components/chat/settings/chat-settings-dialog";
import { ConnectGuide } from "@/components/chat/connect-guide";
import { EngraveControl } from "@/components/chat/engrave-control";
import { Composer } from "@/components/chat/composer";
import { Toggle } from "@/components/chat/toggle";
import { SplitPage } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { SearchField } from "@/components/ui/search-field";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { EmptyState } from "./chat/empty-state";
import { hasSpokenText } from "./chat/helpers";
import { AssistantMessage, UserMessage } from "./chat/message-row";
import { SessionList } from "./chat/session-list";
import { TwinCard, type TwinTone } from "./chat/twin-card";
import { useChat } from "./chat/use-chat";
import { useChatSettings } from "./chat/use-chat-settings";
import { useSpeech } from "./chat/use-speech";
import { useStickToBottom } from "./chat/use-stick-to-bottom";

export function ChatPage({
  profileId,
  name,
  photos,
  voiceClone,
  faceClone,
  faceStatus,
}: {
  profileId: string;
  name: string;
  photos: Photo[];
  voiceClone: VoiceClone | null;
  faceClone: FaceClone | null;
  faceStatus: FaceStatus | null;
}) {
  const P = t.chat.page;
  const connections = useChatConnections();
  const tools = useTools();
  const serve = useServe();
  const search = useSearchStatus();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab | undefined>(undefined);
  const [canRecord, setCanRecord] = useState(false);
  const [query, setQuery] = useState("");
  const [deleting, setDeleting] = useState<ChatSession | null>(null);
  const autoSpeak = useRef<(m: ChatMessage) => void>(() => undefined);
  const pin = useRef<() => void>(() => undefined);

  const chat = useChat({ profileId, onTurnDone: (m) => autoSpeak.current(m), onReveal: () => pin.current() });
  const scroll = useStickToBottom(chat.running || chat.sending);
  pin.current = scroll.pin;
  const { settings, setSettings, settingsRef, codexNames, update } = useChatSettings({ codexConnected: connections.codex.connected, onError: chat.fail });
  const engrave = useEngrave({ onError: chat.fail });
  const faceReady = Boolean(faceClone && faceStatus?.ready);
  const voice = useSpeech({ faceReady, onAudio: chat.setAudioFile });
  const { speech, speak, stop: stopSpeech } = voice;

  autoSpeak.current = (m) => {
    if (m.status === "done" && voiceClone && settingsRef.current?.autoSpeak && hasSpokenText(m)) void speak(m);
  };

  useEffect(() => {
    let cancelled = false;
    api
      .modelStatus()
      .then((m) => !cancelled && setCanRecord(m.ready))
      .catch(() => !cancelled && setCanRecord(false));
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => stopSpeech(), [chat.activeId, stopSpeech]);

  const { retry } = chat;
  const regenerate = useCallback(
    (m: ChatMessage) => {
      stopSpeech();
      void retry(m);
    },
    [retry, stopSpeech],
  );

  const openSettings = useCallback((tab?: SettingsTab) => {
    setSettingsTab(tab);
    setSettingsOpen(true);
  }, []);

  const photoMap = useMemo(() => new Map(photos.map((p) => [p.id, p])), [photos]);
  const { messages, running, sending, streaming, activeId } = chat;
  const memoryReady = search.status?.phase === "ready";
  const provider = settings?.provider ?? "claude";
  const connected = connections.isConnected(provider);
  const activeSession = chat.sessions.find((s) => s.id === activeId) ?? null;
  const lastAssistantId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) if (messages[i].role === "assistant") return messages[i].id;
    return null;
  }, [messages]);
  const isRunning = useCallback((id: string) => streaming.has(id) || (id === activeId && running), [streaming, activeId, running]);

  const disabledReason = !connections.ready || !settings
    ? P.disabled.checking
    : !connections.anyConnected
      ? P.disabled.connectFirst
      : !connected
        ? P.providerNotConnected(PROVIDER_LABEL[provider])
        : provider === "api" && !settings.apiModel
          ? P.disabled.pickApiModel
          : !memoryReady
            ? P.disabled.memoryPreparing
            : null;
  const codexName = settings ? (codexNames[settings.codexModel] ?? (provider === "codex" && !settings.codexModel ? Object.values(codexNames)[0] : null)) : null;
  const modelChip = settings ? `${PROVIDER_LABEL[provider]} · ${shortModelName(provider, settings, connections.apis.models, codexName)}` : P.settingsChip;

  const initial = name.trim().charAt(0).toLocaleUpperCase(locale()) || "?";
  const preparing = speech !== null && speech.phase !== "play";
  const twinState: { label: string; tone: TwinTone } = !connected
    ? { label: P.twin.notConnected, tone: "muted" }
    : !memoryReady
      ? { label: P.twin.memoryPreparing, tone: "busy" }
      : speech?.phase === "play"
        ? { label: P.twin.speaking, tone: "live" }
        : speech
          ? { label: `${speech.phase === "face" ? P.twin.preparingFace : P.twin.preparingVoice}${voice.progress !== null ? ` · ${t.chat.percent(voice.progress)}` : ""}`, tone: "busy" }
          : running
            ? { label: P.twin.thinking, tone: "busy" }
            : { label: P.twin.ready, tone: "ready" };

  const showConnect = connections.ready && !connections.anyConnected;
  const fallback = connections.firstConnected;
  const notice = chat.error ?? voice.error;

  const aside = (
    <>
      <TwinCard
        profileId={profileId}
        name={name}
        initial={initial}
        faceClone={faceClone}
        driver={voice.driver}
        speaking={speech?.phase === "play"}
        state={twinState}
        progress={preparing ? voice.progress : null}
        sessionCount={chat.sessions.length}
        hasVoice={Boolean(voiceClone)}
      />
      <Button onClick={chat.newChat} className="w-full">
        <MessageSquarePlus /> {P.newChat}
      </Button>
      <SearchField value={query} onChange={setQuery} placeholder={P.searchChats} label={P.searchChats} />
      <SessionList sessions={chat.sessions} query={query} activeId={activeId} isRunning={isRunning} onSelect={chat.setActiveId} onRename={chat.rename} onSpeaker={(id, speaker) => void chat.setSpeaker(id, speaker)} onDelete={setDeleting} />
    </>
  );

  return (
    <>
      <SplitPage title={P.title} description={P.description(name)} aside={aside} framed>
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl bg-card/30 ring-1 ring-inset ring-border/70">
          <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border/60 px-5">
            <div className="min-w-0 flex-1">
              <p className="truncate text-[14px] font-semibold text-foreground">{activeSession ? sessionTitle(activeSession.title) : P.newChat}</p>
              <p className="truncate text-[11.5px] text-muted-foreground tabular-nums">
                {activeSession && activeSession.messageCount > 0 ? [P.messageCount(activeSession.messageCount), formatRelative(activeSession.updatedAt), activeSession.speaker].filter(Boolean).join(" · ") : P.noMessagesYet}
              </p>
            </div>
            {voiceClone && settings && <Toggle checked={settings.autoSpeak} onChange={(v) => void update({ autoSpeak: v })} label={P.autoSpeak} className="shrink-0 items-center whitespace-nowrap" />}
            <EngraveControl engrave={engrave} disabledReason={disabledReason} />
            <button
              type="button"
              onClick={() => openSettings(connected ? undefined : "connection")}
              className={cn(
                "flex h-8 max-w-[260px] min-w-0 shrink cursor-pointer items-center gap-2 rounded-lg px-2.5 text-[12.5px] ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                connected || !connections.ready ? "text-muted-foreground ring-border/80 hover:bg-accent/60 hover:text-foreground" : "bg-warning/[0.07] text-warning ring-warning/30 hover:bg-warning/[0.12]",
              )}
              title={`${P.settings} · ${modelChip}`}
              aria-label={`${P.settings} · ${modelChip}`}
            >
              <Settings2 className="size-4 shrink-0" />
              <span className="truncate">{modelChip}</span>
            </button>
          </header>

          <div ref={scroll.scrollRef} className="min-h-0 flex-1 overflow-y-auto scrollbar-thin">
            <div ref={scroll.contentRef} className="mx-auto w-full max-w-[760px] px-6 py-6">
              {showConnect ? (
                <ConnectGuide name={name} onConnect={() => openSettings("connection")} />
              ) : chat.loading && messages.length === 0 ? (
                <div className="flex justify-center py-24" role="status" aria-label={P.loading}>
                  <Loader2 className="size-5 animate-spin text-muted-foreground" />
                </div>
              ) : messages.length === 0 ? (
                <EmptyState
                  profileId={profileId}
                  name={name}
                  initial={initial}
                  memoryReady={memoryReady}
                  disabled={disabledReason !== null || sending}
                  speaker={activeSession?.speaker ?? null}
                  onSpeaker={(speaker) => chat.setSpeaker(activeId, speaker)}
                  onPick={(s) => void chat.send(s, [])}
                />
              ) : (
                <ol className="space-y-7">
                  {messages.map((m) =>
                    m.role === "user" ? (
                      <UserMessage key={m.id} message={m} />
                    ) : (
                      <AssistantMessage
                        key={m.id}
                        message={m}
                        isLast={m.id === lastAssistantId}
                        canRegenerate={!running && !sending}
                        speech={speech?.messageId === m.id ? speech.phase : null}
                        canSpeak={Boolean(voiceClone)}
                        profileId={profileId}
                        name={name}
                        initial={initial}
                        photos={photoMap}
                        labelFor={tools.labelFor}
                        onRetry={regenerate}
                        onSpeak={speak}
                        onOpenSettings={openSettings}
                      />
                    ),
                  )}
                </ol>
              )}
            </div>
          </div>

          <div className="relative shrink-0 border-t border-border/60 bg-background/20 px-6 pt-4 pb-5">
            {!scroll.atBottom && messages.length > 0 && (
              <button
                type="button"
                onClick={scroll.scrollToBottom}
                className="absolute -top-12 left-1/2 flex h-8 -translate-x-1/2 cursor-pointer items-center gap-1.5 rounded-full bg-popover px-3 text-[12px] whitespace-nowrap text-foreground/90 shadow-lg ring-1 ring-inset ring-border outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ArrowDown className="size-3.5" /> {P.scrollToBottom}
              </button>
            )}
            <div className="mx-auto w-full max-w-[760px] space-y-2">
              {connections.ready && connections.anyConnected && !connected && settings && (
                <div className="flex flex-wrap items-center gap-2 rounded-xl bg-warning/[0.07] px-3 py-2 text-[12.5px] ring-1 ring-inset ring-warning/25">
                  <Link2 className="size-4 shrink-0 text-warning" />
                  <span className="min-w-0 flex-1 text-warning">{P.providerNotConnected(PROVIDER_LABEL[provider])}.</span>
                  {fallback && fallback !== provider && (
                    <Button size="sm" variant="outline" onClick={() => void update({ provider: fallback })}>
                      {P.continueWith(PROVIDER_LABEL[fallback])}
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => openSettings("connection")}>
                    {P.connect}
                  </Button>
                </div>
              )}
              {notice && (
                <div className="flex items-start gap-2 rounded-xl bg-destructive/[0.07] px-3 py-2 text-[12.5px] text-destructive ring-1 ring-inset ring-destructive/25" role="alert">
                  <AlertCircle className="mt-0.5 size-4 shrink-0" />
                  <span className="min-w-0 flex-1 whitespace-pre-line [overflow-wrap:anywhere]">{notice}</span>
                  <button
                    type="button"
                    aria-label={t.common.close}
                    title={t.common.close}
                    className="-my-0.5 grid size-6 shrink-0 cursor-pointer place-items-center rounded-md outline-none transition-colors hover:bg-destructive/10 focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => {
                      chat.setError(null);
                      voice.clearError();
                    }}
                  >
                    <X className="size-3.5" />
                  </button>
                </div>
              )}
              <Composer
                sessionId={activeId}
                running={running}
                disabled={disabledReason !== null}
                disabledReason={disabledReason}
                canRecord={canRecord}
                onSend={chat.send}
                onStop={chat.stop}
                ensureSession={chat.ensureSession}
                documentsEnabled={tools.documentsEnabled}
                onOpenTools={() => openSettings("tools")}
              />
            </div>
          </div>
        </div>
      </SplitPage>

      <ChatSettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} settings={settings} onSaved={setSettings} connections={connections} tools={tools} serve={serve} initialTab={settingsTab} />

      <AlertDialog open={deleting !== null} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{P.deleteTitle}</AlertDialogTitle>
            <AlertDialogDescription>{P.deleteBody(deleting ? sessionTitle(deleting.title) : "")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.common.cancel}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (deleting) void chat.remove(deleting);
                setDeleting(null);
              }}
            >
              {t.common.delete}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
