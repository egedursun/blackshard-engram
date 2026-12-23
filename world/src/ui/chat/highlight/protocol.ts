export const THEME = "github-dark-default";

export type Token = [content: string, color: string | null, style: number];

export interface HighlightRequest {
  id: number;
  lang: string;
  code: string;
}

export interface HighlightReply {
  id: number;
  lines: Token[][] | null;
}
