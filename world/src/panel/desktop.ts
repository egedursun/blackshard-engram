import type { Notify } from "./controller";

export const LAST_CONNECTION_KEY = "engram-world-connection";
export const SESSION_KEY_PREFIX = "engram-world-key:";
export const FORGET_KEY_CODES: readonly string[] = ["invalid_key", "key_invalidated", "key_expired", "unknown_connection"];

export type Invoke = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

export type Keys = {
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
    read: async (connection) => storage()?.getItem(at(connection)) ?? null,
    store: async (connection, key) => storage()?.setItem(at(connection), key),
    clear: async (connection) => storage()?.removeItem(at(connection)),
  };
}

export function desktopNotify(invoke: Invoke): Notify {
  return (title, body) => {
    void invoke("screen_notify", { title, body }).catch(() => {});
  };
}

export function desktopPermission(invoke: Invoke): () => void {
  return () => {
    void invoke("screen_notify_permission").catch(() => {});
  };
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

export type Shell = { keys: Keys; notify?: Notify; askPermission?: () => void; admin?: AdminHeaders };

export function shellFor(win: Window): Shell {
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
  return { keys: desktopKeys(invoke), notify: desktopNotify(invoke), askPermission: desktopPermission(invoke), admin: desktopAdmin(invoke) };
}
