import { api, type VoiceInstallProgress, type VoiceModelStatus } from "@/lib/api";
import { useInstallTask, type InstallTask } from "@/lib/use-install-task";

export type VoiceModelInstall = InstallTask<VoiceInstallProgress>;

export function useVoiceModelInstall(model: VoiceModelStatus | null, onModel: (status: VoiceModelStatus) => void): VoiceModelInstall {
  return useInstallTask<VoiceModelStatus, VoiceInstallProgress>({
    kind: "voice",
    status: model,
    onStatus: onModel,
    running: (s) => s.installing,
    fetchStatus: api.voiceModelStatus,
    run: api.installVoiceModel,
    listen: api.onVoiceInstallProgress,
    stageOf: (p) => p.stage,
    measured: (p) => p.stage === "download",
  });
}
