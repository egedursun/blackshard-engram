import { api, type DownloadProgress, type VoiceModelStatus } from "@/lib/api";
import { useInstallTask, type InstallTask } from "@/lib/use-install-task";

export type VoiceModelDownload = InstallTask<DownloadProgress>;

export function useVoiceModelDownload(model: VoiceModelStatus | null, onModel: (status: VoiceModelStatus) => void): VoiceModelDownload {
  return useInstallTask<VoiceModelStatus, DownloadProgress>({
    kind: "voice",
    status: model,
    onStatus: onModel,
    running: (s) => s.downloading,
    fetchStatus: api.voiceModelStatus,
    run: api.downloadVoiceModel,
    listen: api.onVoiceModelProgress,
  });
}
