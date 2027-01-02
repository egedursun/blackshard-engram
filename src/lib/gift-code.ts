export const GIFT_CODE_PREFIX = "BSG";
export const GIFT_CODE_CHARS = 20;
export const GIFT_CODE_GROUP = 5;

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const GF32_POLYNOMIAL = 0b10_0101;
const SEPARATOR = /[\s\-_\u0085\u2010-\u2015\u2212\u200B\uFEFF]/gu;

export type GiftShape = { kind: "empty" } | { kind: "partial" } | { kind: "badCharacter" } | { kind: "tooLong" } | { kind: "wrongCheck" } | { kind: "valid"; code: string };

function times(a: number, b: number): number {
  let out = 0;
  while (b !== 0) {
    if (b & 1) out ^= a;
    b >>= 1;
    a <<= 1;
    if (a & 0b10_0000) a ^= GF32_POLYNOMIAL;
  }
  return out;
}

function valueOf(symbol: string): number {
  const mapped = symbol === "O" ? "0" : symbol === "I" || symbol === "L" ? "1" : symbol;
  return ALPHABET.indexOf(mapped);
}

export function checkSymbol(values: number[]): string {
  let weight = 1;
  let sum = 0;
  for (const v of values) {
    weight = times(weight, 2);
    sum ^= times(weight, v);
  }
  return ALPHABET[sum];
}

function clean(text: string): string | null {
  const stripped = text.replace(SEPARATOR, "");
  if (/[^\x20-\x7E]/.test(stripped)) return null;
  return stripped.replace(/[a-z]/g, (c) => c.toUpperCase());
}

function canonical(values: number[]): string {
  const body = values.map((v) => ALPHABET[v]).join("");
  const groups = body.match(new RegExp(`.{1,${GIFT_CODE_GROUP}}`, "g")) ?? [];
  return `${GIFT_CODE_PREFIX}-${groups.join("-")}-${checkSymbol(values)}`;
}

function evaluate(body: string): GiftShape {
  const values: number[] = [];
  for (const symbol of body) {
    const v = valueOf(symbol);
    if (v < 0) return { kind: "badCharacter" };
    values.push(v);
  }
  if (values.length < GIFT_CODE_CHARS + 1) return { kind: "partial" };
  if (values.length > GIFT_CODE_CHARS + 1) return { kind: "tooLong" };
  const data = values.slice(0, GIFT_CODE_CHARS);
  return ALPHABET[values[GIFT_CODE_CHARS]] === checkSymbol(data) ? { kind: "valid", code: canonical(data) } : { kind: "wrongCheck" };
}

function bodyOf(cleaned: string): { body: string; prefixOnly: boolean } {
  if (cleaned.length <= GIFT_CODE_PREFIX.length && GIFT_CODE_PREFIX.startsWith(cleaned)) return { body: "", prefixOnly: true };
  if (cleaned.startsWith(GIFT_CODE_PREFIX)) {
    if (cleaned.length === GIFT_CODE_CHARS + 1 && evaluate(cleaned).kind === "valid") return { body: cleaned, prefixOnly: false };
    return { body: cleaned.slice(GIFT_CODE_PREFIX.length), prefixOnly: false };
  }
  return { body: cleaned, prefixOnly: false };
}

export function giftShape(text: string): GiftShape {
  const cleaned = clean(text);
  if (cleaned === null) return { kind: "badCharacter" };
  if (cleaned === "") return { kind: "empty" };
  const { body, prefixOnly } = bodyOf(cleaned);
  return prefixOnly ? { kind: "partial" } : evaluate(body);
}

export function normalizeGiftCode(text: string): string | null {
  const shape = giftShape(text);
  return shape.kind === "valid" ? shape.code : null;
}

function grouped(body: string): string {
  const data = body.slice(0, GIFT_CODE_CHARS);
  const groups = data.match(new RegExp(`.{1,${GIFT_CODE_GROUP}}`, "g")) ?? [];
  const rest = body.slice(GIFT_CODE_CHARS);
  return [GIFT_CODE_PREFIX, ...groups, ...(rest ? [rest] : [])].join("-");
}

export function formatGiftInput(text: string): string {
  const cleaned = clean(text);
  if (cleaned === null) return text;
  if (cleaned === "") return "";
  const { body, prefixOnly } = bodyOf(cleaned);
  return prefixOnly ? cleaned : grouped(body);
}

export function caretAfterFormat(raw: string, caret: number, formatted: string): number {
  if (caret >= raw.length) return formatted.length;
  const before = clean(raw.slice(0, caret));
  const all = clean(raw);
  if (before === null || all === null) return Math.min(caret, formatted.length);
  const { body, prefixOnly } = bodyOf(all);
  if (prefixOnly) return Math.min(before.length, formatted.length);
  const wanted = Math.max(0, before.length - (all.length - body.length));
  let seen = 0;
  for (let i = GIFT_CODE_PREFIX.length + 1; i < formatted.length; i++) {
    if (seen === wanted) return i;
    if (formatted[i] !== "-") seen++;
  }
  return formatted.length;
}
