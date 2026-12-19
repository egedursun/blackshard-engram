import { useSyncExternalStore } from "react";

export type LeaveKind = "lock" | "quit";

export interface LeaveRequest {
  kind: LeaveKind;
  profiles: string[];
  proceed: () => Promise<void>;
  cancel: (reason: unknown) => void;
}

let current: LeaveRequest | null = null;
const listeners = new Set<() => void>();

function set(next: LeaveRequest | null) {
  current = next;
  for (const listener of listeners) listener();
}

export function useLeaveRequest(): LeaveRequest | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
  );
}

export function finishLeave() {
  set(null);
}

export async function leaveAfterSync(kind: LeaveKind, start: () => Promise<string[]>, proceed: () => Promise<void>): Promise<void> {
  let profiles: string[] = [];
  try {
    profiles = await start();
  } catch {
    profiles = [];
  }
  if (profiles.length === 0) return proceed();
  return new Promise<void>((resolve, reject) => {
    set({
      kind,
      profiles,
      proceed: async () => {
        await proceed();
        resolve();
      },
      cancel: (reason) => {
        set(null);
        reject(reason);
      },
    });
  });
}
