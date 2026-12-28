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

export const api = { openExternal };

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
