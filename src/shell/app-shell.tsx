import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BrandLoader } from "@/components/brand-loader";
import { Archive, AudioLines, CloudUpload, BookHeart, Contact, Dna, Images, LayoutDashboard, ListTodo, MessageCircleHeart, MessagesSquare, PersonStanding, ScanFace, ScrollText, Waves } from "lucide-react";

import {
  api,
  BackendError,
  type AnecdoteDto,
  type AnswerDto,
  type FaceClone,
  type PersonRecord,
  type FaceStatus,
  type MemoryDto,
  type ModelStatus,
  type MediaItem,
  type Photo,
  type Profile,
  type VoiceClone,
  type BodyClone,
  type BodyStatus,
  type VisionStatus,
  type VoiceModelStatus,
  type VoiceSample,
  type WritingDto,
} from "@/lib/api";
import { cn } from "@/lib/utils";
import { registerCloneJobHandlers, useCloneJobs } from "@/lib/clone-jobs";
import { previewParams } from "@/lib/preview-flag";
import { Aurora } from "@/components/ambient";
import { ShardGlowIcon } from "@/components/shard-glow-icon";
import { usePersistentState } from "@/lib/use-persistent-state";
import { useModelDownload } from "@/lib/use-model-download";
import { useVisionDownload } from "@/lib/use-vision-download";
import { useBodyInstall } from "@/lib/use-body-install";
import { useDna } from "@/lib/use-dna";
import { setBrainActivity } from "@/brain/live";
import { useVoiceModelInstall } from "@/lib/use-voice-model";
import { useFaceInstall } from "@/lib/use-face-install";
import { ShardMark } from "@/components/icons";
import { MemoryIndexIndicator } from "@/components/memory-index-indicator";
import { Button } from "@/components/ui/button";
import { AccountPage } from "@/pages/account-page";
import { AccountMenu } from "@/components/profile/account-menu";
import { Alert } from "@/components/ui/alert";
import { experienceLabel, resumeExperiences } from "@/lib/experiences";
import { PAGE_CONTAINER } from "@/components/layout/page";
import { ALL_QUESTIONS } from "@/lib/questions";
import { BrainProvider } from "@/brain/brain-provider";
import { BrainChip, BrainWidget } from "@/brain/brain-widget";
import { BrainDialog } from "@/brain/brain-dialog";
import type { RegionKey } from "@/brain/catalog";
import { percentLabel } from "@/brain/fill";
import { EngramEntry, EngramGroup, ProgressRing, type EngramPage } from "./engram-nav";
import { AboutPage, aboutSeenKey } from "@/about/about-page";
import type { GuideTarget } from "@/about/content";
import { Beacon } from "@/about/beacon";
import { prefs } from "@/lib/utils";
import { locale, t } from "@/i18n";
import { writingHeadline } from "@/lib/writings";
import { memoryLabel } from "@/lib/memory-when";
import { ErrorBoundary } from "@/shell/error-boundary";
import { useChatUnread } from "@/lib/chat-unread";
import { ArchivePage, AutomationPage, CollectivePage, BodyPage, ChatPage, DnaPage, ExperiencesPage, FacePage, GalleryPage, MemoriesPage, OverviewPage, PageFallback, PeoplePage, QuestionsPage, VoicePage, WritingsPage, preloadPages } from "@/shell/lazy-pages";
import type { PeopleTab } from "@/pages/people-page";
import { notifyPeopleChanged, onPeopleChanged, photoOf } from "@/lib/people";
import { PersonPhotos } from "@/components/people/person-combobox";
import { MediaProvider, type MediaStore } from "@/lib/media-context";
import { RecordOwner } from "@/components/post/post-meta";
import { openGalleryTab } from "@/pages/gallery/gallery-view";
import { errorText } from "@/lib/use-action";
import { InlineError } from "@/components/ui/inline-error";
import { useIsPhone, useIsShortWindow } from "@/lib/use-phone";
import { OPEN_PAGE_EVENT, OPEN_PAGE_KEY, OPEN_MOBILE_EVENT, PAGE_SHOWN_EVENT } from "@/lib/open-page";
import { requestSettings } from "@/lib/settings-request";
import { SwitchedOffDialog } from "@/components/profile/switched-off-dialog";
import { EngramSheet, Mark, PhoneTabBar, PhoneTopBar, type NavMark } from "./phone-nav";
import { BadgeAnchor } from "@/components/ui/nav-badge";
import { archiveOpenKey } from "@/pages/archive/archive-view";
import { KesitArea } from "@/components/post/kesit-area";
import { kesitOpenKey } from "@/components/post/kesit";

export type PageKey = "overview" | "chat" | "automation" | "archive" | "collective" | "questions" | "memories" | "experiences" | "people" | "writings" | "gallery" | "voice" | "face" | "body" | "dna" | "account" | "about";

