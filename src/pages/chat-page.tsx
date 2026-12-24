import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ReportButton } from "@/pages/chat/talk/report-dialog";
import { ArrowDown, History, Info, Library, Link2, MessageSquarePlus, MoreHorizontal, Settings2, UserPlus, Users, Volume2, VolumeOff } from "lucide-react";
import * as Menu from "@radix-ui/react-dropdown-menu";

import { t } from "@/i18n";
import { api, toBackendError, type ChatMessage, type ChatSession, type ChatTab, type TalkPerson, type FaceStatus, type Photo, type RewindMode, type RewindPreview, type ShellJob, type VoiceClone, type Prestige } from "@/lib/api";
import { formatRelative } from "@/lib/format";
import { PROVIDER_LABEL, sessionTitle, shortModelName, useChatConnections } from "@/lib/use-connections";
import { useTools } from "@/lib/use-tools";
import { useServe } from "@/lib/use-serve";
import { useSearchStatus } from "@/lib/use-search-status";
import { useEngrave } from "@/lib/use-engrave";
import { cn } from "@/lib/utils";
import { ChatSettingsDialog, type SettingsTab } from "@/components/chat/settings/chat-settings-dialog";
import { ChatMediaProvider } from "@/components/chat/chat-media";
import { ArtifactPanel } from "@/components/chat/artifacts/artifact-panel";
import { ApprovalBar, useApprovals } from "@/components/chat/approval-bar";
import { QuestionBar, useQuestions } from "@/components/chat/question-bar";
import { ComputerLive, useComputerFrame } from "@/components/chat/computer-live";
import { HelperDialog } from "@/components/chat/agent-run";
import { ActivityPanel, JobDialog, useBackground } from "@/components/chat/activity-panel";
import { useArtifactPanel } from "@/components/chat/artifacts/use-artifact-panel";
import { ConnectGuide } from "@/components/chat/connect-guide";
import { EngraveControl } from "@/components/chat/engrave-control";
import { Composer } from "@/components/chat/composer";
import { DetailBack, SplitPage } from "@/components/layout/page";
import { Tip } from "@/components/ui/tip";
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
import { ConnectionState, EmptyState } from "./chat/empty-state";
import { artifactActivity, hasSpokenText } from "./chat/helpers";
import { AssistantMessage, NoticeMessage, UserMessage } from "./chat/message-row";
import { SpecterChip } from "./chat/specter-chip";
import { useChatSpecters } from "@/lib/use-chat-specters";
import { MenuItem, SessionList } from "./chat/session-list";
import { useFloatingContainer } from "@/components/ui/floating-layer";
import { EmptyHint, WarningNote } from "@/components/chat/shared";
import { specterTitle } from "@/components/chat/collective/shared";
import { TwinCard, type TwinTone } from "./chat/twin-card";
import { useChat } from "./chat/use-chat";
import { useChatSettings } from "./chat/use-chat-settings";
import { useSpeech } from "./chat/use-speech";
import { useTalkStatus } from "@/lib/use-talk-status";
import { useProfilePhoto } from "@/lib/profile-photo";
import { useStickToBottom } from "./chat/use-stick-to-bottom";
import { usePersistentState } from "@/lib/use-persistent-state";
import { useThread } from "./chat/talk/use-thread";
import { isRoomIn, isRoomOut, NewRoom, RecipientPicker, RoomDeliveries, RoomPeople, RoomReplyExtras, RoomTitle, RoomTitleIn, roomAuthor, roomRatings, useInRoom, useRoom } from "./chat/room/room-view";
import { RoomFacesScope, type RoomFace } from "./chat/room/room-parts";
import { OPEN_THREAD_EVENT } from "@/components/chat/collective/shared";
import { OfferHeaderLine, OffersScope, useOffers } from "@/components/chat/collective/offers";
import { RatingPicker, StandingPill, rateable } from "@/components/chat/collective/rating";
import { BlockButton, ChatTabs, DeliveryNote, NewThread, ReadOnlyNote, ClipSwitches, SpecterPicker, ThreadEmpty, ThreadTitle, priceText } from "./chat/talk/talk-parts";
import { RetryDialog, RewindDialog } from "./chat/rewind-dialogs";
import { takeSettingsRequest } from "@/lib/settings-request";
import { useAction } from "@/lib/use-action";
import { LoadNotice } from "@/components/ui/load-error";
import { initialOf } from "@/lib/people";
import { Delayed, ListSkeleton } from "@/components/ui/skeleton";

