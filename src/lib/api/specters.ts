import { call } from "./core";

export type SpecterKind = "legacy" | "bond" | "expert" | "probe" | "custom";
export type SpecterMode = "soft" | "hard";

export interface SpecterPerson {
  id: string;
  priceMicro: number | null;
}

export interface Specter {
  id: string;
  kind: SpecterKind;
  name: string | null;
  description: string | null;
  fields: number[];
  mode: SpecterMode | null;
  on: boolean;
  priceMicro: number;
  everyone: boolean;
  people: SpecterPerson[];
  workspace: boolean;
  card: boolean;
}

export interface SpecterBook {
  paused: boolean;
  specters: Specter[];
  maxCustom: number;
  maxNameChars: number;
  priceStepMicro: number;
  workspaceSupported: boolean;
}

export interface SpecterSanctions {
  locks: { specter: string; reason: string }[];
  suspension: { until: number; reason: string } | null;
}

export interface SpecterPatch {
  mode?: SpecterMode;
  priceMicro?: number;
  everyone?: boolean;
  people?: SpecterPerson[];
  workspace?: boolean;
}

export interface SpecterReadiness {
  started: boolean;
  tagging: boolean;
  connection: string | null;
  engraved: boolean;
  card: boolean;
}

export interface SpecterText {
  tr: string;
  en: string;
}

export interface SpecterSchema {
  sections: { key: string; title: SpecterText; fields: { id: number; label: SpecterText; note: SpecterText | null }[] }[];
  presets: Record<"legacy" | "bond" | "expert" | "probe", number[]>;
}

export interface PublicProfile {
  id: string;
  name: string;
  photo: string | null;
}

export interface PricingGuide {
  text: string;
  custom: boolean;
  template: string;
}

export interface WorkLimits {
  limits: { workDiskGb: number };
  usedBytes: number;
}

export const specterApi = {
  spectersGet: () => call<SpecterBook>("specters_get"),
  spectersSanctions: () => call<SpecterSanctions>("specters_sanctions"),
  spectersSchema: () => call<SpecterSchema>("specters_schema"),
  spectersCreate: (name: string, description: string, fields: number[], mode: SpecterMode) => call<SpecterBook>("specters_create", { name, description, fields, mode }),
  spectersDelete: (id: string) => call<SpecterBook>("specters_delete", { id }),
  spectersUpdate: (id: string, patch: SpecterPatch) => call<SpecterBook>("specters_update", { id, patch }),
  spectersSetOn: (id: string, on: boolean) => call<SpecterBook>("specters_set_on", { id, on }),
  spectersSetPaused: (paused: boolean) => call<SpecterBook>("specters_set_paused", { paused }),
  spectersReadiness: (id: string) => call<SpecterReadiness>("specters_readiness", { id }),
  spectersLookup: (id: string) => call<PublicProfile>("specters_lookup", { id }),
  spectersCard: (id: string) => call<string | null>("specters_card", { id }),
  spectersHidden: () => call<string[]>("specters_hidden"),
  spectersLimits: () => call<WorkLimits>("specters_limits"),
  spectersSetLimits: (limits: { workDiskGb: number }) => call<WorkLimits>("specters_set_limits", { limits }),
  spectersSetHidden: (recordKey: string, hidden: boolean) => call<string[]>("specters_set_hidden", { recordKey, hidden }),
  spectersPricingGuide: (id: string) => call<PricingGuide>("specters_pricing_guide", { id }),
  spectersSetPricingGuide: (id: string, text: string | null) => call<PricingGuide>("specters_set_pricing_guide", { id, text }),
};
