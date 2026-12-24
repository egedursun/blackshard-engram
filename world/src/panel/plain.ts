export const PLAIN_LIMIT = 160;

export function plain(markdown: string, limit = PLAIN_LIMIT): string {
  const lines: string[] = [];
  for (const raw of markdown.split(/\r?\n/)) {
    let line = raw.trim();
    if (/^(```|~~~)/.test(line) || /^[-*_= ]{3,}$/.test(line)) continue;
    line = line
      .replace(/^>+\s*/, "")
      .replace(/^#+\s*/, "")
      .replace(/^([-*+]|\d+\.)\s+/, "")
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/<[^>]*>/g, "")
      .replace(/[*`~|]/g, "")
      .replace(/(^|[^\p{L}\p{N}_])_+|_+(?=[^\p{L}\p{N}_]|$)/gu, "$1")
      .replace(/\s+/g, " ")
      .trim();
    if (line) lines.push(line);
  }
  const joined = lines.join(" ");
  if ([...joined].length <= limit) return joined;
  return `${[...joined].slice(0, limit - 1).join("").trimEnd()}…`;
}
