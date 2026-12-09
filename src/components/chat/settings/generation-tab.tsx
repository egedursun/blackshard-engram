import { useCallback, useEffect, useState } from "react";
import { Brush, Loader2, Music } from "lucide-react";

import { t } from "@/i18n";
import { api, toBackendError, type GenerationStatus } from "@/lib/api";
import { subscribe } from "@/lib/use-transfer";
import { ErrorNote } from "@/components/chat/shared";
import { EngineSection, type Engine } from "@/components/engine-section";

const ENGINES: Record<"image" | "music", Engine<GenerationStatus>> = {
  image: {
    kind: "image",
    icon: Brush,
    status: (s) => s.image,
    enabled: (s) => s.imageEnabled,
    fetchStatus: api.generationStatus,
    install: api.generationImageInstall,
    set: api.generationImageSet,
    remove: api.generationImageRemove,
    listen: api.onImageInstallProgress,
  },
  music: {
    kind: "music",
    icon: Music,
    status: (s) => s.music,
    enabled: (s) => s.musicEnabled,
    fetchStatus: api.generationStatus,
    install: api.generationMusicInstall,
    set: api.generationMusicSet,
    remove: api.generationMusicRemove,
    listen: api.onMusicInstallProgress,
  },
};

export function GenerationTab() {
  const G = t.chat.settings.generation;
  const [status, setStatus] = useState<GenerationStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(() => {
    api.generationStatus().then(
      (s) => {
        setStatus(s);
        setLoadError(null);
      },
      (err) => setLoadError(toBackendError(err).message),
    );
  }, []);

  useEffect(() => {
    load();
    return subscribe(api.onGenerationChanged(setStatus));
  }, [load]);

  if (loadError) return <ErrorNote>{loadError}</ErrorNote>;
  if (!status) {
    return (
      <p className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> {G.loading}
      </p>
    );
  }

  return (
    <div className="space-y-6">
      <p className="text-[12.5px] leading-5 text-muted-foreground">{G.hint}</p>
      <EngineSection copy={G.image} engine={ENGINES.image} status={status} onStatus={setStatus} />
      <EngineSection copy={G.music} engine={ENGINES.music} status={status} onStatus={setStatus} />
    </div>
  );
}
