import { api, type FaceInstallProgress, type FaceStatus } from "@/lib/api";
import { useInstallTask, type InstallTask } from "@/lib/use-install-task";

export type FaceInstall = InstallTask<FaceInstallProgress>;

export function useFaceInstall(status: FaceStatus | null, onStatus: (status: FaceStatus) => void): FaceInstall {
  return useInstallTask<FaceStatus, FaceInstallProgress>({
    kind: "face",
    status,
    onStatus,
    running: (s) => s.installing,
    fetchStatus: api.faceStatus,
    run: api.faceInstall,
    listen: api.onFaceInstallProgress,
    stageOf: (p) => p.stage,
    measured: (p) => p.stage === "download",
  });
}
