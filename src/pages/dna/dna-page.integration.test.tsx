import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import type { DnaFile, DnaStatus } from "@/lib/api";
import type { DnaState } from "@/lib/use-dna";
import { commandCalls, onCommand, onCommands } from "@/test/ipc";
import { DnaPage } from "@/pages/dna-page";
import { alteredGenes, clinvarGroups, drugsFor, guidanceFor, maternalMeaning, notableHighlights, paternalMeaning, phenotypeOf, scoreGroups, xLinked } from "./insights";

const STATUS: DnaStatus = { ready: true, dataReady: true, runtimeReady: true, javaReady: true, installing: false, engineAvailable: true, downloadedBytes: 1, expectedBytes: 5 * 1024 ** 3, requiredBytes: 0, freeBytes: 1, pack: "p" };

const file = (over: Partial<DnaFile>): DnaFile => ({
  id: "f1",
  name: "genome.txt",
  bytes: 24_000_000,
  sha256: "x",
  status: "done",
  kind: "chip",
  vendor: "23andMe",
  build: 37,
  sex: "female",
  genotypes: 640_000,
  error: null,
  pack: "p",
  seconds: 812,
  createdAt: 1,
  analyzedAt: Date.UTC(2026, 0, 7),
  ...over,
});

const score = (trait: string, category: string, band: string, strength: string) => ({
  trait,
  category,
  pgs_id: `PGS-${trait}`,
  band,
  strength,
  metric: "AUROC",
  metric_value: 0.71,
  evaluated_in: "European",
  variants_in_score: 1000,
  variants_read: 900,
  share_of_usable_variants_read: 0.9,
  compared_with: "1000G EUR",
  grade_basis: "metric",
});

const SECTIONS: Record<string, unknown> = {
  continental_ancestry: { shares: { EUR: 0.82, SAS: 0.12, EAS: 0.06 }, nearest: "EUR", sites: 120_000 },
  regional_ancestry: { shares: { anatolia: 0.55, balkans: 0.3, caucasus: 0.15 }, less_reliable: ["caucasus"], markers: 90_000 },
  mtdna: { haplogroup: "H1a", quality: 0.93, sites_read: 220 },
  y: null,
  neanderthal: { percent: 2.1, standard_error: 0.3, sites: 40_000 },
  homozygosity: { runs: [{ chrom: "1", start: 1, end: 9_000_000, length_mb: 9, sites: 1200 }], total_mb: 9, longer_than_5mb: 1 },
  clinvar: [
    { variant: "rs1", chrom: "7", pos: 1, gene: "CFTR", significance: "Pathogenic", evidence: "expert_panel", stars: 3, conditions: ["Cystic fibrosis"], genotype: "AG", copies: 1, inheritance: ["AR"], also_dominant: false, carrier: true, chip_caution: false, clinvar_id: "1" },
    { variant: "rs2", chrom: "17", pos: 2, gene: "BRCA1", significance: "Pathogenic", evidence: "multiple_labs", stars: 2, conditions: ["Breast cancer"], genotype: "CT", copies: 1, inheritance: ["AD"], also_dominant: true, carrier: false, chip_caution: false, clinvar_id: "2" },
    { variant: "rs3", chrom: "X", pos: 3, gene: "F8", significance: "Likely pathogenic", evidence: "single_lab", stars: 1, conditions: ["Hemophilia"], genotype: "GG", copies: 2, inheritance: ["XLR"], also_dominant: false, carrier: true, chip_caution: true, clinvar_id: "3" },
  ],
  notable_variants: [{ trait: "Type 2 diabetes", variant: "rs7903146", gene: "TCF7L2", risk_allele: "T", genotype: "TT", copies: 2, odds_ratio: 1.4, confidence_interval: "1.3-1.5", p_value: "1e-50", strength: "strong", has_polygenic_score: true, study: "DIAGRAM", pubmed: "1" }],
  polygenic_scores: [score("coronary artery disease", "Cardiovascular disease", "very_high", "strong"), score("height", "Body measurement", "high", "moderate"), score("asthma", "Immune system disorder", "low", "weak")],
  markers: [
    { rsid: "rs12913832", category: "trait", gene: "HERC2", label: "Eye colour", effect_allele: "G", genotype: "GG", copies: 2, interpretation: "Likely blue eyes", note: null },
    { rsid: "rs4988235", category: "trait", gene: "MCM6", label: "Lactose tolerance", effect_allele: "A", genotype: null, copies: null, interpretation: null, note: null },
  ],
  drug_response: {
    genes: [
      { gene: "CYP2C19", diplotype: "*2/*2", phenotype: "Poor Metabolizer", activity_score: "0", missing_positions: false },
      { gene: "CYP2D6", diplotype: "*1/*1", phenotype: "Normal Metabolizer", activity_score: "2", missing_positions: true },
    ],
    guidance: [{ drug: "Clopidogrel", source: "CPIC", recommendation: "Use an alternative", implications: ["CYP2C19: reduced activation"], classification: "Strong", population: "general", genotypes: ["*2/*2"], url: "https://example.org" }],
    annotations: [{ annotation: "a1", variant: "rs1", gene: "VKORC1", level: "1A", category: "Dosage", drugs: "warfarin", phenotypes: "", genotype: "AA", text: "Lower dose" }],
    positions_read: 90,
    positions_total: 100,
  },
};

