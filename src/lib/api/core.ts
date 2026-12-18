import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

import { isPreview } from "@/lib/preview-flag";
import { t } from "@/i18n";

export type { UnlistenFn };

export interface Remote {
  call(cmd: string, args?: Record<string, unknown>): Promise<unknown>;
  upload(cmd: string, bytes: Uint8Array, headers?: Record<string, string>): Promise<unknown>;
  subscribe(event: string, handler: (payload: unknown) => void): Promise<UnlistenFn>;
  fileUrl(path: string): string;
  stage(file: Blob, name: string): Promise<string>;
}

let remote: Remote | null = null;

export function connectRemote(next: Remote): void {
  remote = next;
}

export function remoteLink(): Remote | null {
  return remote;
}

export class BackendError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "BackendError";
    this.code = code;
  }
}

function messageOf(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

export function toBackendError(err: unknown): BackendError {
  if (err instanceof BackendError) return err;
  if (typeof err === "string") return new BackendError("unknown", messageOf(err) ?? t.common.unknownError);
  if (typeof err === "object" && err !== null) {
    const e = err as { code?: unknown; message?: unknown; error?: unknown };
    const code = typeof e.code === "string" && e.code ? e.code : "unknown";
    return new BackendError(code, messageOf(e.message) ?? messageOf(e.error) ?? t.common.unknownError);
  }
  return new BackendError("unknown", t.common.unknownError);
}

export const loadPreview = import.meta.env.DEV ? () => import("@/lib/preview") : null;

async function previewCall(cmd: string, args?: Record<string, unknown>): Promise<unknown> {
  if (!loadPreview) throw new BackendError("unknown", t.common.unknownError);
  const { previewInvoke } = await loadPreview();
  return previewInvoke(cmd, args);
}

export async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  try {
    if (remote) return (await remote.call(cmd, args)) as T;
    if (isPreview) return (await previewCall(cmd, args)) as T;
    return await invoke<T>(cmd, args);
  } catch (err) {
    throw toBackendError(err);
  }
}

interface UploadOptions {
  headers?: Record<string, string>;
  preview?: Record<string, unknown> | (() => Promise<unknown>);
}

export async function upload<T>(cmd: string, body: () => Uint8Array | Promise<Uint8Array>, options: UploadOptions = {}): Promise<T> {
  try {
    if (remote) return (await remote.upload(cmd, await body(), options.headers)) as T;
    if (isPreview) {
      const { preview } = options;
      return (await (typeof preview === "function" ? preview() : previewCall(cmd, preview))) as T;
    }
    return await invoke<T>(cmd, await body(), options.headers ? { headers: options.headers } : undefined);
  } catch (err) {
    throw toBackendError(err);
  }
}

export function pcmBytes(samples: Float32Array): Uint8Array {
  return new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
}

export async function blobBytes(blob: Blob): Promise<Uint8Array> {
  return new Uint8Array(await blob.arrayBuffer());
}

export function subscribe<T>(event: string, handler: (payload: T) => void): Promise<UnlistenFn> {
  if (remote) return remote.subscribe(event, handler as (payload: unknown) => void);
  if (isPreview) return loadPreview ? loadPreview().then(({ previewListen }) => previewListen(event, handler as (payload: unknown) => void)) : Promise.resolve(() => undefined);
  return listen<T>(event, (e) => handler(e.payload));
}

export function fileUrl(path: string): string {
  if (!path) return "";
  if (remote) return remote.fileUrl(path);
  if (isPreview) return /^https?:\/\//.test(path) ? path : "";
  return convertFileSrc(path);
}

export async function openExternal(url: string): Promise<void> {
  if (isPreview || remote) {
    window.open(url, "_blank", "noopener,noreferrer");
    return;
  }
  const { openUrl } = await import("@tauri-apps/plugin-opener");
  await openUrl(url);
}

