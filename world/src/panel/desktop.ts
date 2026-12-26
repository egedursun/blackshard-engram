import type { BodyType } from "../character/outfit";
import type { Api } from "./client";
import type { Notify } from "./controller";
import type { Lang } from "./strings";

export const LAST_CONNECTION_KEY = "engram-world-connection";
export const SESSION_KEY_PREFIX = "engram-world-key:";
export const BODY_KEY_PREFIX = "engram-world-body:";
export const OPEN_EVENT = "engram-open";
export const OPEN_PARAM = "conversation";
export const WORDS = {
  permissionOff: {
    tr: { title: "Bildirimler kapalı", body: "Engram World'ün bildirimleri sistem ayarlarında kapalı. Görmek için Sistem Ayarları › Bildirimler › Engram World'den aç." },
    en: { title: "Notifications are off", body: "Engram World's notifications are turned off in the system settings. Turn them on in System Settings › Notifications › Engram World to see them." },
  },
  permissionOffWindows: {
    tr: { title: "Bildirimler kapalı", body: "Engram World'ün bildirimleri Windows ayarlarında kapalı. Görmek için Ayarlar › Sistem › Bildirimler'den Engram World'ü aç." },
    en: { title: "Notifications are off", body: "Engram World's notifications are turned off in the Windows settings. Turn on Engram World in Settings › System › Notifications to see them." },
  },
  permissionOffLinux: {
    tr: { title: "Bildirimler kapalı", body: "Bu masaüstünde bildirimleri gösterecek bir hizmet bulunamadı ya da bildirimler kapalı. Masaüstünün bildirim ayarlarını aç ve Engram World'e izin ver." },
    en: { title: "Notifications are off", body: "This desktop has no notification service running, or its notifications are turned off. Open your desktop's notification settings and allow Engram World." },
  },
  keyNotKept: {
    tr: { title: "Anahtar saklanamadı", body: "API anahtarı anahtar deposuna yazılamadı. Bir dahaki açılışta yeniden girmen gerekecek." },
    en: { title: "The key was not kept", body: "The API key could not be written to the keychain. You will need to enter it again next time." },
  },
  keyNotRead: {
    tr: { title: "Saklı anahtar okunamadı", body: "Kayıtlı API anahtarı anahtar deposundan okunamadı. Girmek için anahtarını yeniden yaz." },
    en: { title: "The kept key could not be read", body: "The saved API key could not be read from the keychain. Enter your key again to sign in." },
  },
  keyNotCleared: {
    tr: { title: "Saklı anahtar silinemedi", body: "API anahtarı anahtar deposundan silinemedi. Gerekirse sistemin anahtar deposundan elle sil." },
    en: { title: "The kept key could not be removed", body: "The API key could not be removed from the keychain. Remove it by hand in the system keychain if you need to." },
  },
} as const;
export type Permission = "granted" | "denied" | "default" | "unknown";
export const FORGET_KEY_CODES: readonly string[] = ["key_invalidated", "unknown_connection"];
export const KEEP_KEY_CODES: readonly string[] = ["key_expired", "key_other_profile"];
export const SIGN_OUT_CODES: readonly string[] = ["key_invalidated", ...KEEP_KEY_CODES];

export type Invoke = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

export type KeyPlace = "keychain" | "session";

export type Keys = {
  place: KeyPlace;
  read(connection: number): Promise<string | null>;
  store(connection: number, key: string): Promise<void>;
  clear(connection: number): Promise<void>;
};

export type AdminHeaders = () => Promise<Record<string, string>>;

type Admin = { header: string; token: string } | null;

