import type { ClinvarFinding, ContinentalAncestry, DrugResponse, Haplogroup, Homozygosity, Marker, Neanderthal, NotableVariant, PolygenicScore, RegionalAncestry } from "@/lib/api";
import { useSection, type Loaded } from "./shared";

export const DISEASE_CATEGORIES = new Set(["Cancer", "Cardiovascular disease", "Digestive system disorder", "Immune system disorder", "Metabolic disorder", "Neurological disorder", "Other disease"]);

export interface Results {
  continental: Loaded<ContinentalAncestry>;
  regional: Loaded<RegionalAncestry>;
  mtdna: Loaded<Haplogroup>;
  y: Loaded<Haplogroup>;
  neanderthal: Loaded<Neanderthal>;
  homozygosity: Loaded<Homozygosity>;
  clinvar: Loaded<ClinvarFinding[]>;
  notable: Loaded<NotableVariant[]>;
  scores: Loaded<PolygenicScore[]>;
  markers: Loaded<Marker[]>;
  drugs: Loaded<DrugResponse>;
}

export function useResults(revision: number | string): Results {
  return {
    continental: useSection<ContinentalAncestry>("continental_ancestry", revision),
    regional: useSection<RegionalAncestry>("regional_ancestry", revision),
    mtdna: useSection<Haplogroup>("mtdna", revision),
    y: useSection<Haplogroup>("y", revision),
    neanderthal: useSection<Neanderthal>("neanderthal", revision),
    homozygosity: useSection<Homozygosity>("homozygosity", revision),
    clinvar: useSection<ClinvarFinding[]>("clinvar", revision),
    notable: useSection<NotableVariant[]>("notable_variants", revision),
    scores: useSection<PolygenicScore[]>("polygenic_scores", revision),
    markers: useSection<Marker[]>("markers", revision),
    drugs: useSection<DrugResponse>("drug_response", revision),
  };
}

export function diseaseScores(r: Results): PolygenicScore[] {
  return (r.scores.value ?? []).filter((s) => DISEASE_CATEGORIES.has(s.category));
}

export function traitScores(r: Results): PolygenicScore[] {
  return (r.scores.value ?? []).filter((s) => !DISEASE_CATEGORIES.has(s.category));
}

export function readMarkers(r: Results): Marker[] {
  return (r.markers.value ?? []).filter((m) => m.genotype !== null);
}

export type SectionState = "loading" | "error" | "ready";

export const TOPIC_SECTIONS: Record<"summary" | "ancestry" | "lineages" | "findings" | "risks" | "variants" | "traits" | "drugs", (keyof Results)[]> = {
  summary: ["continental", "regional", "mtdna", "y", "neanderthal", "homozygosity", "clinvar", "notable", "scores", "markers", "drugs"],
  ancestry: ["continental", "regional", "neanderthal"],
  lineages: ["mtdna", "y", "homozygosity"],
  findings: ["clinvar"],
  risks: ["scores"],
  variants: ["notable"],
  traits: ["markers", "scores"],
  drugs: ["drugs"],
};

export function stateOf(r: Results, keys: (keyof Results)[]): SectionState {
  if (keys.some((k) => r[k].error)) return "error";
  if (keys.some((k) => r[k].loading && r[k].value === null)) return "loading";
  return "ready";
}
