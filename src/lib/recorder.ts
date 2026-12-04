import { MAX_DURATION_MS_CLIENT, SAMPLE_RATE } from "@/lib/constants";
import { microphoneDeniedMessage } from "@/lib/platform";
import { t } from "@/i18n";

export interface RecorderTick {
  elapsedMs: number;
  history: number[];
}

const HISTORY_LENGTH = 120;

export interface RecorderOptions {
  onTick: (tick: RecorderTick) => void;
  onLimitReached: () => void;
}

export class PcmRecorder {
  private context: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private worklet: AudioWorkletNode | null = null;
  private chunks: Float32Array[] = [];
  private sampleCount = 0;
  private tickTimer: number | null = null;
  private options: RecorderOptions | null = null;
  private tickPeak = 0;
  private history: number[] = [];
  private session = 0;
  private starting = false;
  private limitHit = false;

  get isRecording(): boolean {
    return this.context !== null;
  }

  async start(options: RecorderOptions): Promise<void> {
    if (this.isRecording || this.starting) throw new Error(t.ui.mic.alreadyRecording);
    this.starting = true;
    try {
      await this.open(options);
    } finally {
      this.starting = false;
    }
  }

  private async open(options: RecorderOptions): Promise<void> {
    const session = ++this.session;
    this.options = options;

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch (err) {
      const name = err instanceof DOMException ? err.name : "";
      if (name === "NotAllowedError" || name === "SecurityError") {
        throw new Error(
          microphoneDeniedMessage(),
        );
      }
      if (name === "NotFoundError") {
        throw new Error(t.ui.mic.notFound);
      }
      throw new Error(t.ui.mic.busy);
    }
    if (session !== this.session) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }

    let context: AudioContext | null = null;
    try {
      context = new AudioContext({ sampleRate: SAMPLE_RATE });
      await context.audioWorklet.addModule(`${import.meta.env.BASE_URL}pcm-capture.worklet.js`);
      if (session !== this.session) {
        stream.getTracks().forEach((track) => track.stop());
        await context.close().catch(() => undefined);
        return;
      }
      const source = context.createMediaStreamSource(stream);
      const worklet = new AudioWorkletNode(context, "pcm-capture", {
        numberOfInputs: 1,
        numberOfOutputs: 0,
        channelCount: 1,
      });
      worklet.port.onmessage = (event: MessageEvent<Float32Array>) => this.onChunk(event.data);
      source.connect(worklet);

      this.stream = stream;
      this.context = context;
      this.worklet = worklet;
      this.chunks = [];
      this.sampleCount = 0;
      this.tickPeak = 0;
      this.history = [];
      this.limitHit = false;
      this.tickTimer = window.setInterval(() => this.emitTick(), 100);
    } catch (err) {
      stream.getTracks().forEach((track) => track.stop());
      await context?.close().catch(() => undefined);
      if (session === this.session) this.options = null;
      throw err instanceof Error ? err : new Error(t.ui.mic.engineFailed);
    }
  }

  async stop(): Promise<Float32Array> {
    const samples = this.collect();
    await this.teardown();
    return samples;
  }

  async cancel(): Promise<void> {
    this.chunks = [];
    this.sampleCount = 0;
    await this.teardown();
  }

  private onChunk(chunk: Float32Array) {
    if (!this.options) return;
    if (this.sampleCount + chunk.length > (MAX_DURATION_MS_CLIENT * SAMPLE_RATE) / 1000) {
      if (!this.limitHit) {
        this.limitHit = true;
        this.options.onLimitReached();
      }
      return;
    }
    this.chunks.push(chunk);
    this.sampleCount += chunk.length;

    let peak = 0;
    for (let i = 0; i < chunk.length; i++) {
      const v = Math.abs(chunk[i]);
      if (v > peak) peak = v;
    }
    this.tickPeak = Math.max(this.tickPeak, peak);
  }

  private emitTick() {
    if (!this.options) return;
    this.history.push(this.tickPeak);
    if (this.history.length > HISTORY_LENGTH) this.history.shift();
    this.tickPeak = 0;
    this.options.onTick({
      elapsedMs: (this.sampleCount * 1000) / SAMPLE_RATE,
      history: [...this.history],
    });
  }

  private collect(): Float32Array {
    const out = new Float32Array(this.sampleCount);
    let offset = 0;
    for (const chunk of this.chunks) {
      out.set(chunk, offset);
      offset += chunk.length;
    }
    this.chunks = [];
    this.sampleCount = 0;
    return out;
  }

  private async teardown() {
    this.session += 1;
    if (this.tickTimer !== null) {
      window.clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
    if (this.worklet) {
      this.worklet.port.onmessage = null;
      this.worklet.disconnect();
      this.worklet = null;
    }
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
    if (this.context) {
      const ctx = this.context;
      this.context = null;
      await ctx.close().catch(() => undefined);
    }
    this.options = null;
    this.tickPeak = 0;
    this.history = [];
  }
}
