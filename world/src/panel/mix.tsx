import { useSyncExternalStore } from "react";
import { RotateCcw } from "lucide-react";

import { worldAudio, type AudioEngine } from "../audio/engine";
import { CATEGORIES, MIX, type Category } from "../audio/rules";
import { Button } from "../ui/button";
import { Field, Group, Row } from "../ui/fields";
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

function Level({ label, value, onChange }: { label: string; value: number; onChange: (next: number) => void }) {
  const tr = useTr();
  const shown = tr("mixPercent", { n: Math.round(value * 100) });
  return (
    <Row label={label}>
      <span className="flex w-[220px] items-center gap-3">
        <input
          type="range"
          min={0}
          max={1}
          step={MIX.step}
          value={value}
          aria-label={label}
          aria-valuetext={shown}
          onChange={(e) => onChange(Number(e.currentTarget.value))}
          className="h-1 min-w-0 flex-1 cursor-pointer accent-[var(--brand-violet)]"
        />
        <span data-level className="w-10 shrink-0 text-right text-[12px] text-muted-foreground tabular-nums">
          {shown}
        </span>
      </span>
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
        <Level label={tr("mixMaster")} value={mix.master} onChange={(v) => engine.setMaster(v)} />
        {CATEGORIES.map((c) => (
          <Level key={c} label={tr(LABEL[c])} value={mix.levels[c]} onChange={(v) => engine.setLevel(c, v)} />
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
