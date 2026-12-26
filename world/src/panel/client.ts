import { api as life, type Answer } from "../life/api";
import type {
  AnswerSettings,
  AnswerSettingsPatch,
  ActivityPage,
  BackgroundView,
  ActivityQuery,
  ActivityRecord,
  Deleted,
  AttachmentView,
  ConnectionDraft,
  ConnectionSecret,
  PersonSettings,
  Preferences,
  PreferencesPatch,
  QuestionAnswer,
  SettingsPatch,
  SetupChecks,
  SetupConnection,
  SetupView,
  ConnectionChoice,
  ConversationPage,
  ConversationQuery,
  ConversationView,
  CrewView,
  ErrorAnswer,
  LoginAnswer,
  LoginRequest,
  MessagePage,
  ScreenMessage,
  ServerEnvelope,
  SpeechTalk,
  SpeechView,
  Text,
  VoiceView,
} from "../protocol";

export const RECONNECT_MS = [400, 1000, 2500, 5000];

export type Working = { peer: string; name: string | null; offer: string | null };

export class ApiError extends Error {
  status: number;
  text: Text | null;
  constructor(status: number, text: Text | null) {
    super(text?.en ?? `HTTP ${status}`);
    this.status = status;
    this.text = text;
  }
}

export type Api = {
  session(): Promise<boolean | Text>;
  connections(): Promise<ConnectionChoice[]>;
  login(asked: LoginRequest): Promise<LoginAnswer>;
  logout(): Promise<void>;
  conversations(q: ConversationQuery): Promise<ConversationPage>;
  rename(id: number, title: string): Promise<ConversationView>;
  createConversation(): Promise<ConversationView>;
  setSpeaker(id: number, speaker: string | null): Promise<ConversationView>;
  remove(id: number): Promise<void>;
  attachmentStatus?(id: number): Promise<number | null>;
  working(id: number): Promise<Working[]>;
  messages(id: number, offset: number): Promise<MessagePage>;
  retry(id: number): Promise<void>;
  upload(file: File): Promise<AttachmentView>;
  transcribe(clip: Blob, lang: string): Promise<{ text: string }>;
  setup(): Promise<SetupView | null>;
  addConnection(draft: ConnectionDraft): Promise<ConnectionSecret>;
  editConnection(id: number, draft: ConnectionDraft): Promise<SetupConnection>;
  removeConnection(id: number): Promise<void>;
  newSecret(id: number): Promise<ConnectionSecret>;
  checks(id: number, now?: boolean): Promise<SetupChecks>;
  settings(): Promise<PersonSettings>;
  changeSettings(patch: SettingsPatch): Promise<PersonSettings>;
  preferences(): Promise<Preferences>;
  answering(): Promise<AnswerSettings>;
  changeAnswering(patch: AnswerSettingsPatch): Promise<AnswerSettings>;
  changePreferences(patch: PreferencesPatch): Promise<Preferences>;
  activity(q: ActivityQuery): Promise<ActivityPage>;
  record(id: number): Promise<ActivityRecord>;
  clearActivity(): Promise<Deleted>;
  artifact(id: string, format: string): Promise<string>;
  robots(job: string): Promise<CrewView[]>;
  answer(id: string, answer: QuestionAnswer): Promise<void>;
  background?(conversation: number): Promise<BackgroundView>;
  voice?(): Promise<VoiceView>;
  speech?(id: number): Promise<SpeechView>;
  speechPlay?(id: number, fromMs: number): Promise<SpeechTalk>;
  voiceStop?(): Promise<SpeechTalk>;
};

export function artifactUrl(id: string, format: string, download = false): string {
  return `/api/artifacts/${encodeURIComponent(id)}?format=${encodeURIComponent(format)}${download ? "&download=1" : ""}`;
}

function unwrap<T>(answer: Answer<T>): T {
  if (answer.ok) return answer.value;
  throw new ApiError(answer.status, answer.error?.error ?? null);
}

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

async function failure(r: Response): Promise<ApiError> {
  let text: Text | null = null;
  try {
    text = ((await r.json()) as ErrorAnswer).error ?? null;
  } catch {
    text = null;
  }
  return new ApiError(r.status, text);
}

