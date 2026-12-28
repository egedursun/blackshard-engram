import type { DeckBlock, DeckSlide, SheetValue } from "./api";

function bullet(line: string): [number, string] | null {
  let indent = 0;
  for (const c of line) {
    if (c === " ") indent += 1;
    else if (c === "\t") indent += 2;
    else break;
  }
  const rest = line.trimStart();
  let text: string | null = null;
  for (const mark of ["- ", "* ", "+ "]) if (text === null && rest.startsWith(mark)) text = rest.slice(2);
  if (text === null) {
    const digits = /^\d+/.exec(rest)?.[0].length ?? 0;
    if (digits > 0 && rest.slice(digits).startsWith(". ")) text = rest;
  }
  return text === null ? null : [Math.min(Math.floor(indent / 2), 4), text];
}

function slideOf(lines: string[]): DeckSlide {
  let title: string | null = null;
  const body: DeckBlock[] = [];
  const notes: string[] = [];
  let inNotes = false;
  let code: string[] | null = null;
  const para: string[] = [];
  const flush = () => {
    if (para.length) {
      body.push({ type: "para", text: para.join(" ") });
      para.length = 0;
    }
  };
  for (const line of lines) {
    if (inNotes) {
      notes.push(line);
      continue;
    }
    if (code) {
      if (line.trimStart().startsWith("```")) {
        body.push({ type: "code", text: code.join("\n") });
        code = null;
      } else code.push(line);
      continue;
    }
    const trimmed = line.trim();
    const note = ["Notes:", "Note:", "???"].find((p) => trimmed.startsWith(p));
    if (note !== undefined) {
      flush();
      inNotes = true;
      const rest = trimmed.slice(note.length).trim();
      if (rest) notes.push(rest);
      continue;
    }
    if (trimmed.startsWith("```")) {
      flush();
      code = [];
      continue;
    }
    if (title === null && body.length === 0 && para.length === 0 && trimmed.startsWith("#")) {
      const heading = trimmed.replace(/^#+/, "").trim();
      if (heading) {
        title = heading;
        continue;
      }
    }
    if (!trimmed) {
      flush();
      continue;
    }
    const listed = bullet(line);
    if (listed) {
      flush();
      body.push({ type: "bullet", level: listed[0], text: listed[1] });
      continue;
    }
    para.push(trimmed.startsWith("#") ? trimmed.replace(/^#+/, "").trim() : trimmed);
  }
  if (code) body.push({ type: "code", text: code.join("\n") });
  flush();
  return { title, body, notes: notes.join("\n").trim() };
}

export function parseDeck(text: string): DeckSlide[] {
  const slides: DeckSlide[] = [];
  let lines: string[] = [];
  let fenced = false;
  for (const line of text.split(/\r?\n/)) {
    if (line.trimStart().startsWith("```")) fenced = !fenced;
    if (!fenced && line.trim() === "---") {
      slides.push(slideOf(lines));
      lines = [];
    } else lines.push(line);
  }
  slides.push(slideOf(lines));
  return slides.filter((s) => s.title !== null || s.body.length > 0 || s.notes !== "");
}

function delimiterOf(text: string): string {
  const first = text.split("\n").find((l) => l.trim() !== "") ?? "";
  let commas = 0;
  let semicolons = 0;
  let quoted = false;
  let depth = 0;
  for (const c of first) {
    if (c === '"') quoted = !quoted;
    else if (!quoted && c === "(") depth++;
    else if (!quoted && c === ")") depth--;
    else if (!quoted && depth <= 0 && c === ",") commas++;
    else if (!quoted && depth <= 0 && c === ";") semicolons++;
  }
  return semicolons > commas ? ";" : ",";
}

function csvRows(text: string, split: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let touched = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    touched = true;
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
      continue;
    }
    if (c === '"' && cell === "") quoted = true;
    else if (c === split) {
      row.push(cell);
      cell = "";
    } else if (c === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      touched = false;
    } else if (c !== "\r") cell += c;
  }
  if (touched || cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

function literal(raw: string, decimalComma: boolean): SheetValue {
  const t = raw.trim();
  if (!t) return { type: "empty" };
  const normalized = decimalComma && t.split(",").length === 2 && !t.includes(".") ? t.replace(",", ".") : t;
  if (/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(normalized) || /^[+-]?(inf|infinity|nan)$/i.test(normalized)) {
    const n = Number(normalized);
    if (Number.isFinite(n)) return { type: "number", value: n };
  }
  const upper = t.toUpperCase();
  if (upper === "TRUE") return { type: "bool", value: true };
  if (upper === "FALSE") return { type: "bool", value: false };
  return { type: "text", value: raw };
}

export function sheetValues(text: string): SheetValue[][] {
  const split = delimiterOf(text);
  return csvRows(text, split).map((row) => row.map((raw) => literal(raw, split === ";")));
}
