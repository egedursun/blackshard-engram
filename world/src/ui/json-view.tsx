import { Fragment, useMemo, useState } from "react";

import { useLang, useUi } from "./i18n";
import { CodeBlock } from "./chat/code-block";

export type JsonKind = "key" | "string" | "number" | "boolean" | "null" | "plain";

export type JsonToken = { kind: JsonKind; text: string };

export type JsonPart = { code: string; tokens: JsonToken[] | null };

export const LONG_VALUE = 240;
export const VALUE_PREVIEW = 160;

export const TOKEN_CLASS: Record<Exclude<JsonKind, "plain">, string> = {
  key: "text-code-key",
  string: "text-code-string",
  number: "text-code-number",
  boolean: "text-code-boolean",
  null: "text-code-null",
};

const STRING = /"(?:[^"\\]|\\.)*"/y;
const KEY_AFTER = /\s*:/y;
const NUMBER = /-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
const LITERAL = /true|false|null/y;
const PLAIN = /[^"\-\dtfn]+/y;

function at(pattern: RegExp, text: string, i: number): string | null {
  pattern.lastIndex = i;
  return pattern.exec(text)?.[0] ?? null;
}

export function lexJson(text: string): JsonToken[] {
  const out: JsonToken[] = [];
  const push = (kind: JsonKind, piece: string) => {
    const last = out[out.length - 1];
    if (kind === "plain" && last?.kind === "plain") last.text += piece;
    else out.push({ kind, text: piece });
  };
  let i = 0;
  while (i < text.length) {
    const str = at(STRING, text, i);
    if (str) {
      push(at(KEY_AFTER, text, i + str.length) !== null ? "key" : "string", str);
      i += str.length;
      continue;
    }
    const num = at(NUMBER, text, i);
    if (num) {
      push("number", num);
      i += num.length;
      continue;
    }
    const lit = at(LITERAL, text, i);
    if (lit) {
      push(lit === "null" ? "null" : "boolean", lit);
      i += lit.length;
      continue;
    }
    const plain = at(PLAIN, text, i) ?? text[i];
    push("plain", plain);
    i += plain.length;
  }
  return out;
}

export function jsonPart(text: string): JsonPart {
  const trimmed = text.trim();
  if (!/^[[{]/.test(trimmed)) return { code: text, tokens: null };
  try {
    const code = JSON.stringify(JSON.parse(trimmed), null, 2);
    return { code, tokens: lexJson(code) };
  } catch {
    return { code: text, tokens: null };
  }
}

export function foldAt(text: string): number {
  const space = text.lastIndexOf(" ", VALUE_PREVIEW);
  return space > VALUE_PREVIEW - 40 ? space : VALUE_PREVIEW;
}

function LongValue({ text, kind }: { text: string; kind: "key" | "string" }) {
  const t = useUi();
  const lang = useLang();
  const [open, setOpen] = useState(false);
  const cut = foldAt(text);
  const hidden = (text.length - cut).toLocaleString(lang === "tr" ? "tr-TR" : "en-GB");
  return (
    <span data-json-long={open ? "open" : "closed"} className={TOKEN_CLASS[kind]}>
      {open ? text : text.slice(0, cut)}
      <span className="whitespace-nowrap">
        {open ? "" : "…"}
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-label={open ? t.json.less : t.json.moreLabel(hidden)}
          className="ml-1.5 inline-flex cursor-pointer items-center rounded-sm bg-foreground/[0.06] px-1.5 align-[1px] font-sans text-[10.5px] leading-4 font-medium text-brand-lavender ring-1 ring-inset ring-border/70 outline-none transition-colors hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          {open ? t.json.less : t.json.more(hidden)}
        </button>
      </span>
    </span>
  );
}

export function JsonTokens({ tokens }: { tokens: JsonToken[] }) {
  return (
    <>
      {tokens.map((tok, i) =>
        tok.kind === "plain" ? (
          tok.text
        ) : (tok.kind === "string" || tok.kind === "key") && tok.text.length > LONG_VALUE ? (
          <LongValue key={i} text={tok.text} kind={tok.kind} />
        ) : (
          <span key={i} className={TOKEN_CLASS[tok.kind]}>
            {tok.text}
          </span>
        ),
      )}
    </>
  );
}

function Part({ part }: { part: JsonPart }) {
  return part.tokens ? (
    <span data-json>
      <JsonTokens tokens={part.tokens} />
    </span>
  ) : (
    <span data-json-plain>{part.code}</span>
  );
}

export function JsonText({ text }: { text: string }) {
  const part = useMemo(() => jsonPart(text), [text]);
  return <Part part={part} />;
}

export function JsonBlock({ parts, wrap = true, className }: { parts: (string | null | undefined)[]; wrap?: boolean; className?: string }) {
  const key = parts.map((x) => x ?? "").join("\u0000");
  const shown = useMemo(() => key.split("\u0000").filter((x) => x.trim() !== "").map(jsonPart), [key]);
  if (!shown.length) return null;
  return (
    <div data-json-block className={className}>
      <CodeBlock
        code={shown.map((p) => p.code).join("\n\n")}
        wrap={wrap}
        body={shown.map((p, i) => (
          <Fragment key={i}>
            {i > 0 && "\n\n"}
            <Part part={p} />
          </Fragment>
        ))}
      />
    </div>
  );
}
