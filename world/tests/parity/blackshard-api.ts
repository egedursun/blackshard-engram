export const opened: string[] = [];

let failing = false;

export function failNext(): void {
  failing = true;
}

type Call = (...args: unknown[]) => Promise<unknown>;

export const asked: { name: string; args: unknown[] }[] = [];

export const answers: Record<string, (...args: unknown[]) => unknown> = {};

export function resetAnswers(): void {
  for (const k of Object.keys(answers)) delete answers[k];
  asked.length = 0;
}

const calls = new Map<string, Call>();

export const api: Record<string, Call> = new Proxy({} as Record<string, Call>, {
  get(target, key: string) {
    if (key in target) return target[key];
    if (!calls.has(key))
      calls.set(key, async (...args: unknown[]) => {
        asked.push({ name: key, args });
        const answer = answers[key];
        if (answer) return answer(...args);
        if (key === "openExternal") {
          if (failing) {
            failing = false;
            throw new Error("not opened");
          }
          opened.push(String(args[0]));
        }
        if (/^on[A-Z]/.test(key)) return () => undefined;
        return undefined;
      });
    return calls.get(key);
  },
});

export function fileUrl(path: string): string {
  return path.startsWith("/") && typeof window !== "undefined" && window.location.protocol.startsWith("http") ? path : `blackshard-file://${path}`;
}

export function toBackendError(e: unknown): { code: string; message: string } {
  return { code: "unknown", message: e instanceof Error ? e.message : String(e) };
}
