export const SHIKI_THEME = /[\\/]@shikijs[\\/]themes[\\/]dist[\\/]([\w-]+)\.mjs$/;

export const SHIKI_ONIGURUMA = /[\\/]@shikijs[\\/]engine-oniguruma[\\/]/;

type BuiltChunk = { type: "chunk"; fileName: string; moduleIds: string[] };

function chunksOf(bundle: Record<string, { type: string }>): BuiltChunk[] {
  return Object.values(bundle).filter((c): c is BuiltChunk => c.type === "chunk");
}

export function shippedThemes(bundle: Record<string, { type: string }>): string[] {
  return [...new Set(chunksOf(bundle).flatMap((c) => c.moduleIds.map((id) => id.match(SHIKI_THEME)?.[1]).filter((t): t is string => !!t)))].sort();
}

export function highlightProblems(bundle: Record<string, { type: string }>): string[] {
  const problems: string[] = [];
  const themes = shippedThemes(bundle);
  if (themes.length > 1) problems.push(`${themes.length} code colour themes ship (${themes.join(", ")}); the chat highlighter uses one`);
  for (const c of chunksOf(bundle)) {
    if (c.moduleIds.some((id) => SHIKI_ONIGURUMA.test(id))) problems.push(`${c.fileName} ships the Oniguruma regex engine; code colouring uses the JavaScript engine`);
  }
  return problems;
}
