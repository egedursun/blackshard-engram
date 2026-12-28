export type UnlistenFn = () => void;

export async function invoke(): Promise<undefined> {
  return undefined;
}

export function convertFileSrc(path: string): string {
  return `blackshard-file://${path}`;
}

export async function listen(): Promise<UnlistenFn> {
  return () => undefined;
}

export async function emit(): Promise<void> {}

export function getCurrentWindow() {
  return { listen: async () => () => undefined, onFocusChanged: async () => () => undefined };
}
