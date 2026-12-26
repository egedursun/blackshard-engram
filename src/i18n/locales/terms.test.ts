import { describe, expect, test } from "vitest";

import { en } from "./en";
import { tr } from "./tr";

function texts(value: unknown, path: string, out: [string, string][]) {
  if (typeof value === "string") out.push([path, value]);
  else if (typeof value === "function") out.push([path, value.toString()]);
  else if (Array.isArray(value)) value.forEach((v, i) => texts(v, `${path}[${i}]`, out));
  else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) texts(v, path ? `${path}.${k}` : k, out);
}

function shown(messages: unknown): [string, string][] {
  const out: [string, string][] = [];
  texts(messages, "", out);
  return out.filter(([path]) => !path.startsWith("legal.") && !path.endsWith(".tags"));
}

function offenders(messages: unknown, pattern: RegExp, allowed: RegExp[] = []): string[] {
  return shown(messages).flatMap(([path, text]) =>
    Array.from(text.matchAll(pattern))
      .filter((m) => !allowed.some((a) => a.test(text.slice(Math.max(0, (m.index ?? 0) - 24), (m.index ?? 0) + m[0].length + 24))))
      .map((m) => `${path}: ${m[0]}`),
  );
}

describe("one name for one thing", () => {
  test("a profile is called a profile, never a user, in both languages", () => {
    expect(offenders(en, /\b(?:users?|user's)\b/gi, [/\/Users\//, /Windows users/, /user's responsibility/, /User Account Control/])).toEqual([]);
    expect(offenders(tr, /[Kk]ullanıcı\p{L}*/gu, [/Windows kullanıcı/, /kullanıcının sorumluluğunda/, /Kullanıcı Hesabı Denetimi/])).toEqual([]);
  });

  test("Turkish writes engram as a common noun and Engrav by its Turkish name", () => {
    expect(offenders(tr, /[Ee]ngram'\p{L}+/gu)).toEqual([]);
    expect(offenders(tr, /Engrave\b/g)).toEqual([]);
  });
});