export function ChatPage({
  profileId,
  name,
  photos,
  voiceClone,
  faceStatus,
  onOpenTasks,
}: {
  profileId: string;
  name: string;
  photos: Photo[];
  voiceClone: VoiceClone | null;
  faceStatus: FaceStatus | null;
  onOpenTasks: () => void;
}) {
  const P = t.chat.page;
  const connections = useChatConnections();
  const tools = useTools();
  const serve = useServe();
  const search = useSearchStatus();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab | undefined>(undefined);
  const [canRecord, setCanRecord] = useState(false);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [deleting, setDeleting] = useState<ChatSession | null>(null);
  const autoSpeak = useRef<(m: ChatMessage) => void>(() => undefined);
  const pin = useRef<() => void>(() => undefined);

  const [tab, setTab] = usePersistentState<ChatTab>(`blackshard.chat.tab.${profileId}`, "own", (v): v is ChatTab => v === "own" || v === "out" || v === "in");
  const chat = useChat({ profileId, query, tab, onTurnDone: (m) => autoSpeak.current(m), onReveal: () => pin.current() });
  const scroll = useStickToBottom(chat.running || chat.sending);
  pin.current = scroll.pin;
  const { settings, setSettings, settingsRef, codexNames, grokDefault, update, loadError: settingsError, reload: reloadSettings } = useChatSettings({ codexConnected: connections.codex.connected, grokConnected: connections.grok.connected, onError: chat.fail });
  const engrave = useEngrave({ onError: chat.fail });
  const chatSpecters = useChatSpecters(engrave.status);
  const talk = useTalkStatus(faceStatus?.ready === true);
  const talkReady = Boolean(talk?.ready && (settings?.talkingFace ?? talk.recommended ?? false));
  const profilePhoto = useProfilePhoto(profileId);
  const resolveTalk = useCallback(async () => {
    const status = talk ?? (await api.talkStatus().catch(() => null));
    if (!status?.ready || !(settingsRef.current?.talkingFace ?? status.recommended ?? false)) return false;
    const photo = profilePhoto.loaded ? profilePhoto.photo : await api.getProfilePhoto().catch(() => null);
    return photo !== null;
  }, [talk, settingsRef, profilePhoto.loaded, profilePhoto.photo]);
  const voice = useSpeech({ resolveTalk, onAudio: chat.setAudioFile });
  const hasVoice = voiceClone !== null;
  useEffect(() => {
    if (talkReady && hasVoice) void api.chatTalkWarm().catch(() => undefined);
  }, [talkReady, hasVoice, profileId]);
  const { speech, speak, stop: stopSpeech } = voice;

  autoSpeak.current = (m) => {
    if (m.status === "done" && voiceClone && settingsRef.current?.autoSpeak && hasSpokenText(m)) void speak(m);
  };

  const recordCheck = useAction();
  const { run: runRecordCheck } = recordCheck;
  const checkRecord = useCallback(() => {
    void runRecordCheck(() => api.modelStatus().then((m) => setCanRecord(m.ready)));
  }, [runRecordCheck]);

  useEffect(() => checkRecord(), [checkRecord]);

  useEffect(() => {
    void stopSpeech();
  }, [chat.activeId, stopSpeech]);

  const { retry, rewind: rewindChat, fail } = chat;
  const [retryAsk, setRetryAsk] = useState<{ message: ChatMessage; files: string[] } | null>(null);
  const [rewindAsk, setRewindAsk] = useState<{ message: ChatMessage; preview: RewindPreview } | null>(null);
  const [prefill, setPrefill] = useState<{ text: string; seq: number } | null>(null);
  const [helperTarget, setHelperTarget] = useState<{ runId: string; index: number } | null>(null);
  const [jobTarget, setJobTarget] = useState<ShellJob | null>(null);
  const [restoredNote, setRestoredNote] = useState<string | null>(null);

  useEffect(() => {
    if (!restoredNote) return;
    const timer = window.setTimeout(() => setRestoredNote(null), 5000);
    return () => window.clearTimeout(timer);
  }, [restoredNote]);

  const regenerate = useCallback(
    (m: ChatMessage) => {
      stopSpeech();
      api
        .chatRewindPreview(m.id)
        .then((preview) => (preview.files.length > 0 ? setRetryAsk({ message: m, files: preview.files }) : void retry(m, true)))
        .catch(fail);
    },
    [retry, fail, stopSpeech],
  );

  const askRewind = useCallback(
    (m: ChatMessage) => {
      stopSpeech();
      api
        .chatRewindPreview(m.id)
        .then((preview) => setRewindAsk({ message: m, preview }))
        .catch(fail);
    },
    [fail, stopSpeech],
  );

  const confirmRewind = useCallback(
    async (mode: RewindMode) => {
      if (!rewindAsk) return;
      const done = await rewindChat(rewindAsk.message, mode);
      setRewindAsk(null);
      if (!done) return;
      if (mode !== "files") setPrefill((p) => ({ text: done.text, seq: (p?.seq ?? 0) + 1 }));
      if (done.restored.length > 0) setRestoredNote(t.chat.rewind.restored(done.restored.length));
    },
    [rewindAsk, rewindChat],
  );

  const openSettings = useCallback((tab?: SettingsTab) => {
    setSettingsTab(tab);
    setSettingsOpen(true);
  }, []);

  useEffect(() => {
    const requested = takeSettingsRequest();
    if (requested) openSettings(requested);
  }, [openSettings]);

  const photoMap = useMemo(() => new Map(photos.map((p) => [p.id, p])), [photos]);
  const { messages, running, sending, streaming, activeId } = chat;
  const lastMessage = messages[messages.length - 1];
  const activity = useMemo(() => artifactActivity(lastMessage), [lastMessage]);
  const artifacts = useArtifactPanel({ activeId, running, draftBlock: activity.draft?.blockId ?? null });
  const approvals = useApprovals(activeId);
  const questions = useQuestions(activeId);
  const waitingIn = useMemo(() => new Set([...approvals.others.map((a) => a.sessionId), ...questions.others.map((q) => q.sessionId)]), [approvals.others, questions.others]);
  const isWaiting = useCallback((id: string) => waitingIn.has(id), [waitingIn]);
  const frame = useComputerFrame(activeId, running);
  const background = useBackground(activeId);
  const activeArtifact = artifacts.view?.mode === "artifact" ? artifacts.view.id : null;
  const openArtifact = artifacts.open;
  const { guard: guardArtifact } = artifacts;
  const { setActiveId } = chat;
  const openSession = useCallback((id: string) => guardArtifact(() => setActiveId(id)), [guardArtifact, setActiveId]);
  const memoryReady = search.status?.phase === "ready";
  const provider = settings?.provider ?? "claude";
  const connected = connections.isConnected(provider);
  const activeSession = chat.activeSession;
  const roomOut = isRoomOut(activeSession);
  const roomIn = isRoomIn(activeSession);
  const thread = useThread(roomOut ? null : activeSession);
  const offers = useOffers(activeSession?.id ?? null);
  const specterLabel = (id: string): string | null => {
    if (threadKind === "h2a") {
      const found = thread?.specters?.find((s) => s.id === id);
      if (found) return specterTitle(found.kind, found.name);
      return ["legacy", "bond", "expert", "probe"].includes(id) ? specterTitle(id) : null;
    }
    return chatSpecters.nameOf(id) ?? (["legacy", "bond", "expert", "probe"].includes(id) ? specterTitle(id) : null);
  };
  const [picking, setPicking] = useState(false);
  const [roomPicking, setRoomPicking] = useState(false);
  const floating = useFloatingContainer();
  const [working, setWorking] = useState<string[]>([]);
  useEffect(() => {
    setWorking([]);
    if (!deleting) return;
    let live = true;
    api.collectiveSessionWorking(deleting.id).then((list) => live && setWorking([...new Set(list.map((w) => w.name))]), () => undefined);
    return () => {
      live = false;
    };
  }, [deleting]);
  const [outUnread, setOutUnread] = useState(0);
  useEffect(() => {
    const load = () => api.chatUnreadOutgoing().then(setOutUnread, () => undefined);
    void load();
    const stops = [api.onChatSessions(() => void load()), api.onCollectiveThreads(() => void load()), api.onChatMessage((m) => m.role === "assistant" && m.status !== "streaming" && void load())];
    return () => stops.forEach((stop) => void stop.then((fn) => fn()).catch(() => undefined));
  }, [profileId]);
  const [talkPeople, setTalkPeople] = useState<Map<string, TalkPerson>>(new Map());
  useEffect(() => {
    const load = () => api.collectivePeople().then((list) => setTalkPeople(new Map(list.map((p) => [p.peer, p]))), () => undefined);
    void load();
    const off = api.onCollectiveThreads(() => void load());
    return () => void off.then((f) => f());
  }, []);
  useEffect(() => {
    const open = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      if (!id) return;
      setTab("out");
      chat.setActiveId(id);
    };
    window.addEventListener(OPEN_THREAD_EVENT, open);
    return () => window.removeEventListener(OPEN_THREAD_EVENT, open);
  }, [chat, setTab]);
  const threadKind = activeSession?.thread ?? null;
  const threadPerson = thread?.view?.person ?? null;
  const room = useRoom(activeSession, talkPeople);
  const inRoom = useInRoom(activeSession);
  const roomFaces = useMemo(() => {
    if (room) return room.faces;
    const out = new Map<string, RoomFace>();
    for (const p of inRoom?.people ?? []) out.set(p.id, { name: p.name, photo: talkPeople.get(p.id)?.photo ?? null });
    return out;
  }, [room, inRoom, talkPeople]);
  const threadName = threadPerson?.name || activeSession?.title || "";
  const lastAssistantId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) if (messages[i].role === "assistant") return messages[i].id;
    return null;
  }, [messages]);
  const [standings, setStandings] = useState<Map<string, Prestige | null>>(new Map());
  const callers = useMemo(() => (tab === "in" ? [...new Set(chat.sessions.filter((s) => s.thread === "in" && s.peer).map((s) => s.peer as string))] : []), [tab, chat.sessions]);
  useEffect(() => {
    const missing = callers.filter((p) => !standings.has(p));
    if (missing.length === 0) return;
    let live = true;
    api.collectiveCallersStanding(missing).then(
      (list) =>
        live &&
        setStandings((prev) => {
          const next = new Map(prev);
          for (const peer of missing) next.set(peer, list.find((c) => c.peer === peer)?.standing ?? null);
          return next;
        }),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [callers, standings]);
  const ratings = useMemo(() => {
    if (room) return roomRatings(room, messages);
    const out = new Map<string, ReactNode>();
    const view = thread?.view;
    if (!view) return out;
    if (threadKind === "h2a") {
      const last = new Map<string, string>();
      for (const m of messages) {
        const origin = m.content.origin;
        if (m.role === "assistant" && origin?.kind === "collective_reply") last.set(origin.message, m.id);
      }
      for (const [tracked, chatId] of last) {
        const found = view.messages.find((x) => x.id === tracked);
        if (rateable(found)) out.set(chatId, <RatingPicker message={found} side="caller" />);
      }
    } else if (threadKind === "in") {
      for (const m of view.messages) if (m.direction === "in" && m.chatMessage && rateable(m)) out.set(m.chatMessage, <RatingPicker message={m} side="provider" />);
    }
    return out;
  }, [thread?.view, threadKind, messages, room]);
  const isRunning = useCallback((id: string) => streaming.has(id) || (id === activeId && running), [streaming, activeId, running]);

  const checkFailed = (!connections.ready && Boolean(connections.claude.error || connections.codex.error || connections.grok.error)) || (!settings && settingsError !== null);
  const disabledReason = checkFailed
    ? P.disabled.checkFailed
    : !connections.ready || !settings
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
  const modelChip = settings ? `${PROVIDER_LABEL[provider]} · ${shortModelName(provider, settings, connections.apis.models, codexName, grokDefault)}` : P.settingsChip;

  const initial = initialOf(name);
  const preparing = speech !== null && speech.phase !== "play";
  const twinState: { label: string; tone: TwinTone } = checkFailed
    ? { label: P.twin.checkFailed, tone: "muted" }
    : !connections.ready || !settings
    ? { label: P.twin.checking, tone: "busy" }
    : !connected
    ? { label: P.twin.notConnected, tone: "muted" }
    : search.status === null
    ? { label: P.twin.checking, tone: "busy" }
    : !memoryReady
      ? { label: P.twin.memoryPreparing, tone: "busy" }
      : speech?.phase === "play"
        ? { label: P.twin.speaking, tone: "live" }
        : speech
          ? { label: `${speech.phase === "face" ? ((speech.part ?? 1) > 1 ? P.twin.preparingNext : P.twin.preparingFace) : P.twin.preparingVoice}${voice.progress !== null ? ` · ${t.chat.percent(voice.progress)}` : ""}`, tone: "busy" }
          : running
            ? { label: P.twin.thinking, tone: "busy" }
            : { label: P.twin.ready, tone: "ready" };

  const showConnect = connections.ready && !connections.anyConnected && threadKind !== "h2a";
  const fallback = connections.firstConnected;
  const notice = chat.error ?? voice.error;

  const aside = (
    <>
      <TwinCard
        profileId={profileId}
        name={name}
        initial={initial}
        attachFirst={voice.attachFirst}
        attachSecond={voice.attachSecond}
        slot={voice.slot}
        talking={voice.talking}
        speaking={speech?.phase === "play"}
        state={twinState}
        progress={preparing ? voice.progress : null}
        sessionCount={chat.sessionTotal}
        countFailed={chat.sessionTotal === null && chat.listError !== null}
        hasVoice={Boolean(voiceClone)}
      />
      <div className="flex items-center gap-2">
        <SearchField value={query} onChange={setQuery} placeholder={P.searchChats} label={P.searchChats} className="min-w-0 flex-1" />
        {tab === "out" ? (
          <Menu.Root modal={false}>
            <Tip content={t.chat.talk.newTitle}>
              <Menu.Trigger asChild>
                <Button size="icon" aria-label={t.chat.talk.room.newMenu} aria-expanded={picking || roomPicking}>
                  <UserPlus />
                </Button>
              </Menu.Trigger>
            </Tip>
            <Menu.Portal container={floating}>
              <Menu.Content align="end" sideOffset={4} collisionPadding={12} className="z-[150] min-w-[12rem] max-w-[18rem] rounded-xl bg-popover p-1 shadow-lg ring-1 ring-border/70 outline-none">
                <MenuItem icon={UserPlus} label={t.chat.talk.room.newThread} onSelect={() => { setRoomPicking(false); setPicking(true); }} />
                <MenuItem icon={Users} label={t.chat.talk.room.newRoom} onSelect={() => { setPicking(false); setRoomPicking(true); }} />
              </Menu.Content>
            </Menu.Portal>
          </Menu.Root>
        ) : (
          <Tip content={tab === "in" ? t.chat.talk.newInHint : P.newChat}>
            <span className="shrink-0">
              <Button onClick={() => chat.newChat()} disabled={tab === "in"} size="icon" aria-label={P.newChat}>
                <MessageSquarePlus />
              </Button>
            </span>
          </Tip>
        )}
      </div>
      <ChatTabs
        waiting={outUnread}
        value={tab}
        onChange={(next) => {
          setPicking(false);
          setRoomPicking(false);
          setTab(next);
        }}
      />
      {tab === "out" && roomPicking && (
        <NewRoom
          me={profileId}
          onClose={() => setRoomPicking(false)}
          onCreated={(id) => {
            setRoomPicking(false);
            chat.setActiveId(id);
            void chat.reloadSessions();
          }}
        />
      )}
      {tab === "out" && picking && (
        <NewThread
          known={new Set(chat.sessions.filter((s) => s.thread === "h2a" && s.peer).map((s) => s.peer as string))}
          onClose={() => setPicking(false)}
          onOpen={async (peer) => {
            const opened = await api.collectiveOpenThread(peer);
            chat.setActiveId(opened.id);
          }}
        />
      )}
      <SessionList ready={chat.sessionsReady} searching={chat.searching} error={chat.listError} onRetry={() => void chat.reloadSessions()} onClearQuery={() => setQuery("")} people={talkPeople} standings={tab === "in" ? standings : undefined} emptyText={tab === "out" ? t.chat.talk.emptyOut : tab === "in" ? t.chat.talk.emptyIn : undefined} sessions={chat.sessions} hasMore={chat.hasMoreSessions} onMore={() => void chat.moreSessions()} query={query} activeId={activeId} isRunning={isRunning} isWaiting={isWaiting} onSelect={chat.setActiveId} onRename={chat.rename} onSpeaker={(id, speaker) => void chat.setSpeaker(id, speaker)} onDelete={setDeleting} />
    </>
  );

  return (
    <>
      <SplitPage title={P.title} description={P.description(name)} aside={aside} mainKey={activeSession?.id ?? "new"} framed expanded={artifacts.view !== null}>
        <div className="flex min-h-0 flex-1 gap-4">
          <div className="flex min-h-0 min-w-0 flex-[1_1_0] flex-col overflow-hidden md:min-w-[400px] md:rounded-2xl md:border-t-0 md:bg-card/30 md:ring-1 md:ring-inset md:ring-border/70">
            <header className="@container flex h-14 shrink-0 items-center gap-2 border-b border-border/60 px-3 md:gap-3 md:px-5">
              <DetailBack />
              {roomOut && room ? (
                <>
                  <RoomTitle room={room} faces={roomFaces} />
                  {settings && <ClipSwitches name={t.chat.talk.room.everyoneName} voice={settings.autoSpeak} face={settings.talkingFace ?? false} onChange={(patch) => void update(patch)} />}
                </>
              ) : roomIn && activeSession?.peer ? (
                <>
                  <RoomTitleIn inRoom={inRoom} caller={{ peer: activeSession.peer, name: threadName, photo: talkPeople.get(activeSession.peer)?.photo ?? null }} faces={roomFaces} />
                  <ReportButton name={threadName} peer={activeSession.peer} />
                  <BlockButton
                    name={threadName}
                    blocked={talkPeople.get(activeSession.peer)?.blocked ?? false}
                    onBlock={async (blocked) => {
                      await api.collectiveBlock(activeSession.peer as string, blocked);
                    }}
                  />
                </>
              ) : threadKind && activeSession?.peer ? (
                <>
                  <ThreadTitle
                    kind={threadKind}
                    person={threadPerson}
                    peer={activeSession.peer}
                    online={thread?.online}
                    badge={threadKind === "in" && thread && thread.standing !== undefined ? <StandingPill standing={thread.standing} /> : undefined}
                    sub={threadKind === "in" ? [t.chat.talk.incoming, (thread?.view?.thread.specters ?? []).map((id) => chatSpecters.nameOf(id) ?? id).join(", ")].filter(Boolean).join(" · ") : thread && thread.chosen.length > 0 ? t.chat.talk.perReply(priceText(thread.price)) : thread?.specters && thread.specters.length === 0 ? t.chat.talk.noSpecter : t.chat.talk.noneChosen}
                  />
                  {threadKind === "h2a" && settings && thread?.specters?.length !== 0 && <ClipSwitches name={threadName} voice={settings.autoSpeak} face={settings.talkingFace ?? false} onChange={(patch) => void update(patch)} />}
                  <ReportButton name={threadName} peer={activeSession.peer} />
                  <BlockButton
                    name={threadName}
                    blocked={threadPerson?.blocked ?? false}
                    onBlock={async (blocked) => {
                      await api.collectiveBlock(activeSession.peer as string, blocked);
                      thread?.reload();
                    }}
                  />
                </>
              ) : (
                <>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[14px] font-semibold text-foreground">{activeSession ? sessionTitle(activeSession.title) : P.newChat}</p>
                    <p className="truncate text-[11.5px] text-muted-foreground tabular-nums">
                      {activeSession && activeSession.messageCount > 0 ? [P.messageCount(activeSession.messageCount), formatRelative(activeSession.updatedAt), activeSession.speaker].filter(Boolean).join(" · ") : P.noMessagesYet}
                    </p>
                  </div>
                  {settings?.specter && <SpecterChip option={chatSpecters.find(settings.specter)} onOpen={() => openSettings("specter")} />}
                  <EngraveControl engrave={engrave} disabledReason={disabledReason} />
                </>
              )}
              {!threadKind && !roomOut && (
              <Tip content={t.chat.artifacts.open}>
              <button
                type="button"
                onClick={() => (artifacts.view ? artifacts.close() : artifacts.library())}
                aria-pressed={artifacts.view !== null}
                className={cn(
                  "inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] font-medium ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring max-md:hidden",
                  artifacts.view ? "bg-brand-violet/15 text-brand-lavender ring-brand-violet/35" : "text-muted-foreground ring-border/80 hover:bg-accent/60 hover:text-foreground",
                )}
              >
                <Library className="size-4" aria-hidden="true" />
                {t.chat.artifacts.library}
              </button>
              </Tip>
              )}
              {!threadKind && !roomOut && voiceClone && settings && (
                <Tip content={<><span className="block font-medium">{P.autoSpeakShort}</span><span className="mt-0.5 block text-muted-foreground">{P.autoSpeakState(settings.autoSpeak)}</span></>}>
                  <button
                    type="button"
                    onClick={() => void update({ autoSpeak: !settings.autoSpeak })}
                    aria-pressed={settings.autoSpeak}
                    aria-label={P.autoSpeak}
                    className={cn(
                      "grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring max-md:hidden",
                      settings.autoSpeak ? "bg-brand-violet/[0.14] text-[color-mix(in_oklab,var(--brand-violet),white_35%)] ring-brand-violet/40 hover:bg-brand-violet/[0.22]" : "text-muted-foreground ring-border/80 hover:bg-accent/60 hover:text-foreground",
                    )}
                  >
                    {settings.autoSpeak ? <Volume2 className="size-4" /> : <VolumeOff className="size-4" />}
                  </button>
                </Tip>
              )}
              {!threadKind && !roomOut && (
                <Menu.Root modal={false}>
                  <Menu.Trigger asChild>
                    <button type="button" aria-label={t.common.more} className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground ring-1 ring-inset ring-border/80 outline-none transition-colors hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring md:hidden">
                      <MoreHorizontal className="size-4" />
                    </button>
                  </Menu.Trigger>
                  <Menu.Portal>
                    <Menu.Content align="end" sideOffset={6} collisionPadding={12} className="z-[150] min-w-[15rem] rounded-xl bg-popover p-1.5 shadow-lg ring-1 ring-border/70 outline-none">
                      <Menu.Item onSelect={() => (artifacts.view ? artifacts.close() : artifacts.library())} className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2.5 text-[14px] text-foreground outline-none data-[highlighted]:bg-accent/70">
                        <Library className="size-4 text-muted-foreground" /> {t.chat.artifacts.open}
                      </Menu.Item>
                      {voiceClone && settings && (
                        <Menu.CheckboxItem checked={settings.autoSpeak} onSelect={() => void update({ autoSpeak: !settings.autoSpeak })} className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2.5 text-[14px] text-foreground outline-none data-[highlighted]:bg-accent/70">
                          {settings.autoSpeak ? <Volume2 className="size-4 text-brand-lavender" /> : <VolumeOff className="size-4 text-muted-foreground" />}
                          <span className="min-w-0 flex-1">
                            <span className="block">{P.autoSpeakShort}</span>
                            <span className="block text-[12px] text-muted-foreground">{P.autoSpeakState(settings.autoSpeak)}</span>
                          </span>
                        </Menu.CheckboxItem>
                      )}
                    </Menu.Content>
                  </Menu.Portal>
                </Menu.Root>
              )}
              {threadKind !== "h2a" && !roomOut && (
              <Tip content={<><span className="block font-medium">{P.settings}</span><span className="mt-0.5 block text-muted-foreground">{modelChip}</span></>} align="end">
              <button
                type="button"
                onClick={() => openSettings(connected ? undefined : "connection")}
                className={cn(
                  "inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] font-medium ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring max-md:size-8 max-md:justify-center max-md:px-0",
                  connected || !connections.ready ? "text-muted-foreground ring-border/80 hover:bg-accent/60 hover:text-foreground" : "bg-warning/[0.07] text-warning ring-warning/30 hover:bg-warning/[0.12]",
                )}
                aria-label={`${P.settings} · ${modelChip}`}
              >
                <Settings2 className="size-4" aria-hidden="true" />
                <span className="max-md:sr-only">{P.settings}</span>
              </button>
              </Tip>
              )}
            </header>
            {threadKind === "h2a" && <OfferHeaderLine offers={offers.offers} />}
            {roomOut && room && <RoomPeople room={room} offers={offers.offers} me={profileId} />}
            {threadKind === "h2a" && thread && thread.specters?.length !== 0 && (
              <div className={cn("shrink-0 border-b px-5 py-2 transition-colors max-md:px-4 max-md:py-1", thread.chosen.length === 0 && thread.specters ? "border-brand-violet/30 bg-brand-violet/[0.07]" : "border-border/60 bg-background/30")}>
                <div className="flex min-w-0 items-center gap-1">
                  <div className="min-w-0 flex-1">
                    <SpecterPicker specters={thread.specters} chosen={thread.chosen} onChoose={thread.choose} />
                  </div>
                  <button
                    type="button"
                    aria-expanded={memoryOpen}
                    aria-controls="talk-memory-note"
                    aria-label={t.chat.talk.memoryToggle}
                    onClick={() => setMemoryOpen((v) => !v)}
                    className={cn("-mr-2 grid size-11 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring md:hidden", memoryOpen && "text-foreground")}
                  >
                    <Info className="size-4" aria-hidden="true" />
                  </button>
                </div>
                <p id="talk-memory-note" className={cn("mt-1.5 flex items-start gap-1.5 text-[11.5px] leading-4 text-muted-foreground", !memoryOpen && "max-md:hidden")}>
                  <Info className="mt-px size-3.5 shrink-0 max-md:hidden" aria-hidden="true" />
                  <span>{t.chat.talk.memoryNote}</span>
                </p>
              </div>
            )}

            <div ref={scroll.scrollRef} className="min-h-0 flex-1 overflow-y-auto scrollbar-thin">
              <div ref={scroll.contentRef} className="mx-auto w-full max-w-[760px] px-6 py-6">
                {showConnect ? (
                  <ConnectGuide name={name} onConnect={() => openSettings("connection")} />
                ) : chat.loading && messages.length === 0 ? (
                  <Delayed>
                    <ListSkeleton rows={4} lines={2} lead className="py-6" />
                  </Delayed>
                ) : messages.length === 0 && roomOut ? (
                  <div className="mx-auto max-w-xl space-y-3 py-6">
                    <EmptyHint icon={Users} title={t.chat.talk.room.newTitle} body={t.chat.talk.room.empty} />
                    <p className="flex items-start gap-1.5 text-[11.5px] leading-4 text-muted-foreground">
                      <Info className="mt-px size-3.5 shrink-0" aria-hidden="true" />
                      <span>{t.chat.talk.memoryNote}</span>
                    </p>
                  </div>
                ) : messages.length === 0 && threadKind && activeSession?.peer ? (
                  <ThreadEmpty kind={threadKind} person={threadPerson} peer={activeSession.peer} specters={thread?.specters ?? null} me={{ name, seed: profileId }} chosen={thread?.chosen ?? []} onChoose={thread?.choose} />
                ) : messages.length === 0 && activeSession?.connection ? (
                  <ConnectionState />
                ) : messages.length === 0 ? (
                  <EmptyState
                    profileId={profileId}
                    name={name}
                    initial={initial}
                    memoryReady={memoryReady || search.status === null}
                    disabled={disabledReason !== null || sending}
                    speaker={activeSession?.speaker ?? null}
                    onSpeaker={(speaker) => chat.setSpeaker(activeId, speaker)}
                    onPick={(s) => void chat.send(s, [])}
                  />
                ) : (
                  <OffersScope value={offers}>
                  <RoomFacesScope faces={roomFaces}>
                  <ChatMediaProvider key={activeId ?? ""}>
                  <ol className="space-y-7">
                    {messages.map((m) =>
                      m.role === "user" ? (
                        <li key={m.id} className="list-none space-y-1">
                          <ol>
                            <UserMessage message={m} onOpenArtifact={openArtifact} canRewind={!threadKind && !room && !running && !sending} onRewind={askRewind} people={talkPeople} specterName={specterLabel} />
                          </ol>
                          {thread?.byChat.get(m.id) && <DeliveryNote message={thread.byChat.get(m.id)!} onCancel={(id) => void api.collectiveCancel(id).then(thread.reload, (err) => chat.setError(toBackendError(err).message))} />}
                          {room && <RoomDeliveries notes={room.byChat.get(m.id) ?? []} faces={roomFaces} onCancel={(id) => void api.collectiveCancel(id).then(room.reload, (err) => chat.setError(toBackendError(err).message))} />}
                        </li>
                      ) : m.content.origin?.kind === "collective_notice" ? (
                        <NoticeMessage key={m.id} message={m} />
                      ) : (
                        <AssistantMessage
                          key={m.id}
                          message={m}
                          isLast={m.id === lastAssistantId}
                          footer={room && m.content.origin?.kind === "collective_reply" ? <RoomReplyExtras message={m} rating={ratings.get(m.id)} /> : ratings.get(m.id)}
                          canRegenerate={!threadKind && !room && !running && !sending}
                          fixed={threadKind !== null || Boolean(room)}
                          mine={threadKind === "in"}
                          speech={speech?.messageId === m.id ? speech.phase : null}
                          canSpeak={Boolean(voiceClone) && threadKind !== "h2a" && !room}
                          playFiles={(threadKind === "h2a" || Boolean(room)) && (settings?.autoSpeak ?? false)}
                          profileId={profileId}
                          name={name}
                          initial={initial}
                          specterName={room && m.content.origin?.kind === "collective_reply" ? roomAuthor(m, room).specterName : m.specter ? specterLabel(m.specter) : null}
                          author={room && m.content.origin?.kind === "collective_reply" ? roomAuthor(m, room).author : threadKind === "h2a" && activeSession?.peer ? { name: threadName, photo: threadPerson?.photo ?? null, seed: activeSession.peer } : undefined}
                          photos={photoMap}
                          labelFor={tools.labelFor}
                          activeArtifact={activeArtifact}
                          helpers={background.helpers}
                          onOpenHelper={setHelperTarget}
                          onRetry={regenerate}
                          onSpeak={speak}
                          onOpenSettings={openSettings}
                          onOpenArtifact={openArtifact}
                        />
                      ),
                    )}
                  </ol>
                  </ChatMediaProvider>
                  </RoomFacesScope>
                  </OffersScope>
                )}
              </div>
            </div>

            <div className={cn("relative shrink-0 border-t border-border/60 bg-background/20 px-6 pt-4 pb-5", threadKind === "h2a" && thread?.specters?.length === 0 && !approvals.pending[0] && !questions.pending[0] && "hidden")}>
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
                    <span className="min-w-[12rem] flex-1 text-warning">{P.providerNotConnected(PROVIDER_LABEL[provider])}.</span>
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
                <ActivityPanel
                  tasks={background.tasks}
                  helpers={background.helpers}
                  jobs={background.jobs}
                  onTaskStatus={(task, status) => api.taskSetStatus(task.id, status).then(background.reloadTasks)}
                  onError={fail}
                  error={background.error}
                  onRetry={background.reload}
                  onOpenHelper={setHelperTarget}
                  onOpenJob={setJobTarget}
                  onOpenTasks={onOpenTasks}
                  yielding={questions.pending.length > 0 || approvals.pending.length > 0}
                />
                {(settingsError ?? approvals.error ?? questions.error ?? connections.apis.loadError ?? connections.claude.error ?? connections.codex.error ?? connections.grok.error ?? engrave.loadError) && <LoadNotice
                  title={P.partsFailed}
                  detail={settingsError ?? approvals.error ?? questions.error ?? connections.apis.loadError ?? connections.claude.error ?? connections.codex.error ?? connections.grok.error ?? engrave.loadError}
                  onRetry={() => {
                    reloadSettings();
                    approvals.reload();
                    questions.reload();
                    connections.apis.reload();
                    void engrave.refresh();
                  }}
                />}
                {questions.pending[0] && <QuestionBar question={questions.pending[0]} waiting={questions.pending.length} name={name} onAnswer={questions.answer} />}
                {approvals.pending[0] && <ApprovalBar approval={approvals.pending[0]} waiting={approvals.pending.length} name={name} onDecide={approvals.decide} />}
              {frame && <ComputerLive frame={frame} name={name} onStop={chat.stop} />}
              {restoredNote && (
                <div className="flex items-center gap-2 rounded-xl bg-success/[0.07] px-3 py-2 text-[12.5px] text-success ring-1 ring-inset ring-success/25" role="status">
                  <History className="size-4 shrink-0" />
                  <span className="min-w-0 flex-1">{restoredNote}</span>
                </div>
              )}
              {notice && (
                <LoadNotice
                  title={P.actionFailed}
                  detail={notice}
                  onDismiss={() => {
                    chat.setError(null);
                    voice.clearError();
                  }}
                />
              )}
                {roomOut && room ? (
                  <div className="space-y-2">
                    <RecipientPicker room={room} faces={roomFaces} />
                    <Composer
                      sessionId={activeId}
                      running={false}
                      disabled={room.to.length === 0 || room.present.length === 0}
                      disabledReason={room.present.length === 0 ? t.chat.talk.room.addFirst : room.to.length === 0 ? t.chat.talk.room.pick : null}
                      canRecord={canRecord}
                      recordCheckFailed={recordCheck.error !== null}
                      onRecordCheck={checkRecord}
                      onSend={async (text, attachments) => {
                        chat.setError(null);
                        if (!room.view) return false;
                        try {
                          await api.collectiveRoomSend(room.view.room.id, room.to, text, attachments, settings?.autoSpeak ?? false, settings?.talkingFace ?? false);
                          return true;
                        } catch (err) {
                          chat.setError(toBackendError(err).message);
                          return false;
                        } finally {
                          room.reload();
                        }
                      }}
                      onStop={() => undefined}
                      ensureSession={async () => activeId}
                      placeholder={t.chat.talk.room.placeholder}
                      sendLabel={room.to.length > 0 ? t.chat.talk.sendPrice(priceText(room.total)) : undefined}
                    />
                  </div>
                ) : threadKind === "in" ? (
                  <ReadOnlyNote />
                ) : threadKind === "h2a" && thread && thread.specters?.length === 0 ? null : threadKind === "h2a" && thread ? (
                  <Composer
                    sessionId={activeId}
                    running={false}
                    disabled={thread.chosen.length === 0}
                    disabledReason={thread.chosen.length === 0 ? t.chat.talk.pickFirst : null}
                    canRecord={canRecord}
                    recordCheckFailed={recordCheck.error !== null}
                    onRecordCheck={checkRecord}
                    onSend={async (text, attachments) => {
                      chat.setError(null);
                      try {
                        await api.collectiveSend(activeSession?.id as string, text, attachments, thread.price, settings?.autoSpeak ?? false, settings?.talkingFace ?? false);
                        return true;
                      } catch (err) {
                        chat.setError(toBackendError(err).message);
                        return false;
                      } finally {
                        thread.reload();
                      }
                    }}
                    onStop={() => undefined}
                    ensureSession={async () => activeId}
                    placeholder={t.chat.talk.placeholder(threadName)}
                    sendLabel={thread.chosen.length > 0 ? t.chat.talk.sendPrice(priceText(thread.price)) : undefined}
                  />
                ) : (
                <Composer
                  sessionId={activeId}
                  running={running}
                  disabled={disabledReason !== null}
                  disabledReason={disabledReason}
                  canRecord={canRecord}
                  recordCheckFailed={recordCheck.error !== null}
                  onRecordCheck={checkRecord}
                  onSend={chat.send}
                  onStop={chat.stop}
                  ensureSession={chat.ensureSession}
                  documentsEnabled={tools.documentsEnabled}
                  onOpenTools={() => openSettings("tools")}
                  prefill={prefill}
                />
                )}
              </div>
            </div>
          </div>
          <ArtifactPanel
            panel={artifacts}
            activity={activity}
            name={name}
            activeSessionId={activeId}
            askDisabledReason={disabledReason ?? (running || sending ? P.twin.thinking : null)}
            onAsk={(text, focus) => chat.send(text, [], focus)}
            onOpenSession={openSession}
          />
        </div>
      </SplitPage>

      <HelperDialog target={helperTarget} onClose={() => setHelperTarget(null)} />
      <JobDialog job={jobTarget} onClose={() => setJobTarget(null)} />
      <RewindDialog preview={rewindAsk?.preview ?? null} onConfirm={confirmRewind} onClose={() => setRewindAsk(null)} />
      <RetryDialog
        files={retryAsk?.files ?? null}
        onClose={() => setRetryAsk(null)}
        onConfirm={(restoreFiles) => {
          const target = retryAsk?.message;
          setRetryAsk(null);
          if (target) void retry(target, restoreFiles);
        }}
      />

      <ChatSettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} settings={settings} onSaved={setSettings} connections={connections} tools={tools} serve={serve} specters={chatSpecters} initialTab={settingsTab} />

      <AlertDialog open={deleting !== null} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{P.deleteTitle}</AlertDialogTitle>
            <AlertDialogDescription>{P.deleteBody(deleting ? sessionTitle(deleting.title) : "")}</AlertDialogDescription>
            {working.length > 0 && <WarningNote>{t.chat.talk.room.deleteWorking(working.join(", "))}</WarningNote>}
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
