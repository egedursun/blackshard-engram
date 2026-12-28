import { useEffect } from "react";

import type { PanelController } from "./controller";

export type Cue = "sent" | "received" | "approval" | "robots" | "wake";

type Note = { at: number; freq: number; dur: number; gain: number; type?: OscillatorType };

export const VOLUME = 0.05;

export const CUES: Record<Cue, Note[]> = {
  sent: [{ at: 0, freq: 880, dur: 0.07, gain: 0.5, type: "sine" }],
  received: [
    { at: 0, freq: 660, dur: 0.12, gain: 0.55, type: "sine" },
    { at: 0.09, freq: 990, dur: 0.16, gain: 0.45, type: "sine" },
  ],
  approval: [
    { at: 0, freq: 740, dur: 0.14, gain: 0.6, type: "triangle" },
    { at: 0.18, freq: 740, dur: 0.14, gain: 0.6, type: "triangle" },
  ],
  robots: [
    { at: 0, freq: 520, dur: 0.06, gain: 0.45, type: "square" },
    { at: 0.08, freq: 780, dur: 0.06, gain: 0.4, type: "square" },
    { at: 0.16, freq: 1040, dur: 0.08, gain: 0.35, type: "square" },
  ],
  wake: [
    { at: 0, freq: 523, dur: 0.22, gain: 0.5, type: "sine" },
    { at: 0.14, freq: 659, dur: 0.22, gain: 0.45, type: "sine" },
    { at: 0.28, freq: 784, dur: 0.3, gain: 0.4, type: "sine" },
  ],
};

type AudioCtor = new () => AudioContext;

export class SoundPlayer {
  private ctx: AudioContext | null = null;
  private last = new Map<Cue, number>();
  constructor(private win: { AudioContext?: AudioCtor; webkitAudioContext?: AudioCtor } | null) {}

  private context(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const Ctor = this.win?.AudioContext ?? this.win?.webkitAudioContext;
    if (!Ctor) return null;
    try {
      this.ctx = new Ctor();
    } catch {
      this.ctx = null;
    }
    return this.ctx;
  }

  play(cue: Cue): boolean {
    const now = Date.now();
    if (now - (this.last.get(cue) ?? 0) < 600) return false;
    this.last.set(cue, now);
    const ctx = this.context();
    if (!ctx) return false;
    if (ctx.state !== "running" && ctx.state !== "closed") void ctx.resume().catch(() => undefined);
    const start = ctx.currentTime + 0.01;
    for (const n of CUES[cue]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = n.type ?? "sine";
      osc.frequency.value = n.freq;
      const t = start + n.at;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(VOLUME * n.gain, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + n.dur);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + n.dur + 0.02);
    }
    return true;
  }
}

export const sounds = {
  enabled: true,
  player: null as SoundPlayer | null,
  play(cue: Cue): boolean {
    if (!this.enabled) return false;
    this.player ??= new SoundPlayer(typeof window === "undefined" ? null : (window as unknown as { AudioContext?: AudioCtor; webkitAudioContext?: AudioCtor }));
    return this.player.play(cue);
  },
  preview(cue: Cue): boolean {
    return this.play(cue);
  },
};

export function useSounds(c: PanelController): void {
  useEffect(() => {
    let open = false;
    let approvals = c.state.approvals.length;
    let sending = c.ui.sending;
    const seen = new Map<number, string>();
    let selected = c.state.selected;
    let loading = c.ui.loadingMessages;
    const seed = () => {
      seen.clear();
      for (const m of c.state.messages) seen.set(m.message_id, m.status);
    };
    seed();
    const check = () => {
      if (c.state.phase === "open" && !open) {
        open = true;
        void c.api.preferences().then(
          (p) => (sounds.enabled = p.sound),
          () => undefined,
        );
      }
      if (c.state.phase !== "open") open = false;
      if (c.ui.sending && !sending) sounds.play("sent");
      sending = c.ui.sending;
      if (c.state.approvals.length > approvals) sounds.play("approval");
      approvals = c.state.approvals.length;
      if (c.state.selected !== selected || loading || c.ui.loadingMessages) {
        selected = c.state.selected;
        loading = c.ui.loadingMessages;
        seed();
        return;
      }
      for (const m of c.state.messages) {
        const before = seen.get(m.message_id);
        seen.set(m.message_id, m.status);
        if (before === m.status) continue;
        if (before === undefined) {
          if (m.role === "robots" && m.origin !== "robot_message") sounds.play("robots");
          continue;
        }
        if (m.role === "agent" && m.status === "done") {
          const self = c.state.conversations.find((x) => x.conversation_id === m.conversation_id)?.self_started ?? false;
          sounds.play(self ? "wake" : "received");
        }
      }
    };
    return c.subscribe(check);
  }, [c]);
}