function state(over: Partial<DnaState> = {}): DnaState {
  const install = { active: false, progress: null, stats: { bytesPerSecond: null, etaMs: null }, stageStartedAt: null, error: null, stopping: null, start: vi.fn() };
  return { status: STATUS, install: install as never, files: [file({})], progress: {}, started: {}, analyzing: false, best: "f1", revision: 1, refresh: vi.fn(), ...over };
}

beforeAll(() => {
  Element.prototype.scrollTo ??= function scrollTo() {};
  Blob.prototype.arrayBuffer ??= function arrayBuffer(this: Blob) {
    return new Promise<ArrayBuffer>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.readAsArrayBuffer(this);
    });
  };
});

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  onCommand("dna_section", (args?: Record<string, unknown>) => {
    const name = (args as { section: string }).section;
    return { section: name, source: file({}), value: SECTIONS[name] ?? null };
  });
});

afterEach(() => localStorage.clear());

describe.each(["en", "tr"] as const)("dna page (%s)", (lang) => {
  beforeEach(() => setDeviceLanguage(lang));

  test.each(["summary", "ancestry", "lineages", "findings", "risks", "variants", "traits", "drugs"] as const)("the %s topic shows what was found and opens its details", async (topic) => {
    const profile = `p-${lang}-${topic}`;
    localStorage.setItem(`blackshard.dna.topic.${profile}`, JSON.stringify(topic));
    render(<DnaPage profileId={profile} dna={state()} />);
    const nav = await screen.findByRole("navigation", { name: t.dna.nav.label });
    expect(within(nav).getByRole("button", { name: new RegExp(t.dna.nav[topic]) })).toHaveAttribute("aria-current", "page");
    await waitFor(() => expect(commandCalls("dna_section").length).toBeGreaterThanOrEqual(11));
    await waitFor(() => expect(document.querySelector("main, [data-slot='page']")?.textContent ?? document.body.textContent).toMatch(/./));
    for (const button of screen.queryAllByRole("button", { expanded: false })) fireEvent.click(button);
    expect(screen.queryAllByRole("button", { expanded: false })).toHaveLength(0);
  });

  test("the menu switches topics and lists findings and drug genes", async () => {
    render(<DnaPage profileId={`menu-${lang}`} dna={state()} />);
    const nav = await screen.findByRole("navigation", { name: t.dna.nav.label });
    fireEvent.click(within(nav).getByRole("button", { name: new RegExp(t.dna.nav.findings) }));
    expect((await screen.findAllByText(/CFTR|BRCA1/)).length).toBeGreaterThan(0);
    fireEvent.click(within(nav).getByRole("button", { name: new RegExp(t.dna.nav.drugs) }));
    expect((await screen.findAllByText(/CYP2C19/)).length).toBeGreaterThan(0);
    fireEvent.click(within(nav).getByRole("button", { name: new RegExp(t.dna.nav.files) }));
    expect(screen.getByText("genome.txt")).toBeInTheDocument();
  });

  test("results that fail to load or are missing show calm empty states", async () => {
    const user = userEvent.setup();
    onCommand("dna_section", (args?: Record<string, unknown>) => {
      if ((args as { section: string }).section === "clinvar") throw { code: "db", message: "Results could not be read" };
      return { section: (args as { section: string }).section, source: null, value: null };
    });
    render(<DnaPage profileId={`empty-${lang}`} dna={state()} />);
    const nav = await screen.findByRole("navigation", { name: t.dna.nav.label });
    for (const key of ["ancestry", "lineages", "findings", "risks", "variants", "traits", "drugs"] as const) {
      fireEvent.click(within(nav).getByRole("button", { name: new RegExp(t.dna.nav[key]) }));
    }
    await user.click(within(nav).getByRole("button", { name: new RegExp(t.dna.nav.findings) }));
    expect(await screen.findByText(t.dna.topic.failedTitle(t.dna.nav.findings))).toBeInTheDocument();
    expect(screen.getByText("Results could not be read")).toBeInTheDocument();
    expect(screen.queryByText(t.dna.summary.findingsNone)).not.toBeInTheDocument();
    await user.click(within(nav).getByRole("button", { name: new RegExp(t.dna.nav.drugs) }));
    expect(screen.queryByText(/Results could not be read/)).not.toBeInTheDocument();
  });

  test("a section that fails never shows a reassuring result, on the cards, in the navigation or on its page", async () => {
    let fail = true;
    onCommand("dna_section", (args?: Record<string, unknown>) => {
      if (fail) throw { code: "db", message: "dna_section" };
      return { section: (args as { section: string }).section, source: null, value: null };
    });
    render(<DnaPage profileId={`failing-${lang}`} dna={state()} />);
    const nav = await screen.findByRole("navigation", { name: t.dna.nav.label });
    expect(await screen.findByText(t.dna.topic.someFailed)).toBeInTheDocument();
    const S = t.dna.summary;
    const N = t.dna.navSub;
    for (const calm of [S.lineFindingsNone, S.lineRisksNone, S.lineDrugsNone, S.findingsNone, S.drugsNone, S.raisedNone, N.findingsNone, N.drugsNone, N.risks(0)]) {
      expect(screen.queryByText(calm)).not.toBeInTheDocument();
    }
    expect(screen.queryByText("0/0")).not.toBeInTheDocument();
    expect(within(nav).getAllByText(new RegExp(t.ui.loadError.valueUnknown)).length).toBeGreaterThanOrEqual(7);
    fireEvent.click(within(nav).getByRole("button", { name: new RegExp(t.dna.nav.findings) }));
    expect(await screen.findByText(t.dna.topic.failedTitle(t.dna.nav.findings))).toBeInTheDocument();
    expect(screen.queryByText(t.dna.summary.findingsNone)).not.toBeInTheDocument();
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: t.common.retry }));
    await waitFor(() => expect(screen.queryByText(t.dna.topic.failedTitle(t.dna.nav.findings))).not.toBeInTheDocument());
  });

  test("before any analysis the page asks for a file and uploads it in chunks after consent", async () => {
    const user = userEvent.setup();
    const refresh = vi.fn();
    onCommands({ dna_upload_begin: "0123456789abcdef0123456789abcdef", dna_upload_chunk: null, dna_upload_finish: file({ status: "pending" }), dna_upload_abort: null });
    render(<DnaPage profileId={`new-${lang}`} dna={state({ files: [], best: null, refresh })} />);
    expect(screen.getByText(t.dna.files.emptyTitle)).toBeInTheDocument();
    const drop = screen.getByText(t.dna.files.emptyTitle).closest("div")!.parentElement!;
    const dna = new File(["rs1\t1\t100\tAA\n"], "genome.txt", { type: "text/plain" });
    fireEvent.drop(drop, { dataTransfer: { files: [dna], types: ["Files"] } });
    expect(await screen.findByText(t.dna.files.consentFirst)).toBeInTheDocument();
    await user.click(screen.getByText(t.dna.files.consent));
    fireEvent.drop(drop, { dataTransfer: { files: [dna], types: ["Files"] } });
    await waitFor(() => expect(commandCalls("dna_upload_finish")).toHaveLength(1));
    expect(commandCalls("dna_upload_finish")[0].args).toMatchObject({ name: "genome.txt" });
    expect(refresh).toHaveBeenCalled();
  });

  test("a failed upload is aborted and reported with the file name", async () => {
    const user = userEvent.setup();
    onCommands({ dna_upload_begin: "0123456789abcdef0123456789abcdef", dna_upload_abort: null });
    onCommand("dna_upload_chunk", () => {
      throw { code: "io", message: "Disk full" };
    });
    render(<DnaPage profileId={`fail-${lang}`} dna={state({ files: [], best: null })} />);
    await user.click(screen.getByText(t.dna.files.consent));
    const drop = screen.getByText(t.dna.files.emptyTitle).closest("div")!.parentElement!;
    fireEvent.drop(drop, { dataTransfer: { files: [new File(["x"], "bad.txt")], types: ["Files"] } });
    expect(await screen.findByText("bad.txt: Disk full")).toBeInTheDocument();
    await waitFor(() => expect(commandCalls("dna_upload_abort")).toHaveLength(1));
  });

  test("files can be re-analysed, deleted and the reference data removed", async () => {
    const user = userEvent.setup();
    const refresh = vi.fn();
    onCommands({ dna_reanalyze: null, dna_delete: null, dna_remove: { ...STATUS, dataReady: false } });
    const files = [file({}), file({ id: "f2", name: "broken.txt", status: "failed", error: "Unreadable file", kind: null, sex: null, genotypes: null }), file({ id: "f3", name: "queued.txt", status: "pending", analyzedAt: null })];
    render(<DnaPage profileId={`files-${lang}`} dna={state({ files, refresh, progress: { f3: { fileId: "f3", status: "running", stage: "impute", progress: 0.4, part: 3, parts: 22, error: null } }, started: { f3: Date.now() - 5000 } })} />);
    const nav = await screen.findByRole("navigation", { name: t.dna.nav.label });
    await user.click(within(nav).getByRole("button", { name: new RegExp(t.dna.nav.files) }));
    expect(screen.getByText("Unreadable file")).toBeInTheDocument();
    await user.click(screen.getAllByRole("button", { name: new RegExp(t.dna.files.reanalyze) })[1]);
    await waitFor(() => expect(commandCalls("dna_reanalyze")[0].args).toEqual({ id: "f2" }));
    await user.click(screen.getAllByRole("button", { name: new RegExp(t.dna.files.delete) })[0]);
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: t.dna.confirm.delete }));
    await waitFor(() => expect(commandCalls("dna_delete")[0].args).toEqual({ id: "f1" }));
    expect(screen.getByRole("button", { name: new RegExp(t.dna.files.data.remove) })).toBeDisabled();
  });
});

