import { t } from "@/i18n";
import type { BrainStats } from "@/lib/api";
import { formatInteger, formatPercent } from "@/lib/format";

import { BRAIN_META, LIFE_CAPS, REGION_POINTS, REGIONS, TOTAL_POINTS, type Region, type RegionKey } from "./catalog";

export interface RegionState {
  region: Region;
  name: string;
  short: string;
  fraction: number;
  detail: string;
  hint: string | null;
  step: string;
  action: string;
  preparing: boolean;
}

export interface BrainFill {
  units: number[];
  pulse: number[];
  regions: RegionState[];
  overall: number;
}

const curve = (value: number, cap: number) => Math.sqrt(Math.min(1, Math.max(0, value) / cap));

const ofCap = (value: number, cap: number) => [formatInteger(Math.min(value, cap)), formatInteger(cap)] as const;

export function regionTitle(state: RegionState): string {
  return state.region.group === "questions" ? `${state.region.key} · ${state.short}` : state.name;
}

export function computeFill(stats: BrainStats | null, activity: string): BrainFill {
  const copy = t.brain.fill;
  const units = new Array(BRAIN_META.ncat + 1).fill(0);
  const pulse = new Array(BRAIN_META.ncat + 1).fill(0);
  const active = new Set(activity ? activity.split(",") : []);
  const regions: RegionState[] = REGIONS.map((region) => {
    const { name, short } = t.brain.regions[region.key];
    let fraction = 0;
    let detail = "";
    let hint: string | null = null;
    let step = "";
    let action = "";
    let preparing = false;
    if (region.group === "questions") {
      const answered = Math.min(region.units, stats?.answered[region.key] ?? 0);
      fraction = answered / region.units;
      detail = copy.questions(...ofCap(answered, region.units));
      hint = fraction < 1 ? copy.hint.questions : null;
      step = copy.step.questions(short);
      action = copy.action.questions;
    } else if (region.key === "experiences") {
      const words = stats?.experienceWords ?? 0;
      fraction = curve(words, LIFE_CAPS.experienceWords);
      detail = copy.words(...ofCap(words, LIFE_CAPS.experienceWords));
      hint = fraction < 1 ? copy.hint.experiences : null;
      step = copy.step.experiences;
      action = copy.action.experiences;
    } else if (region.key === "memories") {
      const n = stats?.memories ?? 0;
      fraction = curve(n, LIFE_CAPS.memories);
      detail = copy.memories(...ofCap(n, LIFE_CAPS.memories));
      hint = fraction < 1 ? copy.hint.memories : null;
      step = copy.step.memories;
      action = copy.action.memories;
    } else if (region.key === "writings") {
      const words = stats?.writingWords ?? 0;
      fraction = curve(words, LIFE_CAPS.writingWords);
      detail = copy.words(...ofCap(words, LIFE_CAPS.writingWords));
      hint = fraction < 1 ? copy.hint.writings : null;
      step = copy.step.writings;
      action = copy.action.writings;
    } else if (region.key === "photos") {
      const n = stats?.photos ?? 0;
      fraction = curve(n, LIFE_CAPS.photos);
      detail = copy.photos(...ofCap(n, LIFE_CAPS.photos));
      hint = fraction < 1 ? copy.hint.photos : null;
      step = copy.step.photos;
      action = copy.action.photos;
    } else if (region.key === "videos" || region.key === "audio") {
      const n = (region.key === "videos" ? stats?.videos : stats?.audios) ?? 0;
      const cap = region.key === "videos" ? LIFE_CAPS.videos : LIFE_CAPS.audio;
      fraction = curve(n, cap);
      detail = copy[region.key](...ofCap(n, cap));
      hint = fraction < 1 ? copy.hint[region.key] : null;
      step = copy.step[region.key];
      action = copy.action[region.key];
    } else if (region.key === "people") {
      const known = stats?.people ?? 0;
      const told = stats?.anecdotes ?? 0;
      fraction = 0.5 * curve(known, LIFE_CAPS.people) + 0.5 * curve(told, LIFE_CAPS.anecdotes);
      detail = copy.people(...ofCap(known, LIFE_CAPS.people), ...ofCap(told, LIFE_CAPS.anecdotes));
      hint = fraction < 1 ? copy.hint.people : null;
      step = copy.step.people;
      action = copy.action.people;
    } else if (region.key === "voice") {
      fraction = stats?.voice ? 1 : 0;
      detail = stats?.voice ? copy.ready : copy.notCreated;
      hint = stats?.voice ? null : copy.hint.voice;
      step = copy.step.voice;
      action = copy.action.voice;
    } else if (region.key === "face") {
      fraction = stats?.face ? 1 : 0;
      preparing = !stats?.face && active.has("face");
      detail = stats?.face ? copy.ready : preparing ? copy.preparing : copy.notCreated;
      hint = stats?.face || preparing ? null : copy.hint.face;
      step = copy.step.face;
      action = copy.action.face;
    } else if (region.key === "body") {
      fraction = stats?.body ? 1 : 0;
      preparing = !stats?.body && active.has("body");
      detail = stats?.body ? copy.ready : preparing ? copy.preparing : copy.notCreated;
      hint = stats?.body || preparing ? null : copy.hint.body;
      step = copy.step.body;
      action = copy.action.body;
    } else if (region.key === "dna") {
      fraction = stats?.dna ? 1 : 0;
      preparing = !stats?.dna && active.has("dna");
      detail = stats?.dna ? copy.ready : preparing ? copy.analysing : copy.notAnalysed;
      hint = stats?.dna || preparing ? null : copy.hint.dna;
      step = copy.step.dna;
      action = copy.action.dna;
    }
    for (const c of region.cats) {
      units[c] = Math.round(fraction * region.units);
      pulse[c] = preparing ? 1 : 0;
    }
    return { region, name, short, fraction, detail, hint, step, action, preparing };
  });
  const filled = regions.reduce((s, r) => s + r.fraction * REGION_POINTS[r.region.key], 0);
  return { units, pulse, regions, overall: filled / TOTAL_POINTS };
}

export function percentLabel(fraction: number): string {
  if (fraction <= 0) return formatPercent(0);
  if (fraction >= 1) return formatPercent(100);
  const p = fraction * 100;
  return formatPercent(p < 1 ? 1 : Math.floor(p));
}

export type { RegionKey };
