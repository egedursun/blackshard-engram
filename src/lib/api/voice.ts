import { call, pcmBytes, subscribe, upload } from "./core";
import type { DownloadProgress } from "./entries";

export interface VoiceModelStatus {
  ready: boolean;
  downloadedBytes: number;
  expectedBytes: number;
  downloading: boolean;
  runtimeAvailable: boolean;
  requiredBytes: number;
  freeBytes: number | null;
}

export interface VoiceClone {
  referenceText: string;
  durationMs: number;
  sourceKind: "recording" | "answer" | "memory";
  sourceKey: string | null;
  clipStartMs: number;
  sourceDurationMs: number;
  createdAt: number;
  path: string;
}

export interface VoiceSample {
  id: string;
  text: string;
  durationMs: number;
  createdAt: number;
  path: string;
}

export interface SynthesisSegment {
  index: number;
  total: number;
  path: string;
  durationMs: number;
}

export const voiceApi = {
  voiceModelStatus: () => call<VoiceModelStatus>("voice_model_status"),
  downloadVoiceModel: () => call<VoiceModelStatus>("download_voice_model"),
  onVoiceModelProgress: (handler: (p: DownloadProgress) => void) => subscribe<DownloadProgress>("voice-model://download-progress", handler),
  onVoiceSynthesisProgress: (handler: (p: SynthesisSegment) => void) => subscribe<SynthesisSegment>("voice://synthesis-progress", handler),
  getVoiceClone: () => call<VoiceClone | null>("get_voice_clone"),
  saveVoiceCloneRecording: (samples: Float32Array, referenceText: string) =>
    upload<VoiceClone>("save_voice_clone_recording", () => pcmBytes(samples), {
      headers: { "x-reference-text": encodeURIComponent(referenceText) },
      preview: { referenceText, durationMs: (samples.length / 16) | 0 },
    }),
  createVoiceCloneFromEntry: (kind: "answer" | "memory", key: string) => call<VoiceClone>("create_voice_clone_from_entry", { kind, key }),
  deleteVoiceClone: () => call<void>("delete_voice_clone"),
  listVoiceSamples: () => call<VoiceSample[]>("list_voice_samples"),
  synthesizeVoice: (text: string) => call<VoiceSample>("synthesize_voice", { text }),
  cancelVoice: () => call<void>("cancel_voice"),
  deleteVoiceSample: (id: string) => call<void>("delete_voice_sample", { id }),
  voiceAudioPeaks: (target: string, bins: number) => call<number[]>("voice_audio_peaks", { target, bins }),
};
