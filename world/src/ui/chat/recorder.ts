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

  get recording(): boolean {
    return this.media !== null;
  }

  async start(onTick: (tick: RecorderTick) => void, onLimit: () => void): Promise<void> {
    const type = recordingType();
    if (!type || !navigator.mediaDevices?.getUserMedia) throw new RecorderError("unsupported");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (e) {
      const name = e instanceof DOMException ? e.name : "";
      throw new RecorderError(name === "NotAllowedError" || name === "SecurityError" ? "denied" : name === "NotFoundError" ? "missing" : "busy");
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
  }

  async stop(prefix = "recording"): Promise<File | null> {
    const media = this.media;
    if (!media) return null;
    const done = new Promise<void>((ok) => {
      media.onstop = () => ok();
    });
    media.stop();
    await done;
    const blob = new Blob(this.chunks, { type: this.type.split(";")[0] });
    this.teardown();
    if (!blob.size) return null;
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
    return new File([blob], `${prefix}-${stamp}.${extensionOf(this.type)}`, { type: blob.type });
  }

  cancel(): void {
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
