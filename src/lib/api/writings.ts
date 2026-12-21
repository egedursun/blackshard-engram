import { blobBytes, call, loadPreview, upload } from "./core";
import type { StyleChannel, StyleTarget } from "./style";

export type WritingCategory = "eser" | "mesaj" | "mektup" | "sosyal" | "belge" | "gorus" | "not" | "diger";

export type SourceKind = "text" | "code" | "document";

export interface WritingDto {
  id: string;
  category: WritingCategory;
  title: string | null;
  platform: string | null;
  writtenOn: string | null;
  body: string;
  wordCount: number;
  sourceName: string | null;
  sourceKind: SourceKind | null;
  sourceFormat: string | null;
  links: string[];
  styleChannel?: StyleChannel | null;
  styleTarget?: StyleTarget | null;
  styleBy?: "engrave" | "owner" | null;
  createdAt: number;
  updatedAt: number;
}

export interface WritingInput {
  category: WritingCategory;
  title: string | null;
  platform: string | null;
  writtenOn: string | null;
  body: string;
  sourceName: string | null;
  sourceKind: SourceKind | null;
  sourceFormat: string | null;
  links: string[];
}

export interface ExtractedFile {
  text: string;
  kind: SourceKind;
  format: string;
  fileName: string;
}

export interface FormatGroup {
  label: string;
  extensions: string[];
}

export const writingApi = {
  listWritings: () => call<WritingDto[]>("list_writings"),
  createWriting: (input: WritingInput) => call<WritingDto>("create_writing", { input }),
  updateWriting: (id: string, input: WritingInput) => call<WritingDto>("update_writing", { id, input }),
  deleteWriting: (id: string) => call<void>("delete_writing", { id }),
  importFormats: () => call<FormatGroup[]>("import_formats"),
  extractFile: (file: File) =>
    upload<ExtractedFile>("extract_file", () => blobBytes(file), {
      headers: { "x-file-name": encodeURIComponent(file.name) },
      preview: loadPreview ? async () => (await loadPreview!()).previewExtract(file) : undefined,
    }),
};