const PAGE_KEYS: PageKey[] = ["overview", "chat", "automation", "archive", "collective", "questions", "memories", "experiences", "people", "writings", "gallery", "voice", "face", "body", "dna", "account", "about"];
const isPageKey = (value: unknown): value is PageKey => PAGE_KEYS.includes(value as PageKey);

type ShellPart = "media" | "people" | "vision" | "body" | "dna" | "memories" | "anecdotes" | "experiences";
const PART_PAGES: Record<ShellPart, PageKey[]> = {
  media: ["overview", "questions", "memories", "people", "writings", "gallery", "experiences"],
  people: ["overview", "people", "memories", "questions", "experiences", "gallery", "writings"],
  vision: ["overview", "gallery"],
  body: ["overview", "body"],
  dna: ["overview", "dna"],
  memories: ["overview", "memories"],
  anecdotes: ["overview", "people"],
  experiences: ["overview", "experiences", "memories", "people", "writings", "gallery", "questions"],
};

type NavKey = Exclude<PageKey, "about">;

type NavItem = { key: NavKey; icon: typeof LayoutDashboard };

const AGENT_NAV: NavItem[] = [
  { key: "overview", icon: LayoutDashboard },
  { key: "chat", icon: MessageCircleHeart },
  { key: "automation", icon: ListTodo },
  { key: "archive", icon: Archive },
  { key: "collective", icon: CloudUpload },
];

const ENGRAM_NAV: NavItem[] = [
  { key: "questions", icon: MessagesSquare },
  { key: "memories", icon: BookHeart },
  { key: "experiences", icon: Waves },
  { key: "people", icon: Contact },
  { key: "writings", icon: ScrollText },
  { key: "gallery", icon: Images },
  { key: "voice", icon: AudioLines },
  { key: "face", icon: ScanFace },
  { key: "body", icon: PersonStanding },
  { key: "dna", icon: Dna },
];

const ENGRAM_KEYS: readonly (NavKey | "about")[] = ["overview", ...ENGRAM_NAV.map((item) => item.key)];

interface Props {
  profile: Profile;
  onProfileChange: (profile: Profile) => void;
  onSignedOut: (next?: string) => void;
}

