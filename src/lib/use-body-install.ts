import { api, type BodyInstallProgress, type BodyStatus } from "@/lib/api";
import { useInstallTask, type InstallTask } from "@/lib/use-install-task";

export type BodyInstall = InstallTask<BodyInstallProgress>;

export function useBodyInstall(status: BodyStatus | null, onStatus: (status: BodyStatus) => void): BodyInstall {
  return useInstallTask<BodyStatus, BodyInstallProgress>({
    kind: "body",
    status,
    onStatus,
    running: (s) => s.installing,
    fetchStatus: api.bodyStatus,
    run: api.bodyInstall,
    listen: api.onBodyInstallProgress,
    stageOf: (p) => p.stage,
    measured: (p) => p.stage === "download",
  });
}
