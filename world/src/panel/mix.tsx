import { useEffect, useState, useSyncExternalStore } from "react";
import { RotateCcw } from "lucide-react";

import { worldAudio, type AudioEngine } from "../audio/engine";
import { pollPack, type PackState, type Poll } from "../audio/pack";
import { CATEGORIES, MIX, type Category } from "../audio/rules";
import { Button } from "../ui/button";
import { Field, Group, Row, ToggleRow } from "../ui/fields";
import { Level } from "../ui/level";
import { formatBytes } from "../ui/chat/media";
import { Progress } from "../ui/progress";
import { usePanel, useTr } from "./hooks";
import type { Key } from "./strings";

const LABEL: Record<Category, Key> = {
  voice: "mixVoice",
  footsteps: "mixFootsteps",
  water: "mixWater",
  machines: "mixMachines",
  robots: "mixRobots",
  ambience: "mixAmbience",
  life: "mixLife",
  music: "mixMusic",
  ambient_music: "mixAmbientMusic",
};

function MixRow({ label, value, onChange }: { label: string; value: number; onChange: (next: number) => void }) {
  const tr = useTr();
  return (
    <Row label={label}>
      <Level label={label} value={value} step={MIX.step} shown={tr("mixPercent", { n: Math.round(value * 100) })} onChange={onChange} />
    </Row>
  );
}

export function MusicField({ engine = worldAudio(), poll = pollPack }: { engine?: AudioEngine; poll?: Poll }) {
  const tr = useTr();
  const prefs = useSyncExternalStore(
    (fn) => engine.subscribeMusic(fn),
    () => engine.musicPrefs(),
  );
  const lang = usePanel((p) => p.ui.lang);
  const [pack, setPack] = useState<PackState | null>(null);
  useEffect(() => poll(setPack), [poll]);
  const sizes = pack && pack.bytes !== null && pack.total !== null ? tr("musicDownloadingSize", { got: formatBytes(pack.bytes, lang), total: formatBytes(pack.total, lang) }) : null;
  return (
    <Field title={tr("musicTitle")} description={tr("musicHint")}>
      <Group data-music>
        <ToggleRow checked={prefs.ambient} onChange={(v) => engine.setMusicPrefs({ ambient: v })} label={tr("musicAmbient")} description={tr("musicAmbientHint")} />
        <ToggleRow checked={prefs.background} onChange={(v) => engine.setMusicPrefs({ background: v })} label={tr("musicBackground")} description={tr("musicBackgroundHint")} />
        {pack && (
          <div data-music-downloading className="px-4 py-3.5">
            <div className="flex items-baseline justify-between gap-3 text-[12.5px] leading-5">
              <span className="font-medium text-foreground/90">{tr("musicDownloading")}</span>
              <span data-music-downloading-amount className="shrink-0 tabular-nums text-muted-foreground">
                {tr("musicDownloadingPercent", { n: pack.percent })}
                {sizes && <> · {sizes}</>}
              </span>
            </div>
            <Progress className="mt-2" value={pack.percent} tone="ok" aria-label={tr("musicDownloading")} />
          </div>
        )}
      </Group>
    </Field>
  );
}

export function MixField({ engine = worldAudio() }: { engine?: AudioEngine }) {
  const tr = useTr();
  const mix = useSyncExternalStore(
    (fn) => engine.subscribe(fn),
    () => engine.mix(),
  );
  return (
    <Field title={tr("mixTitle")} description={tr("mixHint")}>
      <Group data-mix>
        <MixRow label={tr("mixMaster")} value={mix.master} onChange={(v) => engine.setMaster(v)} />
        {CATEGORIES.map((c) => (
          <MixRow key={c} label={tr(LABEL[c])} value={mix.levels[c]} onChange={(v) => engine.setLevel(c, v)} />
        ))}
        <div className="flex justify-end px-4 py-3">
          <Button variant="secondary" size="sm" onClick={() => engine.reset()}>
            <RotateCcw /> {tr("mixReset")}
          </Button>
        </div>
      </Group>
    </Field>
  );
}
