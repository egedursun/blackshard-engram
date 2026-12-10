import type { DnaFile, DnaStatus } from "@/lib/api";

export const NOT_DNA = Symbol("not dna");

const DNA_BYTES = 8_390_000_000;
const now = Date.now();
const params = () => new URLSearchParams(window.location.search);

let downloaded = params().get("dna") === "missing" ? 0 : DNA_BYTES;
let installing = false;
let stopRequested = false;
let files: DnaFile[] =
  params().get("dna") === "missing" || params().get("dna") === "empty"
    ? []
    : [
        { id: "d1".repeat(16), name: "genome_v5_full.txt", bytes: 24_812_331, sha256: "a".repeat(64), status: "done", kind: "chip", vendor: "23andMe", build: 37, sex: "female", genotypes: 638_412, error: null, pack: "preview", seconds: 274, createdAt: now - 3 * 86_400_000, analyzedAt: now - 3 * 86_400_000 + 274_000 },
        { id: "d2".repeat(16), name: "AncestryDNA.txt", bytes: 18_220_118, sha256: "b".repeat(64), status: "done", kind: "chip", vendor: "AncestryDNA", build: 37, sex: "female", genotypes: 677_436, error: null, pack: "preview", seconds: 291, createdAt: now - 2 * 86_400_000, analyzedAt: now - 2 * 86_400_000 + 291_000 },
      ];
let data: Record<string, unknown> | null = null;

async function results(): Promise<Record<string, unknown>> {
  if (!data) data = (await import("./preview-dna.json")).default as Record<string, unknown>;
  return data;
}

function status(): DnaStatus {
  const ready = downloaded >= DNA_BYTES;
  return { ready, dataReady: ready, runtimeReady: ready, javaReady: true, installing, engineAvailable: true, downloadedBytes: downloaded, expectedBytes: DNA_BYTES, requiredBytes: ready ? 0 : DNA_BYTES - downloaded + 2_147_483_648, freeBytes: 182_000_000_000, pack: "preview" };
}

const STEPS: { stage: string; part?: number }[] = [
  { stage: "start" },
  { stage: "read" },
  { stage: "markers" },
  { stage: "clinvar" },
  { stage: "lineages" },
  { stage: "ancestry" },
  ...Array.from({ length: 22 }, (_, i) => ({ stage: "impute", part: i + 1 })),
  { stage: "regions" },
  { stage: "drugs" },
];

function analyse(file: DnaFile, emit: (event: string, payload: unknown) => void) {
  if (downloaded < DNA_BYTES) return;
  let step = 0;
  files = files.map((f) => (f.id === file.id ? { ...f, status: "running" } : f));
  const tick = () => {
    if (!files.some((f) => f.id === file.id)) return;
    if (step >= STEPS.length) {
      files = files.map((f) => (f.id === file.id ? { ...f, status: "done", kind: "chip", vendor: "MyHeritage", build: 37, sex: "female", genotypes: 609_116, seconds: 268, analyzedAt: Date.now() } : f));
      emit("dna://analysis", { fileId: file.id, status: "done", stage: null, progress: 1, part: null, parts: null, error: null });
      return;
    }
    const s = STEPS[step];
    emit("dna://analysis", { fileId: file.id, status: "running", stage: s.stage, progress: step / STEPS.length, part: s.part ?? null, parts: s.part ? 22 : null, error: null });
    step += 1;
    setTimeout(tick, 700);
  };
  tick();
}

function added(name: string, bytes: number): DnaFile {
  return { id: Math.random().toString(16).slice(2).padEnd(32, "0").slice(0, 32), name, bytes, sha256: "c".repeat(64), status: "pending", kind: null, vendor: null, build: null, sex: null, genotypes: null, error: null, pack: null, seconds: null, createdAt: Date.now(), analyzedAt: null };
}

export async function dnaPreview(cmd: string, args: Record<string, unknown> | undefined, emit: (event: string, payload: unknown) => void): Promise<unknown> {
  switch (cmd) {
    case "dna_status":
      return status();
    case "dna_install": {
      installing = true;
      stopRequested = false;
      try {
        while (downloaded < DNA_BYTES) {
          await new Promise((r) => setTimeout(r, 300));
          if (stopRequested) throw { code: "cancelled", message: "Download stopped." };
          downloaded = Math.min(DNA_BYTES, downloaded + 120_000_000);
          emit("dna://install-progress", { stage: "download", downloadedBytes: downloaded, totalBytes: DNA_BYTES });
        }
        emit("dna://install-progress", { stage: "runtime", downloadedBytes: DNA_BYTES, totalBytes: DNA_BYTES });
        await new Promise((r) => setTimeout(r, 1200));
        emit("dna://install-progress", { stage: "done", downloadedBytes: DNA_BYTES, totalBytes: DNA_BYTES });
      } finally {
        installing = false;
      }
      for (const f of files.filter((x) => x.status === "pending")) analyse(f, emit);
      return status();
    }
    case "dna_remove":
      downloaded = 0;
      return status();
    case "download_stop":
      if (args?.kind !== "dna") return NOT_DNA;
      stopRequested = true;
      if (args?.discard) downloaded = 0;
      return undefined;
    case "dna_files":
      return { files, analyzing: files.find((f) => f.status === "running")?.id ?? null };
    case "dna_pick":
    case "dna_add": {
      const file = added("MyHeritage_raw_dna.csv", 21_402_998);
      files = [file, ...files];
      analyse(file, emit);
      return { added: [file], errors: [] };
    }
    case "dna_upload_begin":
      return "e".repeat(32);
    case "dna_upload_chunk":
    case "dna_upload_abort":
      return undefined;
    case "dna_upload_finish": {
      const file = added(String(args?.name ?? "dna.txt"), 21_402_998);
      files = [file, ...files];
      analyse(file, emit);
      return file;
    }
    case "dna_delete":
      files = files.filter((f) => f.id !== args?.id);
      return undefined;
    case "dna_reanalyze": {
      const file = files.find((f) => f.id === args?.id);
      if (file) analyse(file, emit);
      return undefined;
    }
    case "dna_section": {
      const section = String(args?.section);
      const done = files.filter((f) => f.analyzedAt !== null).sort((a, b) => Number(a.kind !== "wgs") - Number(b.kind !== "wgs") || (b.genotypes ?? 0) - (a.genotypes ?? 0));
      const source = (args?.fileId ? files.find((f) => f.id === args.fileId) : done[0]) ?? null;
      if (!source || source.analyzedAt === null) return { section, source: null, value: null };
      const value = (await results())[section] ?? null;
      return { section, source: value === null ? null : source, value };
    }
    default:
      return NOT_DNA;
  }
}
