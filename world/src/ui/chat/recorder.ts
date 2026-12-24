export type RecorderTick = { elapsedMs: number; levels: number[] };

export type RecorderFailure = "denied" | "missing" | "busy" | "unsupported";

export class RecorderError extends Error {
  reason: RecorderFailure;
  constructor(reason: RecorderFailure) {
    super(reason);
    this.reason = reason;
  }
}

export const MAX_RECORDING_MS = 5 * 60_000;
const STOP_WAIT_MS = 2_000;
const HISTORY = 48;
const TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"];

export function recordingType(can: (type: string) => boolean = (t) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(t)): string | null {
  return TYPES.find((t) => can(t)) ?? null;
}

export function extensionOf(type: string): string {
  if (type.startsWith("audio/ogg")) return "ogg";
  if (type.startsWith("audio/mp4")) return "m4a";
  return "webm";
}

export function canRecord(nav: Navigator | undefined = typeof navigator === "undefined" ? undefined : navigator): boolean {
  return !!nav?.mediaDevices?.getUserMedia && recordingType() !== null;
}

export class Recorder {
  private stream: MediaStream | null = null;
  private media: MediaRecorder | null = null;
  private context: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private chunks: Blob[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private started = 0;
  private levels: number[] = [];
  private type = "audio/webm";
  private starting = false;
  private generation = 0;

  get recording(): boolean {
    return this.media !== null;
  }

  get busy(): boolean {
    return this.starting || this.media !== null;
  }

  async start(onTick: (tick: RecorderTick) => void, onLimit: () => void): Promise<boolean> {
    if (this.busy) return false;
    const type = recordingType();
    if (!type || !navigator.mediaDevices?.getUserMedia) throw new RecorderError("unsupported");
    const generation = ++this.generation;
    this.starting = true;
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (e) {
      const name = e instanceof DOMException ? e.name : "";
      throw new RecorderError(name === "NotAllowedError" || name === "SecurityError" ? "denied" : name === "NotFoundError" ? "missing" : "busy");
    } finally {
      this.starting = false;
    }
    if (generation !== this.generation) {
      stream.getTracks().forEach((t) => t.stop());
      return false;
    }
    this.stream = stream;
    this.type = type;
    this.chunks = [];
    this.levels = [];
    const media = new MediaRecorder(stream, { mimeType: type });
    media.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
    media.start(250);
    this.media = media;
    try {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Ctx) {
        this.context = new Ctx();
        const source = this.context.createMediaStreamSource(stream);
        this.analyser = this.context.createAnalyser();
        this.analyser.fftSize = 512;
        source.connect(this.analyser);
      }
    } catch {
      this.analyser = null;
    }
    this.started = Date.now();
    const buffer = new Uint8Array(256);
    this.timer = setInterval(() => {
      let peak = 0;
      if (this.analyser) {
        this.analyser.getByteTimeDomainData(buffer);
        for (const v of buffer) peak = Math.max(peak, Math.abs(v - 128) / 128);
      }
      this.levels = [...this.levels, peak].slice(-HISTORY);
      const elapsedMs = Date.now() - this.started;
      onTick({ elapsedMs, levels: this.levels });
      if (elapsedMs >= MAX_RECORDING_MS) onLimit();
    }, 100);
    return true;
  }

  async stop(): Promise<Blob | null> {
    const media = this.media;
    if (!media) return null;
    if (media.state !== "inactive") {
      const done = new Promise<void>((ok) => {
        media.onstop = () => ok();
        setTimeout(ok, STOP_WAIT_MS);
      });
      media.stop();
      await done;
    }
    const blob = new Blob(this.chunks, { type: this.type.split(";")[0] });
    this.teardown();
    return blob.size ? blob : null;
  }

  cancel(): void {
    this.generation += 1;
    if (this.media && this.media.state !== "inactive") {
      this.media.onstop = null;
      this.media.stop();
    }
    this.chunks = [];
    this.teardown();
  }

  private teardown(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    void this.context?.close().catch(() => undefined);
    this.context = null;
    this.analyser = null;
    this.media = null;
  }
}
