import { useEffect } from "react";

const detached = new Set<HTMLAudioElement>();

function pauseOthers(active: EventTarget | null) {
  document.querySelectorAll("audio").forEach((el) => {
    if (el !== active && !el.paused) el.pause();
  });
  detached.forEach((el) => {
    if (el !== active && !el.paused) el.pause();
  });
}

function onPlay(event: Event) {
  pauseOthers(event.target);
}

export function useExclusivePlayback() {
  useEffect(() => {
    document.addEventListener("play", onPlay, true);
    return () => document.removeEventListener("play", onPlay, true);
  }, []);
}

export function createDetachedAudio(): { audio: HTMLAudioElement; release: () => void } {
  const audio = new Audio();
  audio.addEventListener("play", onPlay);
  detached.add(audio);
  return {
    audio,
    release: () => {
      audio.pause();
      audio.removeEventListener("play", onPlay);
      audio.removeAttribute("src");
      audio.load();
      detached.delete(audio);
    },
  };
}
