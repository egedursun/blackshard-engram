import { useCallback, useEffect, useState } from "react";

import { api, type PerceptionInstallProgress, type PerceptionStatus } from "@/lib/api";
import { useInstallTask, type InstallTask } from "@/lib/use-install-task";
import { subscribe } from "@/lib/use-transfer";
import { useAction } from "@/lib/use-action";

export function usePerception(): { status: PerceptionStatus | null; task: InstallTask<PerceptionInstallProgress> } {
  const [status, setStatus] = useState<PerceptionStatus | null>(null);
  const { run } = useAction();
  const reload = useCallback(() => {
    void run(() => api.perceptionStatus().then(setStatus));
  }, [run]);
  useEffect(() => {
    reload();
    return subscribe(api.onPerceptionChanged(setStatus));
  }, [reload]);
  const task = useInstallTask<PerceptionStatus, PerceptionInstallProgress>({
    kind: "perception",
    status,
    onStatus: setStatus,
    running: (s) => s.engine.installing,
    fetchStatus: api.perceptionStatus,
    run: api.perceptionInstall,
    listen: api.onPerceptionInstallProgress,
    stageOf: (p) => p.stage,
    measured: (p) => p.stage === "download",
  });
  return { status, task };
}
