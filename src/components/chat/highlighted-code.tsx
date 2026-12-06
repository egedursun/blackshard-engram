import { memo, useMemo, type CSSProperties } from "react";

import { useHighlight, type Token } from "@/lib/highlight";

function style(color: string | null, flags: number): CSSProperties | undefined {
  if (!color && !flags) return undefined;
  return {
    color: color ?? undefined,
    fontStyle: flags & 1 ? "italic" : undefined,
    fontWeight: flags & 2 ? 600 : undefined,
    textDecoration: flags & 4 ? "underline" : undefined,
  };
}

function Line({ tokens }: { tokens: Token[] }) {
  return (
    <>
      {tokens.map(([content, color, flags], i) => (
        <span key={i} style={style(color, flags)}>
          {content}
        </span>
      ))}
    </>
  );
}

export function useCodeLines(code: string, lang: string | null | undefined): { lines: string[]; tokens: (Token[] | null)[] } {
  const highlighted = useHighlight(code, lang);
  return useMemo(() => {
    const lines = code.split("\n");
    if (!highlighted) return { lines, tokens: lines.map(() => null) };
    const fresh = highlighted.code === code;
    const tokens = lines.map((line, i) => {
      const row = highlighted.lines[i];
      if (!row) return null;
      if (fresh) return row;
      return row.map((t) => t[0]).join("") === line && i < lines.length - 1 ? row : null;
    });
    return { lines, tokens };
  }, [code, highlighted]);
}

export const CodeLines = memo(function CodeLines({ lines, tokens }: { lines: string[]; tokens: (Token[] | null)[] }) {
  return (
    <>
      {lines.map((line, i) => (
        <span key={i}>
          {tokens[i] ? <Line tokens={tokens[i]!} /> : line}
          {i < lines.length - 1 ? "\n" : null}
        </span>
      ))}
    </>
  );
});

export function HighlightedCode({ code, lang }: { code: string; lang: string | null | undefined }) {
  const { lines, tokens } = useCodeLines(code, lang);
  return <CodeLines lines={lines} tokens={tokens} />;
}
