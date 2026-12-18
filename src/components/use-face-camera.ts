import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

import { t } from "@/i18n";
import { isRemote } from "@/lib/preview-flag";

type CameraState = "off" | "starting" | "live" | "error";

function cameraErrorMessage(err: unknown): string {
  const name = err instanceof DOMException ? err.name : "";
  if (name === "NotFoundError" || name === "OverconstrainedError") return t.face.capture.cameraNotFound;
  if (name === "NotReadableError" || name === "AbortError") return t.face.capture.cameraBusy;
  return isRemote ? t.face.capture.cameraErrorPhone : t.face.capture.cameraError;
}

export function useFaceCamera(videoRef: RefObject<HTMLVideoElement | null>) {
  const streamRef = useRef<MediaStream | null>(null);
  const generation = useRef(0);
  const [state, setState] = useState<CameraState>("off");
  const [error, setError] = useState<string | null>(null);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [deviceId, setDeviceId] = useState<string | null>(null);

  const release = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => {
      track.onended = null;
      track.stop();
    });
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, [videoRef]);

  const refreshDevices = useCallback(async () => {
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      setDevices(list.filter((d) => d.kind === "videoinput" && d.deviceId));
    } catch {
      setDevices([]);
    }
  }, []);

  const stop = useCallback(() => {
    generation.current++;
    release();
    setState("off");
  }, [release]);

  const start = useCallback(
    async (id?: string | null) => {
      const gen = ++generation.current;
      release();
      setError(null);
      setState("starting");
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 1920 }, height: { ideal: 1080 }, ...(id ? { deviceId: { exact: id } } : { facingMode: "user" }) },
          audio: false,
        });
        if (gen !== generation.current) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        const track = stream.getVideoTracks()[0];
        if (track) {
          setDeviceId(track.getSettings().deviceId ?? id ?? null);
          track.onended = () => {
            if (gen !== generation.current) return;
            release();
            setState("error");
            setError(t.face.capture.cameraLost);
          };
        }
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play();
        }
        if (gen !== generation.current) return;
        setState("live");
        void refreshDevices();
      } catch (err) {
        if (gen !== generation.current) return;
        release();
        setState("error");
        setError(cameraErrorMessage(err));
      }
    },
    [release, refreshDevices, videoRef],
  );

  useEffect(() => {
    const media = navigator.mediaDevices;
    if (!media?.addEventListener) return;
    const onChange = () => void refreshDevices();
    media.addEventListener("devicechange", onChange);
    return () => media.removeEventListener("devicechange", onChange);
  }, [refreshDevices]);

  useEffect(
    () => () => {
      generation.current++;
      release();
    },
    [release],
  );

  return { state, error, devices, deviceId, start, stop };
}
