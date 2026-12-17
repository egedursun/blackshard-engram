import { useCallback, useEffect, useRef, useState } from "react";

import { toBackendError } from "@/lib/api";
import { MIN_DURATION_MS, SAMPLE_RATE } from "@/lib/constants";
import { PcmRecorder } from "@/lib/recorder";
import { REFERENCE_MIN_MS } from "@/components/voice-reference-picker";
import { t } from "@/i18n";
import { LOCAL_RULES } from "@/lib/rules.generated";

export const MAX_RECORD_MS = LOCAL_RULES.voiceSampleSeconds * 1000;
const QUIET_PEAK = 0.02;
const QUIET_AFTER_MS = 2_500;
const QUIET_WINDOW = 20;

type RecordPhase = "idle" | "starting" | "recording" | "review";

export function useReferenceRecorder(onError: (message: string | null) => void) {
  const recorderRef = useRef<PcmRecorder | null>(null);
  if (recorderRef.current === null) recorderRef.current = new PcmRecorder();
  const mounted = useRef(true);
  const stopping = useRef(false);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const [phase, setPhase] = useState<RecordPhase>("idle");
  const [elapsedMs, setElapsedMs] = useState(0);
  const [levels, setLevels] = useState<number[]>([]);
  const [pending, setPending] = useState<Float32Array | null>(null);

  useEffect(() => {
    const recorder = recorderRef.current!;
    mounted.current = true;
    return () => {
      mounted.current = false;
      void recorder.cancel();
    };
  }, []);

  const finish = useCallback(async () => {
    const recorder = recorderRef.current!;
    if (stopping.current || !recorder.isRecording) return;
    stopping.current = true;
    try {
      const recorded = await recorder.stop();
      if (!mounted.current) return;
      setLevels([]);
      if ((recorded.length * 1000) / SAMPLE_RATE < Math.max(MIN_DURATION_MS, REFERENCE_MIN_MS)) {
        setPhase("idle");
        onErrorRef.current(t.voice.errors.tooShort);
        return;
      }
      setPending(recorded);
      setPhase("review");
    } finally {
      stopping.current = false;
    }
  }, []);

  const start = useCallback(async () => {
    const recorder = recorderRef.current!;
    if (recorder.isRecording || stopping.current) return;
    onErrorRef.current(null);
    setPending(null);
    setElapsedMs(0);
    setLevels([]);
    setPhase("starting");
    try {
      await recorder.start({
        onTick: (tick) => {
          setElapsedMs(tick.elapsedMs);
          setLevels(tick.history);
          if (tick.elapsedMs >= MAX_RECORD_MS) void finish();
        },
        onLimitReached: () => void finish(),
      });
      if (!mounted.current) {
        await recorder.cancel();
        return;
      }
      setPhase("recording");
    } catch (err) {
      if (!mounted.current) return;
      setPhase("idle");
      onErrorRef.current(toBackendError(err).message);
    }
  }, [finish]);

  const cancel = useCallback(async () => {
    await recorderRef.current!.cancel();
    if (!mounted.current) return;
    setLevels([]);
    setPhase("idle");
  }, []);

  const discard = useCallback(() => {
    setPending(null);
    setPhase("idle");
  }, []);

  const recent = levels.slice(-QUIET_WINDOW);
  const quiet = phase === "recording" && elapsedMs >= QUIET_AFTER_MS && recent.length > 0 && Math.max(...recent) < QUIET_PEAK;

  return { phase, elapsedMs, levels, pending, quiet, start, finish, cancel, discard };
}
