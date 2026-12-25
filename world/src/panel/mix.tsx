import { useSyncExternalStore } from "react";
import { RotateCcw } from "lucide-react";

import { worldAudio, type AudioEngine } from "../audio/engine";
import { CATEGORIES, MIX, type Category } from "../audio/rules";
import { Button } from "../ui/button";
import { Field, Group, Row } from "../ui/fields";
import { Level } from "../ui/level";
import { useTr } from "./hooks";
import type { Key } from "./strings";

const LABEL: Record<Category, Key> = {
  voice: "mixVoice",
  footsteps: "mixFootsteps",
  water: "mixWater",
  machines: "mixMachines",
  robots: "mixRobots",
  ambience: "mixAmbience",
  life: "mixLife",
};

function MixRow({ label, value, onChange }: { label: string; value: number; onChange: (next: number) => void }) {
  const tr = useTr();
  return (
    <Row label={label}>
      <Level label={label} value={value} step={MIX.step} shown={tr("mixPercent", { n: Math.round(value * 100) })} onChange={onChange} />
    </Row>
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
