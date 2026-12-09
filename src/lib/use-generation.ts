import { useCallback, useEffect, useState } from "react";

import { api, type GenerationStatus, type ImageInstallProgress, type MusicInstallProgress } from "@/lib/api";
import { useInstallTask, type InstallTask } from "@/lib/use-install-task";
import { subscribe } from "@/lib/use-transfer";
import { useAction } from "@/lib/use-action";

export function useGeneration(): {
  status: GenerationStatus | null;
  imageTask: InstallTask<ImageInstallProgress>;
  musicTask: InstallTask<MusicInstallProgress>;
  error: string | null;
  reload: () => void;
} {
  const [status, setStatus] = useState<GenerationStatus | null>(null);
  const load = useAction();
  const { run } = load;
  const reload = useCallback(() => {
    void run(() => api.generationStatus().then(setStatus));
  }, [run]);
  useEffect(() => {
    reload();
    const stop = subscribe(api.onGenerationChanged(setStatus));
    return () => stop();
  }, [reload]);
  const imageTask = useInstallTask<GenerationStatus, ImageInstallProgress>({
    kind: "image",
    status,
    onStatus: setStatus,
    running: (s) => s.image.installing,
    fetchStatus: api.generationStatus,
    run: api.generationImageInstall,
    listen: api.onImageInstallProgress,
    stageOf: (p) => p.stage,
    measured: (p) => p.stage === "download",
  });
  const musicTask = useInstallTask<GenerationStatus, MusicInstallProgress>({
    kind: "music",
    status,
    onStatus: setStatus,
    running: (s) => s.music.installing,
    fetchStatus: api.generationStatus,
    run: api.generationMusicInstall,
    listen: api.onMusicInstallProgress,
    stageOf: (p) => p.stage,
    measured: (p) => p.stage === "download",
  });
  return { status, imageTask, musicTask, error: status ? null : load.error, reload };
}
