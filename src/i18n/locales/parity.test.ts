import { describe, expect, test } from "vitest";

import { en } from "./en";
import { tr } from "./tr";

type Shape = { path: string; kind: string };

function kindOf(value: unknown): string {
  if (Array.isArray(value)) return `array(${value.length})`;
  if (value === null) return "null";
  return typeof value;
}

function walk(value: unknown, path: string, out: Shape[]) {
  out.push({ path, kind: kindOf(value) });
  if (Array.isArray(value)) {
    value.forEach((item, i) => walk(item, `${path}[${i}]`, out));
    return;
  }
  if (value && typeof value === "object") {
    for (const key of Object.keys(value).sort()) walk((value as Record<string, unknown>)[key], path ? `${path}.${key}` : key, out);
  }
}

const SOURCE_KEYED = ["dna.markerLabels", "dna.markerTexts", "dna.traitNames"];

const sourceKeyed = (path: string) => SOURCE_KEYED.some((p) => path.startsWith(`${p}.`));

function shape(messages: unknown): Map<string, string> {
  const out: Shape[] = [];
  walk(messages, "", out);
  return new Map(out.filter((s) => !sourceKeyed(s.path)).map((s) => [s.path, s.kind]));
}

function strings(value: unknown, path: string, out: [string, string][]) {
  if (typeof value === "string") out.push([path, value]);
  else if (Array.isArray(value)) value.forEach((v, i) => strings(v, `${path}[${i}]`, out));
  else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) strings(v, path ? `${path}.${k}` : k, out);
}

describe("tr and en dictionaries", () => {
  const trShape = shape(tr);
  const enShape = shape(en);

  test("every Turkish key exists in English", () => {
    const missing = [...trShape.keys()].filter((k) => !enShape.has(k));
    expect(missing).toEqual([]);
  });

  test("every English key exists in Turkish", () => {
    const extra = [...enShape.keys()].filter((k) => !trShape.has(k));
    expect(extra).toEqual([]);
  });

  test("each key has the same kind of value in both languages", () => {
    const differing = [...trShape].filter(([k, kind]) => enShape.has(k) && enShape.get(k) !== kind).map(([k, kind]) => `${k}: tr ${kind}, en ${enShape.get(k)}`);
    expect(differing).toEqual([]);
  });

  test("a message built from values takes the same values in both languages", () => {
    const differing: string[] = [];
    const visit = (a: unknown, b: unknown, path: string) => {
      if (typeof a === "function" && typeof b === "function") {
        if (a.length !== b.length) differing.push(`${path}: tr ${a.length}, en ${b.length}`);
        return;
      }
      if (a && typeof a === "object" && b && typeof b === "object") for (const k of Object.keys(a)) visit((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], path ? `${path}.${k}` : k);
    };
    visit(tr, en, "");
    expect(differing).toEqual([]);
  });

  test("a text left empty on purpose is empty in both languages", () => {
    const collect = (dict: unknown) => {
      const out: [string, string][] = [];
      strings(dict, "", out);
      return new Map(out);
    };
    const trText = collect(tr);
    const enText = collect(en);
    const oneSided = [...trText].filter(([k, v]) => enText.has(k) && !v.trim() !== !enText.get(k)!.trim()).map(([k]) => k);
    expect(oneSided).toEqual([]);
  });

  test("source-keyed lookup tables translate English source text and stay empty in English", () => {
    for (const path of SOURCE_KEYED) {
      const [group, key] = path.split(".");
      const trTable = (tr as unknown as Record<string, Record<string, Record<string, string>>>)[group][key];
      const enTable = (en as unknown as Record<string, Record<string, Record<string, string>>>)[group][key];
      expect(Object.keys(enTable), path).toEqual([]);
      expect(Object.keys(trTable).length, path).toBeGreaterThan(0);
      expect(Object.entries(trTable).filter(([, v]) => typeof v !== "string" || !v.trim()).map(([k]) => k), path).toEqual([]);
    }
  });
});