describe("dna insights", () => {
  test("findings, scores, variants and drug genes are grouped by what they mean", () => {
    const groups = clinvarGroups(SECTIONS.clinvar as never);
    expect(groups.doctor.map((f) => f.gene)).toEqual(["BRCA1"]);
    expect(groups.carrier.map((f) => f.gene)).toEqual(["CFTR"]);
    expect(groups.caution.map((f) => f.gene)).toEqual(["F8"]);
    expect(xLinked(groups.caution[0])).toBe(true);
    const scores = scoreGroups(SECTIONS.polygenic_scores as never);
    expect(scores.alarming.map((s) => s.trait)).toEqual(["coronary artery disease"]);
    expect(scores.lowered).toEqual([]);
    expect(notableHighlights(SECTIONS.notable_variants as never)).toHaveLength(1);
    const drugs = SECTIONS.drug_response as { genes: never[]; guidance: never[] };
    expect(alteredGenes(drugs.genes).map((g: { gene: string }) => g.gene)).toEqual(["CYP2C19"]);
    expect(guidanceFor(drugs.guidance, alteredGenes(drugs.genes))).toHaveLength(1);
    expect(drugsFor(drugs.guidance)).toEqual(["clopidogrel"]);
    expect(maternalMeaning("H1a", { H: "Europe", H1: "Iberia" })).toBe("Iberia");
    expect(maternalMeaning(null, {})).toBeNull();
    expect(paternalMeaning(["R", "R1b"], "R1b-U106", { R1b: "West" })).toBe("West");
    expect(paternalMeaning(undefined, null, {})).toBeNull();
    const uncertain = { name: "Unclear", meaning: (list: string) => `one of ${list}` };
    expect(phenotypeOf({ gene: "G", diplotype: "", phenotype: "", activity_score: "", missing_positions: false }, {}, {}, uncertain).severity).toBe("none");
    expect(phenotypeOf({ gene: "G", diplotype: "", phenotype: "Poor Metabolizer", activity_score: "", missing_positions: false }, {}, {}, uncertain).severity).toBe("high");
    expect(phenotypeOf({ gene: "G", diplotype: "", phenotype: "A / B", activity_score: "", missing_positions: false }, {}, {}, uncertain).meaning).toBe("one of A, B");
  });
});
