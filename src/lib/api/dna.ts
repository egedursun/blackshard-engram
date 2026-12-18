import { call, subscribe, upload } from "./core";
import { onPhone, pickAndStage } from "./phone-files";

export interface DnaStatus {
  ready: boolean;
  dataReady: boolean;
  runtimeReady: boolean;
  javaReady: boolean;
  installing: boolean;
  engineAvailable: boolean;
  downloadedBytes: number;
  expectedBytes: number;
  requiredBytes: number;
  freeBytes: number | null;
  pack: string;
}

export interface DnaInstallProgress {
  stage: "download" | "unpack" | "runtime" | "done";
  downloadedBytes: number;
  totalBytes: number;
}

export type DnaFileStatus = "pending" | "running" | "done" | "failed";

export interface DnaFile {
  id: string;
  name: string;
  bytes: number;
  sha256: string;
  status: DnaFileStatus;
  kind: "chip" | "wgs" | null;
  vendor: string | null;
  build: number | null;
  sex: "male" | "female" | null;
  genotypes: number | null;
  error: string | null;
  pack: string | null;
  seconds: number | null;
  createdAt: number;
  analyzedAt: number | null;
}

export interface DnaFiles {
  files: DnaFile[];
  analyzing: string | null;
}

export interface DnaAdded {
  added: DnaFile[];
  errors: string[];
}

export interface DnaAnalysisEvent {
  fileId: string;
  status: DnaFileStatus;
  stage: string | null;
  progress: number | null;
  part?: number | null;
  parts?: number | null;
  error: string | null;
}

export type DnaSectionName = "source" | "markers" | "clinvar" | "notable_variants" | "mtdna" | "y" | "homozygosity" | "continental_ancestry" | "regional_ancestry" | "neanderthal" | "polygenic_scores" | "drug_response";

export interface DnaSection<T = unknown> {
  section: DnaSectionName;
  source: DnaFile | null;
  value: T | null;
}

export type Band = "very_low" | "low" | "average" | "high" | "very_high";
export type Strength = "strong" | "moderate" | "weak";

export interface PolygenicScore {
  trait: string;
  category: string;
  pgs_id: string;
  band: Band;
  strength: Strength;
  metric: string;
  metric_value: number;
  evaluated_in: string;
  variants_in_score: number;
  variants_read: number;
  share_of_usable_variants_read: number;
  compared_with: string;
  grade_basis: string;
}

export interface Marker {
  rsid: string;
  category: "ancestry" | "trait" | "health" | "carrier" | "pgx";
  gene: string;
  label: string;
  effect_allele: string;
  genotype: string | null;
  copies: number | null;
  interpretation: string | null;
  note: string | null;
}

export interface ClinvarFinding {
  variant: string;
  chrom: string;
  pos: number;
  gene: string;
  significance: string;
  evidence: "expert_panel" | "multiple_labs" | "single_lab";
  stars: number;
  conditions: string[];
  genotype: string;
  copies: number;
  inheritance: string[];
  also_dominant: boolean;
  carrier: boolean;
  chip_caution: boolean;
  clinvar_id: string;
}

export interface NotableVariant {
  trait: string;
  variant: string;
  gene: string;
  risk_allele: string;
  genotype: string;
  copies: number;
  odds_ratio: number;
  confidence_interval: string;
  p_value: string;
  strength: "strong" | "moderate";
  has_polygenic_score: boolean;
  study: string;
  pubmed: string;
}

export interface Shares {
  shares: Record<string, number>;
}

export interface ContinentalAncestry extends Shares {
  nearest: string;
  sites: number;
}

export interface RegionalAncestry extends Shares {
  less_reliable: string[];
  markers: number;
}

export interface Haplogroup {
  haplogroup: string;
  quality?: number;
  depth?: number;
  lineage?: string[];
  sites_read: number;
}

export interface Neanderthal {
  percent: number;
  standard_error: number;
  sites: number;
}

export interface Homozygosity {
  runs: { chrom: string; start: number; end: number; length_mb: number; sites: number }[];
  total_mb: number;
  longer_than_5mb: number;
}

export interface DrugGene {
  gene: string;
  diplotype: string;
  phenotype: string;
  activity_score: string;
  missing_positions: boolean;
}

export interface DrugGuidance {
  drug: string;
  source: string;
  recommendation: string;
  implications: string[];
  classification: string;
  population: string;
  genotypes: string[];
  url: string;
}

export interface DrugAnnotation {
  annotation: string;
  variant: string;
  gene: string;
  level: string;
  category: string;
  drugs: string;
  phenotypes: string;
  genotype: string;
  text: string;
}

export interface DrugResponse {
  genes: DrugGene[];
  guidance: DrugGuidance[];
  annotations: DrugAnnotation[];
  positions_read: number;
  positions_total: number;
}

export const dnaApi = {
  dnaStatus: () => call<DnaStatus>("dna_status"),
  dnaInstall: () => call<DnaStatus>("dna_install"),
  dnaRemove: () => call<DnaStatus>("dna_remove"),
  onDnaInstallProgress: (handler: (p: DnaInstallProgress) => void) => subscribe<DnaInstallProgress>("dna://install-progress", handler),
  onDnaAnalysis: (handler: (e: DnaAnalysisEvent) => void) => subscribe<DnaAnalysisEvent>("dna://analysis", handler),
  dnaFiles: () => call<DnaFiles>("dna_files"),
  dnaPick: async () => (onPhone() ? call<DnaAdded>("dna_add", { paths: await pickAndStage({ multiple: true }) }) : call<DnaAdded>("dna_pick")),
  dnaAdd: (paths: string[]) => call<DnaAdded>("dna_add", { paths }),
  dnaUploadBegin: () => call<string>("dna_upload_begin"),
  dnaUploadChunk: (token: string, bytes: Uint8Array) => upload<void>("dna_upload_chunk", () => bytes, { headers: { "x-token": token }, preview: { token } }),
  dnaUploadFinish: (token: string, name: string) => call<DnaFile>("dna_upload_finish", { token, name }),
  dnaUploadAbort: (token: string) => call<void>("dna_upload_abort", { token }),
  dnaDelete: (id: string) => call<void>("dna_delete", { id }),
  dnaReanalyze: (id: string) => call<void>("dna_reanalyze", { id }),
  dnaSection: <T>(section: DnaSectionName, fileId?: string) => call<DnaSection<T>>("dna_section", { section, fileId: fileId ?? null }),
};
