import { mockConvertFileSrc, mockIPC } from "@tauri-apps/api/mocks";

export type CommandArgs = Record<string, unknown> | undefined;
export type CommandHandler = (args: CommandArgs) => unknown;

const handlers = new Map<string, CommandHandler>();
const calls: { cmd: string; args: CommandArgs }[] = [];
const missed = new Set<string>();

export function installIpc(): void {
  mockIPC(
    (cmd, args) => {
      const payload = args as CommandArgs;
      calls.push({ cmd, args: payload });
      const handler = handlers.get(cmd);
      if (!handler) {
        missed.add(cmd);
        throw new Error(`no test handler for command "${cmd}"`);
      }
      return handler(payload);
    },
    { shouldMockEvents: true },
  );
  mockConvertFileSrc("macos");
}

export function onCommand(cmd: string, handler: CommandHandler | unknown): void {
  handlers.set(cmd, typeof handler === "function" ? (handler as CommandHandler) : () => handler);
}

export function onCommands(map: Record<string, CommandHandler | unknown>): void {
  for (const [cmd, handler] of Object.entries(map)) onCommand(cmd, handler);
}

export function commandCalls(cmd?: string): { cmd: string; args: CommandArgs }[] {
  return cmd ? calls.filter((c) => c.cmd === cmd) : [...calls];
}

export function missedCommands(): string[] {
  return [...missed];
}

export function resetIpc(): void {
  handlers.clear();
  calls.length = 0;
  missed.clear();
}
