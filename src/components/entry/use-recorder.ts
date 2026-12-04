import { useEffect, useRef, useState } from "react";

import { PcmRecorder } from "@/lib/recorder";

export interface Recorder {
  elapsedMs: number;
  wave: number[];
  start: () => Promise<boolean>;
  stop: () => Promise<Float32Array>;
  cancel: () => Promise<void>;
}

export function useRecorder(onLimit: () => void): Recorder {
  const recorderRef = useRef<PcmRecorder | null>(null);
  const mounted = useRef(false);
  const starting = useRef(false);
  const stopping = useRef<Promise<Float32Array> | null>(null);
  const onLimitRef = useRef(onLimit);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [wave, setWave] = useState<number[]>([]);

  useEffect(() => {
    onLimitRef.current = onLimit;
  });

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      void recorderRef.current?.cancel();
    };
  }, []);

  function instance(): PcmRecorder {
    recorderRef.current ??= new PcmRecorder();
    return recorderRef.current;
  }

  async function start(): Promise<boolean> {
    if (starting.current) return false;
    starting.current = true;
    setElapsedMs(0);
    setWave([]);
    try {
      await instance().start({
        onTick: (tick) => {
          setElapsedMs(tick.elapsedMs);
          setWave(tick.history);
        },
        onLimitReached: () => onLimitRef.current(),
      });
      if (!mounted.current) {
        await instance().cancel();
        return false;
      }
      return true;
    } finally {
      starting.current = false;
    }
  }

  function stop(): Promise<Float32Array> {
    if (stopping.current) return stopping.current;
    const run = instance()
      .stop()
      .finally(() => {
        stopping.current = null;
        setWave([]);
      });
    stopping.current = run;
    return run;
  }

  async function cancel(): Promise<void> {
    await instance().cancel();
    setWave([]);
  }

  return { elapsedMs, wave, start, stop, cancel };
}
