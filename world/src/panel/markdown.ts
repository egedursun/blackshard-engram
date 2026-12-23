import type { FileView } from "../protocol";

export const FILES_ROUTE = "/api/files/";

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" };

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"'`]/g, (c) => ESCAPES[c]);
}

function fileOf(url: string, files: FileView[]): FileView | null {
  if (!url.startsWith(FILES_ROUTE)) return null;
  const id = url.slice(FILES_ROUTE.length);
  if (!/^[A-Za-z0-9_-]+$/.test(id)) return null;
  return files.find((f) => f.file_id === id) ?? { file_id: id, url, kind: "document", name: id, mime: "application/octet-stream", size: 0 };
}

export function safeLink(url: string): string | null {
  const u = url.trim();
  if (u.startsWith(FILES_ROUTE)) return fileOf(u, []) ? u : null;
  if (/^https?:\/\/[^\s<>"'`]+$/i.test(u)) return u;
  if (/^mailto:[^\s<>"'`]+$/i.test(u)) return u;
  return null;
}

function fileHtml(file: FileView, label: string): string {
  const src = escapeHtml(file.url);
  const name = escapeHtml(label || file.name);
  if (file.kind === "image") return `<img class="md-image" src="${src}" alt="${name}" loading="lazy">`;
  if (file.kind === "audio") return `<span class="md-audio"><span class="md-audio-name">${name}</span><audio controls preload="none" src="${src}"></audio></span>`;
  return `<a class="md-file" href="${src}" download="${escapeHtml(file.name)}"><span aria-hidden="true">⤓</span> ${name}</a>`;
}

type Ctx = { files: FileView[] };

function findClose(text: string, from: number, open: string, close: string): number {
  let depth = 0;
  for (let i = from; i < text.length; i++) {
    if (text[i] === "\\") {
      i++;
      continue;
    }
    if (text[i] === open) depth++;
    else if (text[i] === close) {
      if (depth === 0) return i;
      depth--;
    }
  }
  return -1;
}

function inline(text: string, ctx: Ctx): string {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === "\\" && i + 1 < text.length && /[\\`*_[\]()#!>~-]/.test(text[i + 1])) {
      out += escapeHtml(text[i + 1]);
      i += 2;
      continue;
    }
    if (c === "`") {
      const end = text.indexOf("`", i + 1);
      if (end > i) {
        out += `<code>${escapeHtml(text.slice(i + 1, end))}</code>`;
        i = end + 1;
        continue;
      }
    }
    if ((c === "!" && text[i + 1] === "[") || c === "[") {
      const image = c === "!";
      const start = image ? i + 2 : i + 1;
      const close = findClose(text, start, "[", "]");
      if (close > 0 && text[close + 1] === "(") {
        const end = findClose(text, close + 2, "(", ")");
        if (end > 0) {
          const label = text.slice(start, close);
          const url = text.slice(close + 2, end).trim().split(/\s+/)[0] ?? "";
          const file = fileOf(url, ctx.files);
          if (file) {
            const kind = image && file.kind === "document" ? { ...file, kind: "image" as const } : file;
            out += fileHtml(kind, label);
          } else if (!image && safeLink(url)) {
            out += `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer nofollow">${inline(label, ctx)}</a>`;
          } else {
            out += escapeHtml(label);
          }
          i = end + 1;
          continue;
        }
      }
    }
    if ((c === "*" || c === "_") && text[i + 1] === c) {
      const end = text.indexOf(c + c, i + 2);
      if (end > i + 2) {
        out += `<strong>${inline(text.slice(i + 2, end), ctx)}</strong>`;
        i = end + 2;
        continue;
      }
    }
    if ((c === "*" || c === "_") && text[i + 1] !== " " && text[i + 1] !== c) {
      const end = text.indexOf(c, i + 1);
      const word = c === "_" ? /\w/.test(text[i - 1] ?? "") : false;
      if (end > i + 1 && text[end - 1] !== " " && !word) {
        out += `<em>${inline(text.slice(i + 1, end), ctx)}</em>`;
        i = end + 1;
        continue;
      }
    }
    if (c === "~" && text[i + 1] === "~") {
      const end = text.indexOf("~~", i + 2);
      if (end > i + 2) {
        out += `<del>${inline(text.slice(i + 2, end), ctx)}</del>`;
        i = end + 2;
        continue;
      }
    }
    if (c === "h" && /^https?:\/\//i.test(text.slice(i, i + 8)) && !/\w/.test(text[i - 1] ?? "")) {
      const m = /^https?:\/\/[^\s<>"'`]+/i.exec(text.slice(i));
      if (m) {
        const url = m[0].replace(/[.,;:!?)]+$/, "");
        out += `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer nofollow">${escapeHtml(url)}</a>`;
        i += url.length;
        continue;
      }
    }
    out += escapeHtml(c);
    i++;
  }
  return out;
}

type Block = { kind: "p" | "h" | "quote" | "ul" | "ol" | "code" | "hr"; lines: string[]; level?: number; lang?: string };

function blocks(md: string): Block[] {
  const lines = md.replace(/\r\n?/g, "\n").split("\n");
  const out: Block[] = [];
  let i = 0;
  const push = (b: Block) => out.push(b);
  while (i < lines.length) {
    const line = lines[i];
    const fence = /^\s*(```|~~~)\s*([\w+-]*)\s*$/.exec(line);
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) body.push(lines[i++]);
      i++;
      push({ kind: "code", lines: body, lang: fence[2] });
      continue;
    }
    if (!line.trim()) {
      i++;
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      push({ kind: "h", lines: [heading[2].replace(/\s+#+\s*$/, "")], level: Math.min(heading[1].length + 2, 6) });
      i++;
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      push({ kind: "hr", lines: [] });
      i++;
      continue;
    }
    if (/^\s*>/.test(line)) {
      const body: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) body.push(lines[i++].replace(/^\s*>\s?/, ""));
      push({ kind: "quote", lines: body });
      continue;
    }
    const bullet = /^\s*[-*+]\s+/;
    const number = /^\s*\d+[.)]\s+/;
    if (bullet.test(line) || number.test(line)) {
      const ordered = number.test(line);
      const marker = ordered ? number : bullet;
      const items: string[] = [];
      while (i < lines.length && lines[i].trim()) {
        if (marker.test(lines[i])) items.push(lines[i].replace(marker, ""));
        else if (items.length && /^\s+/.test(lines[i])) items[items.length - 1] += "\n" + lines[i].trim();
        else break;
        i++;
      }
      push({ kind: ordered ? "ol" : "ul", lines: items });
      continue;
    }
    const body: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,6})\s/.test(lines[i]) && !/^\s*(```|~~~)/.test(lines[i]) && !/^\s*>/.test(lines[i])) {
      if (body.length && (bullet.test(lines[i]) || number.test(lines[i]))) break;
      body.push(lines[i++]);
    }
    push({ kind: "p", lines: body });
  }
  return out;
}

export function render(md: string, files: FileView[] = []): string {
  const ctx: Ctx = { files };
  const html: string[] = [];
  for (const b of blocks(md)) {
    const joined = (ls: string[]) => ls.map((l) => inline(l, ctx)).join("<br>");
    if (b.kind === "code") html.push(`<pre><code>${escapeHtml(b.lines.join("\n"))}</code></pre>`);
    else if (b.kind === "h") html.push(`<h${b.level}>${inline(b.lines[0], ctx)}</h${b.level}>`);
    else if (b.kind === "hr") html.push("<hr>");
    else if (b.kind === "quote") html.push(`<blockquote>${render(b.lines.join("\n"), files)}</blockquote>`);
    else if (b.kind === "ul" || b.kind === "ol") html.push(`<${b.kind}>${b.lines.map((l) => `<li>${joined(l.split("\n"))}</li>`).join("")}</${b.kind}>`);
    else html.push(`<p>${joined(b.lines)}</p>`);
  }
  return html.join("");
}