export const ADMIN_PATHS = ["/api/setup", "/api/connections"];

export function httpApi(fetcher: Fetch = (i, init) => fetch(i, init), base = "", admin?: () => Promise<Record<string, string>>): Api {
  const extra = async (path: string): Promise<Record<string, string>> => (admin && ADMIN_PATHS.some((p) => path.startsWith(p)) ? await admin() : {});
  const call = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
    const init: RequestInit = { method, credentials: "same-origin", headers: await extra(path) };
    if (body !== undefined) {
      init.body = JSON.stringify(body);
      init.headers = { ...init.headers, "content-type": "application/json" };
    }
    const r = await fetcher(base + path, init);
    if (!r.ok) throw await failure(r);
    if (r.status === 204) return undefined as T;
    return (await r.json()) as T;
  };
  return {
    async session() {
      const r = await fetcher(base + "/api/session", { credentials: "same-origin" });
      if (r.status === 401) return false;
      if (!r.ok || !(r.headers.get("content-type") ?? "").includes("json")) throw await failure(r);
      const answer = (await r.json()) as { signed_in?: boolean; reason?: Text | null };
      return answer.signed_in === true ? true : (answer.reason ?? false);
    },
    async connections() {
      const r = await fetcher(base + "/api/connections", { credentials: "same-origin", headers: await extra("/api/connections") });
      if (!r.ok || !(r.headers.get("content-type") ?? "").includes("json")) throw await failure(r);
      return (await r.json()) as ConnectionChoice[];
    },
    login: (asked) => call<LoginAnswer>("POST", "/api/login", asked),
    logout: () => call<void>("POST", "/api/logout"),
    conversations(q) {
      const params = new URLSearchParams();
      if (q.query) params.set("query", q.query);
      if (q.sort) params.set("sort", q.sort);
      if (q.offset !== undefined) params.set("offset", String(q.offset));
      if (q.limit !== undefined) params.set("limit", String(q.limit));
      return call<ConversationPage>("GET", `/api/conversations?${params}`);
    },
    rename: (id, title) => call<ConversationView>("PATCH", `/api/conversations/${id}`, { title }),
    createConversation: () => call<ConversationView>("POST", "/api/conversations", {}),
    setSpeaker: (id, speaker) => call<ConversationView>("PUT", `/api/conversations/${id}/speaker`, { speaker }),
    remove: (id) => call<void>("DELETE", `/api/conversations/${id}`),
    working: async (id) => (await call<{ working: Working[] }>("GET", `/api/conversations/${id}/working`)).working,
    messages: (id, offset) => call<MessagePage>("GET", `/api/conversations/${id}/messages?offset=${offset}`),
    retry: (id) => call<void>("POST", `/api/messages/${id}/retry`),
    async attachmentStatus(id) {
      try {
        return (await fetcher(`${base}/api/attachments/${id}`, { method: "HEAD", credentials: "same-origin", cache: "no-store" })).status;
      } catch {
        return null;
      }
    },
    async upload(file) {
      const r = await fetcher(`${base}/api/attachments?name=${encodeURIComponent(file.name)}`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": file.type || "application/octet-stream" },
        body: file,
      });
      if (!r.ok) throw await failure(r);
      return (await r.json()) as AttachmentView;
    },
    async transcribe(clip, lang) {
      const r = await fetcher(`${base}/api/transcribe?lang=${encodeURIComponent(lang)}`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": clip.type || "audio/webm" },
        body: clip,
      });
      if (!r.ok) throw await failure(r);
      return (await r.json()) as { text: string };
    },
    async setup() {
      const headers = await extra("/api/setup");
      if (!Object.keys(headers).length) return null;
      const r = await fetcher(base + "/api/setup", { credentials: "same-origin", headers });
      if (r.status === 403) return null;
      if (!r.ok || !(r.headers.get("content-type") ?? "").includes("json")) throw await failure(r);
      return (await r.json()) as SetupView;
    },
    addConnection: (draft) => call<ConnectionSecret>("POST", "/api/setup/connections", draft),
    editConnection: (id, draft) => call<SetupConnection>("PATCH", `/api/setup/connections/${id}`, draft),
    removeConnection: (id) => call<void>("DELETE", `/api/setup/connections/${id}`),
    newSecret: (id) => call<ConnectionSecret>("POST", `/api/setup/connections/${id}/secret`),
    checks: (id, now = false) => call<SetupChecks>("GET", `/api/setup/connections/${id}/checks${now ? "?now=true" : ""}`),
    settings: () => call<PersonSettings>("GET", "/api/settings"),
    changeSettings: (patch) => call<PersonSettings>("PATCH", "/api/settings", patch),
    preferences: () => call<Preferences>("GET", "/api/preferences"),
    changePreferences: (patch) => call<Preferences>("PATCH", "/api/preferences", patch),
    answering: () => call<AnswerSettings>("GET", "/api/answering"),
    changeAnswering: (patch) => call<AnswerSettings>("PATCH", "/api/answering", patch),
    activity: async (q) => unwrap(await life.activity(q)),
    record: async (id) => unwrap(await life.record(id)),
    clearActivity: async () => unwrap(await life.clear()),
    robots: (job) => call<CrewView[]>("GET", `/api/robots?job=${encodeURIComponent(job)}`),
    answer: (id, answer) => call<void>("POST", `/api/questions/${encodeURIComponent(id)}/answer`, answer),
    background: (conversation) => call<BackgroundView>("GET", `/api/background?conversation=${conversation}`),
    voice: () => call<VoiceView>("GET", "/api/voice"),
    speech: (id) => call<SpeechView>("POST", `/api/messages/${id}/speech`),
    speechPlay: (id, fromMs) => call<SpeechTalk>("POST", `/api/messages/${id}/speech/play`, { from_ms: fromMs }),
    voiceStop: () => call<SpeechTalk>("POST", "/api/voice/stop", {}),
    async artifact(id, format) {
      const r = await fetcher(base + artifactUrl(id, format), { credentials: "same-origin" });
      if (!r.ok) throw await failure(r);
      return await r.text();
    },
  };
}

