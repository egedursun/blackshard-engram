import type { Band, ClinvarFinding, DrugGene, DrugGuidance, NotableVariant, PolygenicScore, Strength } from "@/lib/api";

const STRENGTH_ORDER: Record<Strength, number> = { strong: 0, moderate: 1, weak: 2 };
const RAISED: Band[] = ["very_high", "high"];
const LOWERED: Band[] = ["very_low", "low"];

export interface ClinvarGroups {
  doctor: ClinvarFinding[];
  carrier: ClinvarFinding[];
  caution: ClinvarFinding[];
}

export function clinvarGroups(findings: ClinvarFinding[]): ClinvarGroups {
  const sorted = [...findings].sort((a, b) => b.stars - a.stars || a.gene.localeCompare(b.gene));
  const caution = sorted.filter((f) => f.chip_caution);
  const real = sorted.filter((f) => !f.chip_caution);
  return {
    doctor: real.filter((f) => !f.carrier || f.also_dominant),
    carrier: real.filter((f) => f.carrier && !f.also_dominant),
    caution,
  };
}

export function xLinked(f: ClinvarFinding): boolean {
  return f.chrom === "X" || f.inheritance.some((i) => i.toUpperCase().startsWith("X"));
}

function byWeight(a: PolygenicScore, b: PolygenicScore): number {
  const extreme = (s: PolygenicScore) => (s.band === "very_high" || s.band === "very_low" ? 0 : 1);
  return STRENGTH_ORDER[a.strength] - STRENGTH_ORDER[b.strength] || extreme(a) - extreme(b) || a.trait.localeCompare(b.trait);
}

export function scoreGroups(scores: PolygenicScore[]) {
  const trusted = scores.filter((s) => s.strength !== "weak");
  return {
    raised: trusted.filter((s) => RAISED.includes(s.band)).sort(byWeight),
    lowered: trusted.filter((s) => LOWERED.includes(s.band)).sort(byWeight),
    strong: scores.filter((s) => s.strength === "strong").sort(byWeight),
    alarming: scores.filter((s) => s.strength === "strong" && s.band === "very_high").sort(byWeight),
  };
}

export function notableHighlights(variants: NotableVariant[]): NotableVariant[] {
  return variants.filter((v) => v.strength === "strong" && v.copies === 2).sort((a, b) => b.odds_ratio - a.odds_ratio);
}

const NORMAL = /^(normal|normal metabolizer|normal function|indeterminate|uncertain susceptibility|n\/a)$/i;

export function phenotypesOf(gene: DrugGene): string[] {
  return [...new Set(gene.phenotype.split(" / ").map((p) => p.trim()).filter(Boolean))];
}

export function alteredGenes(genes: DrugGene[]): DrugGene[] {
  return genes.filter((g) => {
    const list = phenotypesOf(g);
    return list.length > 0 && list.every((p) => !NORMAL.test(p));
  });
}

export function guidanceFor(guidance: DrugGuidance[], genes: DrugGene[]): DrugGuidance[] {
  const names = new Set(genes.map((g) => g.gene));
  return guidance.filter((g) => g.recommendation && g.implications.some((i) => names.has(i.split(":")[0].trim()) && !i.endsWith(": n/a")));
}

function longestPrefix(value: string, table: Record<string, string>): string | null {
  let best: string | null = null;
  for (const key of Object.keys(table)) {
    if (value.startsWith(key) && (best === null || key.length > best.length)) best = key;
  }
  return best;
}

export function maternalMeaning(haplogroup: string | null | undefined, table: Record<string, string>): string | null {
  if (!haplogroup) return null;
  const key = longestPrefix(haplogroup, table);
  return key ? table[key] : null;
}

export function paternalMeaning(lineage: string[] | undefined, haplogroup: string | null | undefined, table: Record<string, string>): string | null {
  const path = [...(lineage ?? []), ...(haplogroup ? [haplogroup] : [])].filter(Boolean);
  for (let i = path.length - 1; i >= 0; i--) {
    if (table[path[i]]) return table[path[i]];
  }
  return null;
}

export function drugsFor(guidance: DrugGuidance[]): string[] {
  return [...new Set(guidance.map((g) => g.drug.toLocaleLowerCase()))].sort();
}

export interface Phenotype {
  name: string;
  meaning: string;
  severity: "high" | "medium" | "none";
}

const HIGH = /poor|ultrarapid|deficient|positive|malignant/i;

export function phenotypeOf(gene: DrugGene, names: Record<string, string>, meanings: Record<string, string>, uncertain: { name: string; meaning: (list: string) => string }): Phenotype {
  const list = phenotypesOf(gene);
  if (list.length === 0) return { name: "—", meaning: "", severity: "none" };
  if (list.length > 1) return { name: uncertain.name, meaning: uncertain.meaning(list.map((p) => names[p] ?? p).join(", ")), severity: "medium" };
  const p = list[0];
  return { name: names[p] ?? p, meaning: meanings[p] ?? "", severity: HIGH.test(p) ? "high" : "medium" };
}
