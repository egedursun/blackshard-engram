import { api, type DownloadProgress, type VisionStatus } from "@/lib/api";
import { useInstallTask, type InstallTask } from "@/lib/use-install-task";

export type VisionDownload = InstallTask<DownloadProgress>;

export function useVisionDownload(status: VisionStatus | null, onStatus: (status: VisionStatus) => void): VisionDownload {
  return useInstallTask<VisionStatus, DownloadProgress>({
    kind: "vision",
    status,
    onStatus,
    running: (s) => s.downloading,
    fetchStatus: api.visionStatus,
    run: api.visionInstall,
    listen: api.onVisionProgress,
  });
}