export type SocketState = "connecting" | "open" | "closed";

export type Wire = {
  send(message: ScreenMessage): boolean;
  close(): void;
  retry?(): void;
};

export type Dial = (onEnvelope: (e: ServerEnvelope) => void, onState: (s: SocketState) => void) => Wire;

type SocketLike = {
  readyState: number;
  onopen: ((ev: unknown) => void) | null;
  onclose: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  send(data: string): void;
  close(): void;
};

export function webSocketDial(url: string, make: (url: string) => SocketLike = (u) => new WebSocket(u) as unknown as SocketLike): Dial {
  return (onEnvelope, onState) => {
    let socket: SocketLike | null = null;
    let tries = 0;
    let closed = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const open = () => {
      onState("connecting");
      const s = make(url);
      socket = s;
      s.onopen = () => {
        tries = 0;
        onState("open");
      };
      s.onmessage = (ev) => {
        if (typeof ev.data !== "string") return;
        try {
          onEnvelope(JSON.parse(ev.data) as ServerEnvelope);
        } catch {
          return;
        }
      };
      s.onclose = () => {
        if (socket !== s) return;
        socket = null;
        if (closed) return;
        onState("closed");
        timer = setTimeout(() => {
          timer = null;
          open();
        }, RECONNECT_MS[Math.min(tries++, RECONNECT_MS.length - 1)]);
      };
    };
    open();
    return {
      send(message) {
        if (!socket || socket.readyState !== 1) return false;
        try {
          socket.send(JSON.stringify(message));
          return true;
        } catch {
          return false;
        }
      },
      retry() {
        if (closed || socket || !timer) return;
        clearTimeout(timer);
        timer = null;
        tries = 0;
        open();
      },
      close() {
        closed = true;
        if (timer) clearTimeout(timer);
        socket?.close();
      },
    };
  };
}

export function socketUrl(loc: { protocol: string; host: string }): string {
  return `${loc.protocol === "https:" ? "wss" : "ws"}://${loc.host}/ws`;
}
