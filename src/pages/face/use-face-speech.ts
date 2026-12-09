import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";

import { api, convertFileSrc, type FaceJobProgress, type VoiceSample } from "@/lib/api";
import { isPreview } from "@/lib/preview-flag";
import { subscribe } from "@/lib/use-transfer";
import { t } from "@/i18n";
import type { AvatarDriver, ExpressionTrack } from "@/components/face-avatar";
import { createDetachedAudio } from "@/components/clone/exclusive-audio";
import { errorMessage } from "@/components/clone/errors";
import { errorText } from "@/lib/use-action";

type SpeechPhase = null | { phase: "voice" | "face" | "play"; sampleId?: string };

function isTrack(value: unknown): value is ExpressionTrack {
  const v = value as ExpressionTrack | null;
  return !!v && Array.isArray(v.names) && Array.isArray(v.frames);
}

export function useFaceSpeech({
  driver,
  onSample,
  onError,
  onSpoke,
}: {
  driver: MutableRefObject<AvatarDriver>;
  onSample: (sample: VoiceSample) => void;
  onError: (message: string | null) => void;
  onSpoke?: () => void;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const token = useRef(0);
  const [speech, setSpeech] = useState<SpeechPhase>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [job, setJob] = useState<FaceJobProgress | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const onSpokeRef = useRef(onSpoke);
  onSpokeRef.current = onSpoke;

  useEffect(() => {
    const { audio, release } = createDetachedAudio();
    audioRef.current = audio;
    driver.current.audio = audio;
    const stopped = () => {
      setPlayingId(null);
      setSpeech((s) => (s?.phase === "play" ? null : s));
    };
    audio.addEventListener("ended", stopped);
    audio.addEventListener("pause", stopped);
    return () => {
      token.current++;
      audio.removeEventListener("ended", stopped);
      audio.removeEventListener("pause", stopped);
      release();
      audioRef.current = null;
      if (driver.current.audio === audio) driver.current.audio = null;
      driver.current.track = null;
    };
  }, [driver]);

  useEffect(
    () =>
      subscribe(
        api.onFaceProgress((p) => {
          if (p.job === "expressions") setJob(p);
        }),
      ),
    [],
  );

  const fail = useCallback((mine: number, err: unknown) => {
    if (mine !== token.current) return;
    setSpeech(null);
    setCancelling(false);
    const message = errorMessage(err);
    if (message) onErrorRef.current(message);
  }, []);

  const play = useCallback(
    async (sample: VoiceSample, mine = ++token.current) => {
      const audio = audioRef.current;
      if (!audio) return;
      audio.pause();
      if (isPreview) {
        setSpeech(null);
        return;
      }
      onErrorRef.current(null);
      setJob(null);
      setSpeech({ phase: "face", sampleId: sample.id });
      try {
        const path = await api.faceExpressions(sample.id);
        const response = await fetch(convertFileSrc(path));
        if (!response.ok) throw new Error(t.face.speak.trackFailed);
        const track: unknown = await response.json();
        if (!isTrack(track)) throw new Error(t.face.speak.trackFailed);
        if (mine !== token.current) return;
        driver.current.track = track;
        audio.src = convertFileSrc(sample.path);
        await audio.play();
        if (mine !== token.current) {
          audio.pause();
          return;
        }
        setPlayingId(sample.id);
        setCancelling(false);
        setSpeech({ phase: "play", sampleId: sample.id });
        onSpokeRef.current?.();
      } catch (err) {
        fail(mine, err);
      }
    },
    [driver, fail],
  );

  const toggle = useCallback(
    (sample: VoiceSample) => {
      if (playingId === sample.id) {
        audioRef.current?.pause();
        return;
      }
      void play(sample);
    },
    [playingId, play],
  );

  const speak = useCallback(
    async (text: string) => {
      const mine = ++token.current;
      audioRef.current?.pause();
      onErrorRef.current(null);
      setCancelling(false);
      setSpeech({ phase: "voice" });
      try {
        const sample = await api.synthesizeVoice(text);
        onSample(sample);
        if (mine !== token.current) return;
        await play(sample, mine);
      } catch (err) {
        fail(mine, err);
      }
    },
    [onSample, play, fail],
  );

  const cancel = useCallback(() => {
    if (!speech || speech.phase === "play") return;
    setCancelling(true);
    setCancelError(null);
    const request = speech.phase === "voice" ? api.cancelVoice() : api.cancelFace();
    void request.catch((err) => {
      setCancelling(false);
      setCancelError(errorText(err));
    });
  }, [speech]);

  useEffect(() => {
    if (!speech) setCancelError(null);
  }, [speech]);

  return { speech, playingId, job, cancelling, cancelError, toggle, speak, cancel };
}
