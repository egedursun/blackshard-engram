type Opener = (url: string) => Promise<boolean>;

let opener: Opener | null = null;

export function setOpener(next: Opener | null): void {
  opener = next;
}

async function openExternal(url: string): Promise<void> {
  if (opener) {
    if (!(await opener(url))) throw new Error("not opened");
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

export type ArtifactKind = "document" | "code" | "html" | "svg" | "slides" | "sheet";

export type SheetValue = { type: "empty" } | { type: "number"; value: number } | { type: "text"; value: string } | { type: "bool"; value: boolean } | { type: "error"; value: string };

export type DeckBlock = { type: "bullet"; level: number; text: string } | { type: "para"; text: string } | { type: "code"; text: string };

export interface DeckSlide {
  title: string | null;
  body: DeckBlock[];
  notes: string;
}

export const api = {
  openExternal,
  deckParse: async (text: string): Promise<DeckSlide[]> => (await import("./office")).parseDeck(text),
  sheetEvaluate: async (text: string): Promise<SheetValue[][]> => (await import("./office")).sheetValues(text),
};

export interface ChatToolBlock {
  type: "tool";
  id: string;
  name: string;
  input: unknown;
  status: "running" | "done" | "error";
  result?: string;
}

export interface ChatNoteBlock {
  type: "note";
  text: string;
}

export interface Photo {
  id: string;
  caption: string | null;
  path: string;
  mime: string;
}
