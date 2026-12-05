export type TokenKind = "keyword" | "string" | "property" | "function" | "number" | "punct" | "plain";

export interface Token {
  text: string;
  kind: TokenKind;
}

const KEYWORDS = new Set(["from", "import", "const", "await", "new", "print", "curl", "return", "async", "def"]);

const RULES: [RegExp, TokenKind | "word" | "flag"][] = [
  [/https?:\/\/[^\s'"\\]+/y, "string"],
  [/"(?:[^"\\\n]|\\.)*"(?=\s*:)/y, "property"],
  [/"(?:[^"\\\n]|\\.)*"/y, "string"],
  [/-{1,2}[A-Za-z][\w-]*/y, "flag"],
  [/[A-Za-z_]\w*(?==(?!=))/y, "property"],
  [/[A-Za-z_]\w*(?=:(?!:))/y, "property"],
  [/[A-Za-z_]\w*(?=\()/y, "function"],
  [/[A-Za-z_]\w*/y, "word"],
  [/\d+(?:\.\d+)?/y, "number"],
  [/[(){}[\],.:;=\\']/y, "punct"],
];

export function highlight(code: string): Token[] {
  const out: Token[] = [];
  let pos = 0;
  const push = (text: string, kind: TokenKind) => {
    const last = out[out.length - 1];
    if (last && last.kind === kind) last.text += text;
    else out.push({ text, kind });
  };
  while (pos < code.length) {
    let matched = false;
    for (const [rule, kind] of RULES) {
      rule.lastIndex = pos;
      const m = rule.exec(code);
      if (!m) continue;
      const text = m[0];
      if (kind === "flag") {
        const before = pos === 0 ? " " : code[pos - 1];
        if (!/\s/.test(before)) continue;
        push(text, "keyword");
      } else if (kind === "word") {
        push(text, KEYWORDS.has(text) ? "keyword" : "plain");
      } else {
        push(text, kind);
      }
      pos += text.length;
      matched = true;
      break;
    }
    if (!matched) {
      push(code[pos], "plain");
      pos += 1;
    }
  }
  return out;
}
