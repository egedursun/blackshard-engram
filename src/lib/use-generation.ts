import { useEffect, useState } from "react";

import { api, type GenerationStatus, type ImageInstallProgress } from "@/lib/api";
import { useInstallTask, type InstallTask } from "@/lib/use-install-task";
import { subscribe } from "@/lib/use-transfer";

export function useGeneration(): { status: GenerationStatus | null; imageTask: InstallTask<ImageInstallProgress> } {
  const [status, setStatus] = useState<GenerationStatus | null>(null);
  useEffect(() => {
    let live = true;
    api.generationStatus().then(
      (s) => live && setStatus(s),
      () => undefined,
    );
    const stop = subscribe(api.onGenerationChanged(setStatus));
    return () => {
      live = false;
      stop();
    };
  }, []);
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
  return { status, imageTask };
}
