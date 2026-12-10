import { api, type DnaInstallProgress, type DnaStatus } from "@/lib/api";
import { useInstallTask, type InstallTask } from "@/lib/use-install-task";

export type DnaInstall = InstallTask<DnaInstallProgress>;

export function useDnaInstall(status: DnaStatus | null, onStatus: (status: DnaStatus) => void): DnaInstall {
  return useInstallTask<DnaStatus, DnaInstallProgress>({
    kind: "dna",
    status,
    onStatus,
    running: (s) => s.installing,
    fetchStatus: api.dnaStatus,
    run: api.dnaInstall,
    listen: api.onDnaInstallProgress,
    stageOf: (p) => p.stage,
    measured: (p) => p.stage === "download",
  });
}
