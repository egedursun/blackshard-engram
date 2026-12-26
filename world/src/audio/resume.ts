import { MEDIA } from "./rules";

export function resumeOnDrop(media: HTMLMediaElement, giveUp: (dropped: boolean) => void): () => void {
  let tries = 0;
  let seek: (() => void) | null = null;
  const unseek = () => {
    if (seek) media.removeEventListener("loadedmetadata", seek);
    seek = null;
  };
  const onError = () => {
    const dropped = media.error?.code === MEDIA.networkError;
    if (!dropped || tries >= MEDIA.resumes) {
      unseek();
      giveUp(dropped);
      return;
    }
    tries += 1;
    const at = media.currentTime;
    unseek();
    seek = () => {
      unseek();
      try {
        media.currentTime = at;
      } catch {
        void 0;
      }
      void media.play()?.catch?.(() => undefined);
    };
    media.addEventListener("loadedmetadata", seek);
    media.load();
  };
  media.addEventListener("error", onError);
  return () => {
    unseek();
    media.removeEventListener("error", onError);
  };
}
