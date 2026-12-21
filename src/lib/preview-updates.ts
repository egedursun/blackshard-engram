import type { UpdateStatus } from "@/lib/api";
import { APP_VERSION } from "@/lib/version";

export const NOT_UPDATES = Symbol("not updates");

const EVENT = "updates://status";
const NEXT = "0.6.0";
const NOTES = "Hafıza daha sakin akıyor.\nSohbet uzun konuşmalarda yolunu kaybetmiyor.\nTelefon masaüstünü daha çabuk buluyor.";
const SIZE = 182_000_000;
const PAGE = "https://github.com/egedursun/blackshard-engram/releases/latest";

const mode = new URLSearchParams(window.location.search).get("update") ?? "";

function initial(): UpdateStatus {
  const base: UpdateStatus = { current: APP_VERSION, phase: "current", managed: "official", selfUpdate: true, version: null, notes: null, page: PAGE, downloaded: 0, total: null, lastCheck: Date.now() - 42 * 60_000, failure: null, asked: false, deferred: false, waiting: null, installWhenReady: false };
  const found = { version: NEXT, notes: NOTES };
  switch (mode) {
    case "checking":
      return { ...base, phase: "checking", asked: true };
    case "ready":
      return { ...base, ...found, phase: "ready", downloaded: SIZE, total: SIZE };
    case "busy":
      return { ...base, ...found, phase: "ready", downloaded: SIZE, total: SIZE, waiting: "engrave" };
    case "installing":
      return { ...base, ...found, phase: "installing", downloaded: SIZE, total: SIZE };
    case "downloading":
      return { ...base, ...found, phase: "downloading", downloaded: Math.round(SIZE * 0.42), total: SIZE };
    case "available":
      return { ...base, ...found, phase: "available", selfUpdate: false };
    case "error":
      return { ...base, phase: "failed", failure: "offline", asked: true };
    case "signature":
      return { ...base, phase: "failed", failure: "signature", asked: true };
    case "installfail":
      return { ...base, ...found, phase: "ready", failure: "disk", asked: true, downloaded: SIZE, total: SIZE };
    case "installerror":
      return { ...base, ...found, phase: "ready", failure: "install", asked: true, downloaded: SIZE, total: SIZE };
    case "off":
      return { ...base, phase: "off", managed: "off", lastCheck: null, page: null };
    case "org":
      return { ...base, ...found, phase: "available", managed: "organization", selfUpdate: false, page: null };
    case "unconfigured":
      return { ...base, phase: "off", managed: "unconfigured", lastCheck: null, page: null };
    default:
      return base;
  }
}

let status = initial();

function later(emit: (event: string, payload: unknown) => void, ms: number, patch: Partial<UpdateStatus>) {
  setTimeout(() => {
    status = { ...status, ...patch };
    emit(EVENT, status);
  }, ms);
}

function check(emit: (event: string, payload: unknown) => void, install: boolean): UpdateStatus {
  if (status.managed === "off" || status.managed === "unconfigured" || ["checking", "downloading", "ready", "installing"].includes(status.phase)) return status;
  if (!status.selfUpdate) {
    status = { ...status, phase: "checking", asked: true, failure: null };
    later(emit, 900, { phase: "available", version: NEXT, notes: NOTES, lastCheck: Date.now() });
    return status;
  }
  status = { ...status, phase: "checking", asked: true, failure: null };
  later(emit, 900, { phase: "downloading", version: NEXT, notes: NOTES, downloaded: 0, total: SIZE, lastCheck: Date.now() });
  later(emit, 1600, { downloaded: Math.round(SIZE * 0.5) });
  later(emit, 2400, install ? { phase: "installing", downloaded: SIZE } : { phase: "ready", downloaded: SIZE });
  return status;
}

export function updatesPreview(cmd: string, emit: (event: string, payload: unknown) => void): unknown {
  switch (cmd) {
    case "updates_status":
      return status;
    case "updates_check":
      return check(emit, false);
    case "updates_install":
      if (status.phase === "ready" && !status.waiting) {
        status = { ...status, phase: "installing", deferred: false, failure: null };
        return status;
      }
      status = { ...status, installWhenReady: true, deferred: false };
      return status.phase === "ready" ? status : check(emit, true);
    case "updates_later":
      status = { ...status, deferred: true, installWhenReady: false };
      return status;
    default:
      return NOT_UPDATES;
  }
}