export function desktopBridge(win: Window | null | undefined): Invoke | null {
  const internals = (win as (Window & { __TAURI_INTERNALS__?: { invoke?: unknown } }) | null | undefined)?.__TAURI_INTERNALS__;
  const invoke = internals?.invoke;
  if (typeof invoke !== "function") return null;
  const call = invoke as (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
  return <T>(cmd: string, args?: Record<string, unknown>) => call.call(internals, cmd, args) as Promise<T>;
}

export function desktopKeys(invoke: Invoke): Keys {
  return {
    place: "keychain",
    read: async (connection) => (await invoke<string | null>("screen_key_read", { connection })) ?? null,
    store: async (connection, key) => {
      await invoke("screen_key_store", { connection, key });
    },
    clear: async (connection) => {
      await invoke("screen_key_clear", { connection });
    },
  };
}

export function sessionKeys(storage: () => Storage | undefined): Keys {
  const at = (connection: number) => `${SESSION_KEY_PREFIX}${connection}`;
  return {
    place: "session",
    read: async (connection) => storage()?.getItem(at(connection)) ?? null,
    store: async (connection, key) => storage()?.setItem(at(connection), key),
    clear: async (connection) => storage()?.removeItem(at(connection)),
  };
}

export function desktopNotify(invoke: Invoke): Notify {
  return (title, body, conversation) => {
    void invoke("screen_notify", { title, body, conversation: conversation ?? null }).catch(() => {});
  };
}

export function desktopPermission(invoke: Invoke, onDenied: () => void = () => {}): () => void {
  return () => {
    void invoke<Permission>("screen_notify_permission").then(
      (state) => {
        if (state === "denied") onDenied();
      },
      () => {},
    );
  };
}

export type Autostart = { state: "on" | "needs_approval" | "off_in_system" | "failed" | "signed_only" | "not_in_dev" | "unsupported"; reason?: string };

export function desktopAutostart(invoke: Invoke): (retry?: boolean) => Promise<Autostart | null> {
  return (retry = false) => invoke<Autostart>("screen_autostart", { retry }).then(
    (state) => state,
    () => null,
  );
}

export function desktopLanguage(invoke: Invoke): (lang: Lang) => void {
  let last: Lang | undefined;
  return (lang) => {
    if (lang === last) return;
    last = lang;
    void invoke("screen_language", { lang }).catch(() => {
      last = undefined;
    });
  };
}

export function desktopWorld(invoke: Invoke): (world: number | null) => void {
  let last: number | null | undefined;
  return (world) => {
    if (world === last) return;
    last = world;
    void invoke("screen_world", { world }).catch(() => {});
  };
}

export type KeyTrouble = "keyNotRead" | "keyNotCleared";

export function withKeyCleanup(api: Api, keys: Keys, onTrouble: (trouble: KeyTrouble) => void = () => {}): Api {
  return {
    ...api,
    async removeConnection(id) {
      await api.removeConnection(id);
      await keys.clear(id).catch(() => onTrouble("keyNotCleared"));
    },
  };
}

export async function forgetKept(win: Window | null | undefined, keys: Keys, onTrouble: (trouble: KeyTrouble) => void = () => {}): Promise<void> {
  const connection = lastConnection(win);
  if (connection !== null) await keys.clear(connection).catch(() => onTrouble("keyNotCleared"));
  try {
    win?.localStorage.removeItem(LAST_CONNECTION_KEY);
  } catch {
    void 0;
  }
}

export function openRequests(win: Window, onOpen: (conversation: number) => void): () => void {
  const asked = Number(new URLSearchParams(win.location.search).get(OPEN_PARAM));
  if (Number.isInteger(asked) && asked > 0) onOpen(asked);
  const listener = (e: Event) => {
    const id = Number((e as CustomEvent<{ conversation?: number }>).detail?.conversation);
    if (Number.isInteger(id) && id > 0) onOpen(id);
  };
  win.addEventListener(OPEN_EVENT, listener);
  return () => win.removeEventListener(OPEN_EVENT, listener);
}

export type Platform = "mac" | "windows" | "linux";

export function platformOf(agent: string): Platform {
  if (/windows/i.test(agent)) return "windows";
  if (/linux|x11|wayland/i.test(agent) && !/android/i.test(agent)) return "linux";
  return "mac";
}

export function permissionWords(platform: Platform): keyof typeof WORDS {
  return platform === "windows" ? "permissionOffWindows" : platform === "linux" ? "permissionOffLinux" : "permissionOff";
}

export function words(lang: Lang, key: keyof typeof WORDS): { title: string; body: string } {
  return WORDS[key][lang];
}

export function desktopAdmin(invoke: Invoke): AdminHeaders {
  return () =>
    invoke<Admin>("screen_admin").then(
      (admin): Record<string, string> => (admin ? { [admin.header]: admin.token } : {}),
      () => ({}),
    );
}

export function lastConnection(win: Window | null | undefined): number | null {
  try {
    const v = Number(win?.localStorage.getItem(LAST_CONNECTION_KEY));
    return Number.isInteger(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}

export function rememberConnection(win: Window | null | undefined, connection: number): void {
  try {
    win?.localStorage.setItem(LAST_CONNECTION_KEY, String(connection));
  } catch {
    void 0;
  }
}

export function rememberedBody(win: Window | null | undefined, connection: number): BodyType | null {
  try {
    const v = win?.localStorage.getItem(`${BODY_KEY_PREFIX}${connection}`);
    return v === "male" || v === "female" ? v : null;
  } catch {
    return null;
  }
}

export function rememberBody(win: Window | null | undefined, connection: number, body: BodyType): void {
  try {
    win?.localStorage.setItem(`${BODY_KEY_PREFIX}${connection}`, body);
  } catch {
    void 0;
  }
}

export type Opener = (url: string) => Promise<boolean>;

export function desktopOpener(invoke: Invoke): Opener {
  return (url) => invoke("screen_open_link", { url }).then(
    () => true,
    () => false,
  );
}

export type Shell = { keys: Keys; notify?: Notify; askPermission?: () => void; admin?: AdminHeaders; world?: (world: number | null) => void; language?: (lang: Lang) => void; opener?: Opener; autostart?: (retry?: boolean) => Promise<Autostart | null> };

export function shellFor(win: Window, onDenied: () => void = () => {}): Shell {
  const invoke = desktopBridge(win);
  if (!invoke) {
    return {
      keys: sessionKeys(() => {
        try {
          return win.sessionStorage;
        } catch {
          return undefined;
        }
      }),
    };
  }
  return { keys: desktopKeys(invoke), notify: desktopNotify(invoke), askPermission: desktopPermission(invoke, onDenied), admin: desktopAdmin(invoke), world: desktopWorld(invoke), language: desktopLanguage(invoke), opener: desktopOpener(invoke), autostart: desktopAutostart(invoke) };
}
