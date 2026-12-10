import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { api, type DnaAnalysisEvent, type DnaFile, type DnaStatus } from "@/lib/api";
import { useDnaInstall, type DnaInstall } from "@/lib/use-dna-install";

export interface DnaState {
  status: DnaStatus | null;
  install: DnaInstall;
  files: DnaFile[];
  progress: Record<string, DnaAnalysisEvent>;
  started: Record<string, number>;
  analyzing: boolean;
  best: string | null;
  revision: number;
  refresh: () => void;
}

function bestFile(files: DnaFile[]): string | null {
  const done = files.filter((f) => f.analyzedAt !== null);
  done.sort((a, b) => Number(a.kind !== "wgs") - Number(b.kind !== "wgs") || (b.genotypes ?? 0) - (a.genotypes ?? 0) || (b.analyzedAt ?? 0) - (a.analyzedAt ?? 0));
  return done[0]?.id ?? null;
}

export function useDna(track: <T>(request: Promise<T>) => Promise<T | undefined>): DnaState {
  const [status, setStatus] = useState<DnaStatus | null>(null);
  const install = useDnaInstall(status, setStatus);
  const [files, setFiles] = useState<DnaFile[]>([]);
  const [progress, setProgress] = useState<Record<string, DnaAnalysisEvent>>({});
  const [revision, setRevision] = useState(0);
  const [started, setStarted] = useState<Record<string, number>>({});
  const trackRef = useRef(track);
  trackRef.current = track;

  const refresh = useCallback(() => {
    void trackRef.current(Promise.all([api.dnaStatus(), api.dnaFiles()])).then((loaded) => {
      if (!loaded) return;
      setStatus(loaded[0]);
      setFiles(loaded[1].files);
      setRevision((r) => r + 1);
    });
  }, []);

  useEffect(() => {
    refresh();
    const off = api.onDnaAnalysis((event) => {
      setProgress((prev) => ({ ...prev, [event.fileId]: event }));
      if (event.status === "running") setStarted((prev) => (event.fileId in prev ? prev : { ...prev, [event.fileId]: Date.now() }));
      if (event.status !== "running") {
        refresh();
        setProgress((prev) => {
          const next = { ...prev };
          delete next[event.fileId];
          return next;
        });
        setStarted((prev) => {
          const next = { ...prev };
          delete next[event.fileId];
          return next;
        });
      } else {
        setFiles((prev) => prev.map((f) => (f.id === event.fileId && f.status !== "running" ? { ...f, status: "running" } : f)));
      }
    });
    return () => void off.then((f) => f());
  }, [refresh]);

  const wasReady = useRef(status?.ready ?? false);
  useEffect(() => {
    if (status?.ready && !wasReady.current) refresh();
    wasReady.current = status?.ready ?? false;
  }, [status?.ready, refresh]);

  const analyzing = files.some((f) => f.status === "running") || Object.values(progress).some((p) => p.status === "running");
  const best = useMemo(() => bestFile(files), [files]);

  return { status, install, files, progress, started, analyzing, best, revision, refresh };
}
