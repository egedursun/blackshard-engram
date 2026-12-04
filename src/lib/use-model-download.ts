import { api, type DownloadProgress, type ModelStatus } from "@/lib/api";
import { useInstallTask, type InstallTask } from "@/lib/use-install-task";

export type ModelDownload = InstallTask<DownloadProgress>;

export function useModelDownload(model: ModelStatus | null, onModel: (status: ModelStatus) => void): ModelDownload {
  return useInstallTask<ModelStatus, DownloadProgress>({
    kind: "speech",
    status: model,
    onStatus: onModel,
    running: (s) => s.downloading,
    fetchStatus: api.modelStatus,
    run: api.downloadModel,
    listen: api.onModelProgress,
  });
}
