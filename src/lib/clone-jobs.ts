import { useSyncExternalStore } from "react";

import { api, type FaceClone, type FaceJobProgress, type SynthesisSegment, type VoiceSample } from "@/lib/api";
import { subscribe } from "@/lib/use-transfer";
import { setBrainActivity } from "@/brain/live";

export interface SynthesisJob {
  text: string;
  startedAt: number;
  chunk: { done: number; total: number; at: number } | null;
  segments: SynthesisSegment[];
  cancelling: boolean;
  runId: number;
}

export interface FaceJob {
  startedAt: number;
  progress: FaceJobProgress | null;
  cancelling: boolean;
}

export interface CloneJobsState {
  synthesis: SynthesisJob | null;
  synthesisError: unknown;
  synthesisDraft: string;
  finishedSampleId: string | null;
  face: FaceJob | null;
  faceError: unknown;
  finishedFaceAt: number | null;
}

interface Handlers {
  onSample: (sample: VoiceSample) => void;
  onFaceCreated: (clone: FaceClone) => void;
}

const INITIAL: CloneJobsState = {
  synthesis: null,
  synthesisError: null,
  synthesisDraft: "",
  finishedSampleId: null,
  face: null,
  faceError: null,
  finishedFaceAt: null,
};

let state: CloneJobsState = INITIAL;
let generation = 0;
let runCounter = 0;
let handlers: Handlers | null = null;
const pending: ((h: Handlers) => void)[] = [];
const listeners = new Set<() => void>();

function set(patch: Partial<CloneJobsState>) {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}

function deliver(fn: (h: Handlers) => void) {
  if (handlers) fn(handlers);
  else pending.push(fn);
}

export function registerCloneJobHandlers(next: Handlers): () => void {
  handlers = next;
  while (pending.length > 0) pending.shift()?.(next);
  return () => {
    if (handlers === next) handlers = null;
  };
}

export function resetCloneJobs() {
  generation += 1;
  if (state.synthesis) void api.cancelVoice().catch(() => undefined);
  if (state.face) {
    void api.cancelFace().catch(() => undefined);
    setBrainActivity("face", false);
  }
  pending.length = 0;
  set(INITIAL);
}

export function setSynthesisDraft(text: string) {
  set({ synthesisDraft: text });
}

export function clearSynthesisError() {
  set({ synthesisError: null });
}

export function acknowledgeSample() {
  if (state.finishedSampleId !== null) set({ finishedSampleId: null });
}

export async function startSynthesis(text: string) {
  if (state.synthesis || !text) return;
  const owner = generation;
  runCounter += 1;
  const unlisten = subscribe(
    api.onVoiceSynthesisProgress((p) => {
      const job = state.synthesis;
      if (owner !== generation || !job) return;
      set({
        synthesis: {
          ...job,
          chunk: { done: p.index, total: p.total, at: Date.now() },
          segments: job.segments.some((s) => s.index === p.index) ? job.segments : [...job.segments, p],
        },
      });
    }),
  );
  set({ synthesis: { text, startedAt: Date.now(), chunk: null, segments: [], cancelling: false, runId: runCounter }, synthesisError: null, finishedSampleId: null });
  try {
    const sample = await api.synthesizeVoice(text);
    if (owner !== generation) return;
    deliver((h) => h.onSample(sample));
    set({ synthesis: null, finishedSampleId: sample.id });
  } catch (err) {
    if (owner !== generation) return;
    set({ synthesis: null, synthesisError: err });
  } finally {
    unlisten();
  }
}

export function cancelSynthesis() {
  const job = state.synthesis;
  if (!job || job.cancelling) return;
  set({ synthesis: { ...job, cancelling: true } });
  void api.cancelVoice().catch(() => {
    if (state.synthesis) set({ synthesis: { ...state.synthesis, cancelling: false } });
  });
}

export function clearFaceError() {
  set({ faceError: null });
}

export function acknowledgeFace() {
  if (state.finishedFaceAt !== null) set({ finishedFaceAt: null });
}

export async function startFaceCreation(bytes: Uint8Array, source: "camera" | "upload" | "profile") {
  if (state.face) return;
  const owner = generation;
  const unlisten = subscribe(
    api.onFaceProgress((p) => {
      if (owner !== generation || !state.face || p.job !== "avatar") return;
      set({ face: { ...state.face, progress: p } });
    }),
  );
  set({ face: { startedAt: Date.now(), progress: null, cancelling: false }, faceError: null, finishedFaceAt: null });
  setBrainActivity("face", true);
  try {
    const clone = await api.createFaceClone(bytes, source);
    if (owner !== generation) return;
    deliver((h) => h.onFaceCreated(clone));
    set({ face: null, finishedFaceAt: Date.now() });
  } catch (err) {
    if (owner !== generation) return;
    set({ face: null, faceError: err });
  } finally {
    unlisten();
    if (owner === generation) setBrainActivity("face", false);
  }
}

export function cancelFaceCreation() {
  const job = state.face;
  if (!job || job.cancelling) return;
  set({ face: { ...job, cancelling: true } });
  void api.cancelFace().catch(() => {
    if (state.face) set({ face: { ...state.face, cancelling: false } });
  });
}

function subscribeStore(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function snapshot() {
  return state;
}

export function useCloneJobs(): CloneJobsState {
  return useSyncExternalStore(subscribeStore, snapshot, snapshot);
}