export function AppShell({ profile, onProfileChange, onSignedOut }: Props) {
  const requestedPage = previewParams().page;
  const [storedPage, setPage] = usePersistentState<PageKey>(`blackshard.page.${profile.id}`, "overview", isPageKey);
  const page: PageKey = storedPage;
  useEffect(() => {
    if (PAGE_KEYS.includes(requestedPage as PageKey)) setPage(requestedPage as PageKey);
    try {
      const pending = sessionStorage.getItem(OPEN_PAGE_KEY);
      if (pending !== null) {
        sessionStorage.removeItem(OPEN_PAGE_KEY);
        if (isPageKey(pending)) setPage(pending);
      }
    } catch {
      return;
    }
  }, []);
  useEffect(() => {
    const open = (event: Event) => {
      const next = (event as CustomEvent<unknown>).detail;
      if (isPageKey(next)) setPage(next);
    };
    window.addEventListener(OPEN_PAGE_EVENT, open);
    return () => window.removeEventListener(OPEN_PAGE_EVENT, open);
  }, [setPage]);
  const [menuError, setMenuError] = useState<string | null>(null);
  const [memoryFocus, setMemoryFocus] = useState<string | undefined>(undefined);
  const [writingFocus, setWritingFocus] = useState<string | undefined>(undefined);
  const [experienceFocus, setExperienceFocus] = useState<string | undefined>(undefined);
  const [experienceTitles, setExperienceTitles] = useState<Record<string, string>>({});
  const [answers, setAnswers] = useState<Record<string, AnswerDto>>({});
  const [model, setModel] = useState<ModelStatus | null>(null);
  const modelDownload = useModelDownload(model, setModel);
  const [vision, setVision] = useState<VisionStatus | null>(null);
  const visionDownload = useVisionDownload(vision, setVision);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [media, setMedia] = useState<MediaItem[]>([]);
  const mediaLoads = useRef(0);
  const [memories, setMemories] = useState<MemoryDto[]>([]);
  const [people, setPeople] = useState<PersonRecord[]>([]);
  const [peopleLoaded, setPeopleLoaded] = useState(false);
  const [anecdotes, setAnecdotes] = useState<AnecdoteDto[]>([]);
  const [peopleFocus, setPeopleFocus] = useState<{ tab: PeopleTab; id?: string; teller?: string } | undefined>(undefined);
  const [writings, setWritings] = useState<WritingDto[]>([]);
  const [voiceModel, setVoiceModel] = useState<VoiceModelStatus | null>(null);
  const voiceInstall = useVoiceModelInstall(voiceModel, setVoiceModel);
  const [voiceClone, setVoiceClone] = useState<VoiceClone | null>(null);
  const [voiceSamples, setVoiceSamples] = useState<VoiceSample[]>([]);
  const [faceStatus, setFaceStatus] = useState<FaceStatus | null>(null);
  const faceInstall = useFaceInstall(faceStatus, setFaceStatus);
  const [faceClone, setFaceClone] = useState<FaceClone | null>(null);
  const [bodyStatus, setBodyStatus] = useState<BodyStatus | null>(null);
  const bodyInstall = useBodyInstall(bodyStatus, setBodyStatus);
  const [bodyClone, setBodyClone] = useState<BodyClone | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [partial, setPartial] = useState<Partial<Record<ShellPart, string>>>({});
  const track = useCallback(<T,>(part: ShellPart, request: Promise<T>): Promise<T | undefined> => {
    return request.then(
      (value) => {
        setPartial((now) => {
          if (!(part in now)) return now;
          const next = { ...now };
          delete next[part];
          return next;
        });
        return value;
      },
      (err) => {
        setPartial((now) => ({ ...now, [part]: errorText(err) }));
        return undefined;
      },
    );
  }, []);

  const trackDna = useCallback(<T,>(request: Promise<T>) => track("dna", request), [track]);
  const dna = useDna(trackDna);
  useEffect(() => {
    setBrainActivity("dna", dna.analyzing);
    return () => setBrainActivity("dna", false);
  }, [dna.analyzing]);

  const [busy, setBusy] = useState(false);
  const phone = useIsPhone();
  const short = useIsShortWindow();
  const [engramOpen, setEngramOpen] = useState(false);
  const jobs = useCloneJobs();
  const chatUnread = useChatUnread(profile.id);

  useEffect(
    () =>
      registerCloneJobHandlers({
        onSample: (sample) => setVoiceSamples((prev) => [sample, ...prev.filter((s) => s.id !== sample.id)]),
        onFaceCreated: setFaceClone,
        onBodyCreated: setBodyClone,
      }),
    [],
  );
  const [aboutSeen, setAboutSeen] = useState(() => prefs.get(aboutSeenKey(profile.id)) === "1");
  const markAboutSeen = useCallback(() => setAboutSeen(true), []);
  const [focusId, setFocusId] = useState<string | undefined>(undefined);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const [list, status, photoList, memoryList, writingList, voiceStatus, clone, samples, faceState, face] = await Promise.all([
        api.listAnswers(),
        api.modelStatus(),
        api.listPhotos(),
        api.listMemories(),
        api.listWritings(),
        api.voiceModelStatus(),
        api.getVoiceClone(),
        api.listVoiceSamples(),
        api.faceStatus(),
        api.getFaceClone(),
      ]);
      setFaceStatus(faceState);
      setFaceClone(face);
      setVoiceModel(voiceStatus);
      setVoiceClone(clone);
      setVoiceSamples(samples);
      setAnswers(Object.fromEntries(list.map((a) => [a.questionId, a])));
      setPhotos(photoList);
      setMemories(memoryList);
      const mediaLoad = ++mediaLoads.current;
      void track("media", api.listMedia()).then((list) => list && mediaLoad === mediaLoads.current && setMedia(list));
      setWritings(writingList);
      setModel(status);
      void track("people", Promise.all([api.peopleAll(), api.listAnecdotes()])).then((loaded) => {
        if (!loaded) return;
        setPeople(loaded[0]);
        setAnecdotes(loaded[1]);
        setPeopleLoaded(true);
      });
      void track("vision", api.visionStatus()).then((next) => next && setVision(next));
      void track("body", Promise.all([api.bodyStatus(), api.getBodyClone()])).then((loaded) => {
        if (!loaded) return;
        setBodyStatus(loaded[0]);
        setBodyClone(loaded[1]);
      });
    } catch (err) {
      setLoadError(err instanceof BackendError ? err.message : t.shell.loadFailed);
    } finally {
      setLoading(false);
    }
  }, [track]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const off = api.onExternalChange(() => void load());
    return () => void off.then((f) => f());
  }, [load]);

  useEffect(() => {
    const id = window.setTimeout(preloadPages, 1500);
    return () => window.clearTimeout(id);
  }, []);

  const handleAnswerChange = useCallback((questionId: string, dto: AnswerDto | null) => {
    setAnswers((prev) => {
      if (dto) return { ...prev, [questionId]: dto };
      const next = { ...prev };
      delete next[questionId];
      return next;
    });
  }, []);

  const handleMemoryChange = useCallback((id: string, dto: MemoryDto | null) => {
    setMemories((prev) => {
      const rest = prev.filter((m) => m.id !== id);
      return dto ? [...rest, dto] : rest;
    });
  }, []);

  const reloadPeople = useCallback(() => {
    void track("people", Promise.all([api.peopleAll(), api.listAnecdotes(), api.listPhotos()])).then((loaded) => {
      if (!loaded) return;
      setPeople(loaded[0]);
      setAnecdotes(loaded[1]);
      setPhotos(loaded[2]);
    });
  }, [track]);

  const personPhotos = useMemo(() => photoOf(photos, "person"), [photos]);
  const recordOwner = useMemo(() => ({ id: profile.id, name: profile.displayName }), [profile.id, profile.displayName]);
  const mediaStore = useMemo<MediaStore>(
    () => ({
      media,
      add: (items) => setMedia((prev) => [...prev.filter((m) => !items.some((x) => x.id === m.id)), ...items]),
      update: (item) => setMedia((prev) => prev.map((m) => (m.id === item.id ? item : m))),
      remove: (id) => setMedia((prev) => prev.filter((m) => m.id !== id)),
      removeOwner: (ownerKind, ownerKey) => setMedia((prev) => prev.filter((m) => m.ownerKind !== ownerKind || m.ownerKey !== ownerKey)),
    }),
    [media],
  );

  const peopleRef = useRef(people);
  peopleRef.current = people;
  const handlePersonSaved = useCallback((person: PersonRecord) => {
    const before = peopleRef.current.find((p) => p.id === person.id);
    setPeople((prev) => [...prev.filter((p) => p.id !== person.id), person]);
    if (before && before.name !== person.name) setAnecdotes((prev) => prev.map((a) => (a.teller.personId === person.id ? { ...a, teller: { ...a.teller, name: person.name } } : a)));
  }, []);

  useEffect(() => onPeopleChanged(reloadPeople), [reloadPeople]);

  const handlePersonDeleted = useCallback((id: string) => {
    setPeople((prev) => prev.filter((p) => p.id !== id));
    setAnecdotes((prev) => prev.map((a) => (a.teller.personId === id ? { ...a, teller: { ...a.teller, personId: null } } : a)));
  }, []);

  const anecdotesRef = useRef(anecdotes);
  anecdotesRef.current = anecdotes;
  const handleAnecdoteChange = useCallback(
    (id: string, dto: AnecdoteDto | null) => {
      const before = anecdotesRef.current.find((a) => a.id === id);
      setAnecdotes((prev) => {
        const rest = prev.filter((a) => a.id !== id);
        return dto ? [...rest, dto] : rest;
      });
      if (!before || !dto || before.teller.personId !== dto.teller.personId) reloadPeople();
    },
    [reloadPeople],
  );

  const loadedBirth = useRef(profile.birthDate);
  useEffect(() => {
    if (loadedBirth.current === profile.birthDate) return;
    loadedBirth.current = profile.birthDate;
    let alive = true;
    void track("memories", api.listMemories()).then((list) => list && alive && setMemories(list));
    void track("anecdotes", api.listAnecdotes()).then((list) => list && alive && setAnecdotes(list));
    return () => {
      alive = false;
    };
  }, [profile.birthDate, track]);

  useEffect(() => {
    let alive = true;
    const refresh = () => track("experiences", api.experiencesList()).then((list) => list && alive && setExperienceTitles(Object.fromEntries(list.items.map((e) => [e.id, experienceLabel(e)]))));
    void refresh();
    const off = api.onExperienceChanged(() => {
      void refresh();
      notifyPeopleChanged();
    });
    resumeExperiences();
    return () => {
      alive = false;
      void off.then((f) => f());
    };
  }, [track]);


  useEffect(() => {
    document.title = page === "about" ? "BlackShard" : `${t.shell.nav[page]} · BlackShard`;
    window.dispatchEvent(new Event(PAGE_SHOWN_EVENT));
  }, [page]);

  useEffect(
    () => () => {
      document.title = "BlackShard";
    },
    [],
  );

  const writingTitles = useMemo(
    () => Object.fromEntries(writings.map((w) => [w.id, writingHeadline(w)])),
    [writings],
  );
  const uiLocale = locale();
  const peopleTitles = useMemo(() => Object.fromEntries(people.map((p) => [p.id, p.name])), [people]);
  const anecdoteTitles = useMemo(
    () => (uiLocale ? Object.fromEntries(anecdotes.map((a) => [a.id, `${a.teller.name} · ${memoryLabel(a)}`])) : {}),
    [anecdotes, uiLocale],
  );
  const memoryOwners = useMemo(
    () => (uiLocale ? Object.fromEntries(memories.map((m) => [m.id, { label: memoryLabel(m), from: m.dateFrom, to: m.dateTo }])) : {}),
    [memories, uiLocale],
  );

  const handleWritingSaved = useCallback((writing: WritingDto) => {
    setWritings((prev) => [writing, ...prev.filter((w) => w.id !== writing.id)]);
  }, []);
  const handleWritingRemoved = useCallback((id: string) => {
    setWritings((prev) => prev.filter((w) => w.id !== id));
  }, []);

  const handlePhotoAdded = useCallback((photo: Photo) => setPhotos((prev) => [photo, ...prev]), []);
  const handlePhotoUpdated = useCallback(
    (photo: Photo) => setPhotos((prev) => prev.map((p) => (p.id === photo.id ? photo : p))),
    [],
  );
  const handlePhotoRemoved = useCallback((photoId: string) => setPhotos((prev) => prev.filter((p) => p.id !== photoId)), []);

  function go(next: PageKey) {
    if (busy && next !== page) return;
    setFocusId(undefined);
    setMemoryFocus(undefined);
    setWritingFocus(undefined);
    setExperienceFocus(undefined);
    setPeopleFocus(undefined);
    setPage(next);
  }
  function openArchiveItem(id: string) {
    prefs.set(archiveOpenKey(profile.id), id);
    go("archive");
  }

  function openChatSession(sessionId: string) {
    prefs.set(`blackshard.chat.${profile.id}`, JSON.stringify(sessionId));
    go("chat");
  }


  function openPeople(focus: { tab: PeopleTab; id?: string; teller?: string }) {
    if (busy) return;
    setPeopleFocus(focus);
    setPage("people");
  }

  function openExperience(id: string) {
    if (busy) return;
    setExperienceFocus(id);
    setPage("experiences");
  }

  function openQuestion(id: string) {
    if (busy) return;
    setFocusId(id);
    setPage("questions");
  }

  function openWriting(id: string) {
    if (busy) return;
    setWritingFocus(id);
    setPage("writings");
  }

  function goToGuide(target: GuideTarget) {
    if (target === "mobile") {
      window.dispatchEvent(new Event(OPEN_MOBILE_EVENT));
      return;
    }
    go(target);
  }

  function goToRegion(region: RegionKey) {
    if (busy) return;
    if (region.startsWith("C")) {
      const next = ALL_QUESTIONS.find((q) => q.partId === region && !answers[q.id]) ?? ALL_QUESTIONS.find((q) => q.partId === region);
      if (next) openQuestion(next.id);
      return;
    }
    const pages: Record<string, PageKey> = { experiences: "experiences", memories: "memories", people: "people", writings: "writings", photos: "gallery", videos: "gallery", audio: "gallery", voice: "voice", face: "face", body: "body", dna: "dna" };
    if (region === "photos" || region === "videos" || region === "audio") openGalleryTab(profile.id, region);
    go(pages[region]);
  }

  function openMemory(id: string) {
    if (busy) return;
    setMemoryFocus(id);
    setPage("memories");
  }

  if (loading) {
    return (
      <div role="status" className="grid h-full place-items-center">
        <BrandLoader />
        <span className="sr-only">{t.common.loading}</span>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="grid h-full place-items-center p-8">
        <div className="w-full max-w-md space-y-4">
          <Alert tone="destructive" title={t.shell.loadFailedTitle}>{loadError}</Alert>
          <Button
            variant="outline"
            onClick={() => {
              setLoading(true);
              void load();
            }}
          >
            {t.common.retry}
          </Button>
        </div>
      </div>
    );
  }

  const partialError = (Object.keys(partial) as ShellPart[]).filter((part) => PART_PAGES[part].includes(page)).map((part) => partial[part])[0] ?? null;
  const retryPartial = () => {
    if ("experiences" in partial) void track("experiences", api.experiencesList()).then((list) => list && setExperienceTitles(Object.fromEntries(list.items.map((e) => [e.id, experienceLabel(e)]))));
    if ("memories" in partial) void track("memories", api.listMemories()).then((list) => list && setMemories(list));
    if ("anecdotes" in partial) void track("anecdotes", api.listAnecdotes()).then((list) => list && setAnecdotes(list));
    if ("people" in partial || "media" in partial || "vision" in partial || "body" in partial) void load();
    if ("dna" in partial) dna.refresh();
  };


  const markOf = (key: PageKey): NavMark => {
    const running = (key === "voice" && jobs.synthesis !== null) || (key === "face" && jobs.face !== null) || (key === "body" && jobs.body !== null) || (key === "dna" && dna.analyzing);
    const failed = !running && ((key === "voice" && jobs.synthesisError !== null) || (key === "face" && jobs.faceError !== null) || (key === "body" && jobs.bodyError !== null));
    return { running, failed, unread: key === "chat" ? chatUnread : 0 };
  };

  const renderNav = (item: NavItem, progress?: number) => {
    const active = page === item.key;
    const locked = busy && !active;
    const Icon = item.icon;
    const label = t.shell.nav[item.key];
    const { running, failed, unread } = markOf(item.key);
    const hint = running ? (item.key === "voice" ? t.shell.jobs.synthesis : item.key === "face" ? t.shell.jobs.face : item.key === "dna" ? t.shell.jobs.dna : t.shell.jobs.body) : failed ? t.shell.jobs.failed : unread > 0 ? t.shell.chatUnread(unread) : progress !== undefined ? t.shell.engram.filled(percentLabel(progress)) : null;
    return (
      <li key={item.key} className="w-full">
        <button
          type="button"
          onClick={() => go(item.key)}
          disabled={locked}
          title={locked ? t.shell.lockedWhileRecording : hint ? `${label} · ${hint}` : label}
          aria-current={active ? "page" : undefined}
          aria-label={hint ? `${label} · ${hint}` : label}
          className={cn(
            "group relative flex w-full cursor-pointer flex-col items-center gap-1.5 rounded-xl py-1 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40",
            progress !== undefined && "gap-[7px] pt-[7px] pb-1",
            active ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
          )}
        >
          {active && <span className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-gradient-to-b from-brand-violet to-brand-cyan" />}
          <BadgeAnchor className="size-[19px]">
            {progress !== undefined && <ProgressRing value={progress} />}
            {item.key === "collective" ? <ShardGlowIcon icon={Icon} className="size-[19px]" /> : <Icon className="size-[19px]" aria-hidden="true" />}
            <Mark mark={{ running, failed, unread }} />
          </BadgeAnchor>
          <span className="px-1 text-[11px] leading-none font-medium whitespace-nowrap">{label}</span>
        </button>
      </li>
    );
  };

  return (
    <MediaProvider value={mediaStore}>
    <BrainProvider key={profile.id} onGoTo={goToRegion}>
    <RecordOwner.Provider value={recordOwner}>
    <PersonPhotos.Provider value={personPhotos}>
    <div className="relative flex h-full flex-col md:flex-row">
      <Aurora />
      <a href="#main-content" className="sr-only z-[300] rounded-lg bg-popover px-4 py-2.5 text-[13px] font-medium text-foreground shadow-lg ring-2 ring-ring outline-none focus:not-sr-only focus:fixed focus:top-3 focus:left-3">
        {t.shell.skipToContent}
      </a>

      {phone && (
        <PhoneTopBar
          aboutSeen={aboutSeen}
          aboutOpen={page === "about"}
          onAbout={() => go("about")}
          disabled={busy && page !== "about"}
          brain={<BrainChip />}
          trailing={
            <>
              <MemoryIndexIndicator onOpen={() => go("overview")} disabled={busy && page !== "overview"} />
              <AccountMenu profile={profile} current={page === "account"} disabled={busy} onOpenAccount={() => go("account")} onLeave={onSignedOut} onError={setMenuError} />
            </>
          }
        />
      )}

      {!phone && (
      <nav
          aria-label={t.shell.navLabel}
          className="relative z-20 hidden w-[94px] shrink-0 md:flex flex-col items-center border-r border-border/60 bg-card/50 pt-[var(--titlebar-inset)] pb-4 backdrop-blur-xl"
        >
          <div className="mb-4 shrink-0 [@media(max-height:820px)]:mb-3">
            <Beacon
              strength={aboutSeen ? "soft" : "strong"}
              label={t.shell.whatIs}
              onClick={() => go("about")}
              disabled={busy && page !== "about"}
              className={cn("size-11 rounded-2xl bg-background/60 ring-1 ring-inset", page === "about" ? "ring-brand-violet/50" : "ring-white/10")}
            >
              <ShardMark className="h-8 w-auto" />
            </Beacon>
          </div>
  
          <ul className="flex min-h-0 w-full flex-1 flex-col items-center overflow-hidden px-2">
            {AGENT_NAV.map((item) => renderNav(item))}
            {short ? (
              <EngramEntry active={ENGRAM_NAV.some((item) => item.key === page)} open={engramOpen} disabled={busy && !ENGRAM_NAV.some((item) => item.key === page)} onOpen={() => setEngramOpen(true)} />
            ) : (
              <EngramGroup onOpen={() => go("overview")} disabled={busy && page !== "overview"} activeKey={page}>
                {(progress) => ENGRAM_NAV.map((item) => renderNav(item, item.key === "dna" ? (dna.best ? 1 : 0) : progress[item.key as EngramPage]))}
              </EngramGroup>
            )}
          </ul>
  
          <MemoryIndexIndicator onOpen={() => go("overview")} disabled={busy && page !== "overview"} />
  
          <AccountMenu profile={profile} current={page === "account"} disabled={busy} onOpenAccount={() => go("account")} onLeave={onSignedOut} onError={setMenuError} />
        </nav>
      )}

      <main id="main-content" tabIndex={-1} className="relative z-10 flex min-h-0 min-w-0 flex-1 flex-col outline-none">
        {!phone && page !== "overview" && (
          <div className="pointer-events-none absolute inset-x-0 top-0 z-30">
            <div className={cn(PAGE_CONTAINER, "flex justify-end pt-12 short:pt-4")}>
              <div className="short:size-14">
                <div className="origin-top-left short:scale-50">
                  <BrainWidget />
                </div>
              </div>
            </div>
          </div>
        )}
        {menuError && (
          <div className="pointer-events-none absolute inset-x-0 top-0 z-40">
            <div className={cn(PAGE_CONTAINER, "pt-3")}>
              <Alert tone="destructive" onDismiss={() => setMenuError(null)} className="pointer-events-auto">{menuError}</Alert>
            </div>
          </div>
        )}
        {partialError && (
          <div className="pointer-events-none absolute inset-x-0 top-0 z-30">
            <div className={cn(PAGE_CONTAINER, "pt-3")}>
              <InlineError message={t.shell.partialFailed(partialError)} onRetry={retryPartial} className="pointer-events-auto inline-flex max-w-full rounded-lg bg-card/90 px-3 py-1.5 ring-1 ring-inset ring-destructive/30 backdrop-blur-xl" />
            </div>
          </div>
        )}
        <ErrorBoundary resetKey={page}>
        <Suspense fallback={<PageFallback page={page} name={profile.displayName} />}>
        {page === "chat" && (
          <ChatPage
            profileId={profile.id}
            name={profile.displayName}
            photos={photos}
            voiceClone={voiceClone}
            faceStatus={faceStatus}
            onOpenTasks={() => go("automation")}
          />
        )}
        {page === "archive" && (
          <ArchivePage
            profileId={profile.id}
            onOpenChat={openChatSession}
            onOpenWriting={(id) => {
              prefs.set(`blackshard.kesit.writings.${profile.id}`, JSON.stringify("after"));
              prefs.set(kesitOpenKey(profile.id, "writings"), `artifact:${id}`);
              go("writings");
            }}
          />
        )}
        {page === "collective" && <CollectivePage profileId={profile.id} onNavigate={go} />}
        {page === "automation" && (
          <AutomationPage
            name={profile.displayName}
            onOpenChat={(sessionId) => {
              prefs.set(`blackshard.chat.${profile.id}`, JSON.stringify(sessionId));
              go("chat");
            }}
          />
        )}
        {page === "overview" && (
          <OverviewPage
            answers={answers}
            memories={memories}
            people={people}
            anecdotes={anecdotes}
            peopleTitles={peopleTitles}
            anecdoteTitles={anecdoteTitles}
            onOpenPerson={(id) => openPeople({ tab: "people", id })}
            onOpenAnecdote={(id) => openPeople({ tab: "anecdotes", id })}
            birthDate={profile.birthDate}
            writings={writings}
            photos={photos}
            writingTitles={writingTitles}
            memoryOwners={memoryOwners}
            experienceTitles={experienceTitles}
            voiceModel={voiceModel}
            voiceClone={voiceClone}
            voiceSamples={voiceSamples}
            faceStatus={faceStatus}
            faceClone={faceClone}
            bodyStatus={bodyStatus}
            bodyClone={bodyClone}
            bodyInstall={bodyInstall}
            dna={dna}
            model={model}
            vision={vision}
            visionDownload={visionDownload}
            voiceInstall={voiceInstall}
            faceInstall={faceInstall}
            onOpenQuestion={openQuestion}
            onOpenMemory={openMemory}
            onOpenWriting={openWriting}
            onOpenExperience={openExperience}
            onNavigate={go}
            modelDownload={modelDownload}
            profileId={profile.id}
          />
        )}
        {page === "questions" && (
          <QuestionsPage
            profile={profile}
            answers={answers}
            modelReady={model?.ready ?? false}
            initialId={focusId}
            onAnswerChange={handleAnswerChange}
            onBusyChange={setBusy}
            photos={photos}
            onPhotoAdded={handlePhotoAdded}
            onPhotoUpdated={handlePhotoUpdated}
            onPhotoRemoved={handlePhotoRemoved}
          />
        )}
        {page === "memories" && (
          <KesitArea profileId={profile.id} page="memories" kinds={["memory"]} birthDate={profile.birthDate} onOpenChat={openChatSession} onOpenArchive={openArchiveItem}>
            <MemoriesPage
              profile={profile}
              modelReady={model?.ready ?? false}
              initialId={memoryFocus}
              onOpenAccount={() => go("account")}
              memories={memories}
              onMemoryChange={handleMemoryChange}
              photos={photos}
              onBusyChange={setBusy}
              onPhotoAdded={handlePhotoAdded}
              onPhotoUpdated={handlePhotoUpdated}
              onPhotoRemoved={handlePhotoRemoved}
            />
          </KesitArea>
        )}
        {page === "experiences" && (
          <KesitArea profileId={profile.id} page="experiences" kinds={["experience"]} birthDate={profile.birthDate} onOpenChat={openChatSession} onOpenArchive={openArchiveItem}>
            <ExperiencesPage
              profile={profile}
              model={model}
              modelDownload={modelDownload}
              photos={photos}
              initialId={experienceFocus}
              onPhotoAdded={handlePhotoAdded}
              onPhotoUpdated={handlePhotoUpdated}
              onPhotoRemoved={handlePhotoRemoved}
            />
          </KesitArea>
        )}
        {page === "people" && (
          <KesitArea profileId={profile.id} page="people" kinds={["person", "anecdote"]} birthDate={profile.birthDate} onOpenChat={openChatSession} onOpenArchive={openArchiveItem} onOpenSnapshot={(id) => openPeople({ tab: "people", id })}>
            <PeoplePage
              profile={profile}
              modelReady={model?.ready ?? false}
              people={people}
              anecdotes={anecdotes}
              loaded={peopleLoaded}
              photos={photos}
              focus={peopleFocus}
              onPersonSaved={handlePersonSaved}
              onPersonDeleted={handlePersonDeleted}
              onPeopleReload={reloadPeople}
              onAnecdoteChange={handleAnecdoteChange}
              onBusyChange={setBusy}
              onOpenAccount={() => go("account")}
              onPhotoAdded={handlePhotoAdded}
              onPhotoUpdated={handlePhotoUpdated}
              onPhotoRemoved={handlePhotoRemoved}
            />
          </KesitArea>
        )}
        {page === "writings" && (
          <KesitArea profileId={profile.id} page="writings" kinds={["writing"]} birthDate={profile.birthDate} onOpenChat={openChatSession} onOpenArchive={openArchiveItem}>
            <WritingsPage
              profile={profile}
              writings={writings}
              initialWritingId={writingFocus}
              photos={photos}
              onWritingSaved={handleWritingSaved}
              onWritingRemoved={handleWritingRemoved}
              onPhotoAdded={handlePhotoAdded}
              onPhotoUpdated={handlePhotoUpdated}
              onPhotoRemoved={handlePhotoRemoved}
            />
          </KesitArea>
        )}
        {page === "gallery" && (
          <GalleryPage
            photos={photos}
            vision={vision}
            visionDownload={visionDownload}
            birthDate={profile.birthDate}
            onPhotoAdded={handlePhotoAdded}
            onPhotoUpdated={handlePhotoUpdated}
            onPhotoRemoved={handlePhotoRemoved}
            onOpenQuestion={openQuestion}
            onOpenMemory={openMemory}
            onOpenWriting={openWriting}
            writingTitles={writingTitles}
            memoryOwners={memoryOwners}
            onOpenExperience={openExperience}
            experienceTitles={experienceTitles}
            onOpenPerson={(id) => openPeople({ tab: "people", id })}
            onOpenAnecdote={(id) => openPeople({ tab: "anecdotes", id })}
            peopleTitles={peopleTitles}
            anecdoteTitles={anecdoteTitles}
            profileId={profile.id}
          />
        )}
        {page === "voice" && (
          <VoicePage
            profileId={profile.id}
            answers={answers}
            memories={memories}
            sttReady={model?.ready ?? false}
            modelStatus={voiceModel}
            modelInstall={voiceInstall}
            clone={voiceClone}
            samples={voiceSamples}
            onCloneChange={setVoiceClone}
            onSamplesChange={setVoiceSamples}
            onBusyChange={setBusy}
          />
        )}
        {page === "face" && (
          <FacePage
            profileId={profile.id}
            status={faceStatus}
            install={faceInstall}
            clone={faceClone}
            onCloneChange={setFaceClone}
            onBusyChange={setBusy}
            onOpenAccount={() => go("account")}
          />
        )}
        {page === "body" && (
          <BodyPage
            profileId={profile.id}
            status={bodyStatus}
            install={bodyInstall}
            clone={bodyClone}
            onCloneChange={setBodyClone}
          />
        )}
        {page === "dna" && <DnaPage profileId={profile.id} dna={dna} />}
        {page === "about" && <AboutPage profileId={profile.id} onNavigate={goToGuide} onSeen={markAboutSeen} />}
        {page === "account" && (
          <AccountPage profile={profile} onProfileChange={onProfileChange} onSignedOut={onSignedOut} faceReady={faceStatus ? faceStatus.ready : null} onOpenFace={() => go("face")} onOpenAfter={(key) => {
            prefs.set(`blackshard.kesit.${key}.${profile.id}`, JSON.stringify("after"));
            go(key);
          }} />
        )}
        </Suspense>
        </ErrorBoundary>
      </main>
      {!phone && short && (
        <EngramSheet<NavKey | "about">
          panel
          open={engramOpen}
          onOpenChange={setEngramOpen}
          page={page}
          overview={AGENT_NAV[0]}
          items={ENGRAM_NAV}
          dnaDone={Boolean(dna.best)}
          mark={markOf}
          disabled={(key) => busy && page !== key}
          onGo={go}
        />
      )}
      {phone && (
        <>
          <PhoneTabBar<NavKey | "about">
            page={page}
            engramPages={ENGRAM_KEYS}
            disabled={(key) => busy && page !== key}
            mark={markOf}
            onGo={go}
            onEngram={() => setEngramOpen(true)}
          />
          <EngramSheet<NavKey | "about">
            open={engramOpen}
            onOpenChange={setEngramOpen}
            page={page}
            overview={AGENT_NAV[0]}
            items={ENGRAM_NAV}
            dnaDone={Boolean(dna.best)}
            mark={markOf}
            disabled={(key) => busy && page !== key}
            onGo={go}
          />
        </>
      )}
      <BrainDialog />
      <SwitchedOffDialog
        onOpenPlace={(place) => {
          if (place === "specters") return go("collective");
          if (place === "triggers") return go("automation");
          requestSettings(place);
          go("chat");
        }}
      />
    </div>
    </PersonPhotos.Provider>
    </RecordOwner.Provider>
    </BrainProvider>
    </MediaProvider>
  );
}
