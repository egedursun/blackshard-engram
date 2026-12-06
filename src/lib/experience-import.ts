import { useSyncExternalStore } from "react";

import { api, toBackendError, type PickedFile } from "@/lib/api";
import { todayIso } from "@/lib/experiences";

export interface ImportRow extends PickedFile {
  pickedDate: string;
  pickedTime: string;
  state: "idle" | "saving" | "done" | "error";
  message: string | null;
}

export interface FileSession {
  kind: "files";
  rows: ImportRow[];
  duplicates: ReadonlySet<string>;
  running: boolean;
  stopping: boolean;
  created: string[];
  failed: number;
  shown: boolean;
}

export interface PasteSession {
  kind: "paste";
  text: string;
  date: string;
  time: string;
  saving: boolean;
  error: string | null;
  shown: boolean;
}

export type ImportSession = FileSession | PasteSession;

interface State {
  session: ImportSession | null;
  imported: string[] | null;
}

let state: State = { session: null, imported: null };
let generation = 0;
const listeners = new Set<() => void>();

function set(next: Partial<State>) {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

function patchFiles(change: (session: FileSession) => FileSession) {
  if (state.session?.kind === "files") set({ session: change(state.session) });
}

function patchPasteSession(change: (session: PasteSession) => PasteSession) {
  if (state.session?.kind === "paste") set({ session: change(state.session) });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useExperienceImport(): State {
  return useSyncExternalStore(subscribe, () => state);
}

function busy(session: ImportSession | null) {
  return session !== null && (session.kind === "files" ? session.running : session.saving);
}

export function openFiles(files: PickedFile[], knownSources: ReadonlySet<string>) {
  if (busy(state.session)) return;
  const seen = new Set<string>();
  const unique = files.filter((f) => !seen.has(f.path) && Boolean(seen.add(f.path)));
  set({
    session: {
      kind: "files",
      rows: unique.map((f) => ({ ...f, pickedDate: f.date ?? todayIso(), pickedTime: f.time ?? "", state: "idle", message: null })),
      duplicates: new Set(unique.filter((f) => knownSources.has(f.name)).map((f) => f.path)),
      running: false,
      stopping: false,
      created: [],
      failed: 0,
      shown: true,
    },
  });
}

export function openPaste() {
  if (busy(state.session)) {
    showImport();
    return;
  }
  if (state.session?.kind === "paste") {
    showImport();
    return;
  }
  set({ session: { kind: "paste", text: "", date: todayIso(), time: "", saving: false, error: null, shown: true } });
}

export function showImport() {
  if (state.session && !state.session.shown) set({ session: { ...state.session, shown: true } });
}

export function leaveImport() {
  const session = state.session;
  if (!session) return;
  if (busy(session) || (session.kind === "paste" && session.text.trim())) set({ session: { ...session, shown: false } });
  else set({ session: null });
}

export function closeImport() {
  if (!busy(state.session)) set({ session: null });
}

export function patchRow(path: string, change: Partial<ImportRow>) {
  patchFiles((s) => ({ ...s, rows: s.rows.map((r) => (r.path === path ? { ...r, ...change } : r)) }));
}

export function patchPaste(change: Partial<Pick<PasteSession, "text" | "date" | "time">>) {
  patchPasteSession((s) => ({ ...s, ...change, error: null }));
}

export function stopImport() {
  patchFiles((s) => (s.running ? { ...s, stopping: true } : s));
}

export function takeImported(): string[] | null {
  const ids = state.imported;
  if (ids) set({ imported: null });
  return ids;
}

export async function runImport() {
  const session = state.session;
  if (session?.kind !== "files" || session.running) return;
  const owner = generation;
  const queue = session.rows.filter((r) => !r.error && r.state !== "done");
  patchFiles((s) => ({ ...s, running: true, stopping: false, failed: 0 }));
  for (const row of queue) {
    if (owner !== generation || state.session?.kind !== "files" || state.session.stopping) break;
    const current = state.session.rows.find((r) => r.path === row.path) ?? row;
    patchRow(row.path, { state: "saving", message: null });
    try {
      const ids = await api.experienceImportFile(current.path, current.pickedDate, current.pickedTime || null);
      if (owner !== generation) return;
      patchFiles((s) => ({ ...s, created: [...s.created, ...ids] }));
      patchRow(row.path, { state: "done" });
    } catch (err) {
      if (owner !== generation) return;
      patchFiles((s) => ({ ...s, failed: s.failed + 1 }));
      patchRow(row.path, { state: "error", message: toBackendError(err).message });
    }
  }
  if (owner !== generation || state.session?.kind !== "files") return;
  const done = state.session;
  if (done.created.length > 0 && done.failed === 0 && !done.stopping) set({ session: null, imported: done.shown ? done.created : null });
  else patchFiles((s) => ({ ...s, running: false, stopping: false }));
}

export async function savePaste() {
  const session = state.session;
  if (session?.kind !== "paste" || session.saving || !session.text.trim() || !session.date) return;
  const owner = generation;
  patchPasteSession((s) => ({ ...s, saving: true, error: null }));
  try {
    const id = await api.experienceImportText(session.text, session.date, session.time || null);
    if (owner !== generation) return;
    const shown = state.session?.shown ?? false;
    set({ session: null, imported: shown ? [id] : null });
  } catch (err) {
    if (owner !== generation) return;
    patchPasteSession((s) => ({ ...s, saving: false, error: toBackendError(err).message }));
  }
}

export function resetExperienceImport() {
  generation += 1;
  set({ session: null, imported: null });
}
