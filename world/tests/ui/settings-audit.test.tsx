import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { DEFAULTS, NEED_DEFAULT_MINUTES } from "../../src/panel/settings";
import { controlWords, type ControlWords } from "../../src/panel/controls-words";
import { STRINGS, t, type Key, type Lang } from "../../src/panel/strings";
import { rule } from "../rules";
import { seriousViolations } from "./axe";
import { ApiError, rig, SETUP, settle, snapshot } from "./rig";

const BLACKSHARD = import.meta.glob<string>(["../../../src/i18n/locales/*/*.ts", "../../../src-tauri/locales/*/*.json"], { query: "?raw", import: "default", eager: true });
const PANEL = import.meta.glob<string>("../../src/panel/*.tsx", { query: "?raw", import: "default", eager: true });
const RULES_RS = import.meta.glob<string>("../../server/src/rules.rs", { query: "?raw", import: "default", eager: true });

const LANGS: Lang[] = ["tr", "en"];

const source = (lang: Lang, name: string) => Object.entries(BLACKSHARD).find(([k]) => k.endsWith(`/src/i18n/locales/${lang}/${name}`))![1];
const everything = (lang: Lang) =>
  Object.entries(BLACKSHARD)
    .filter(([k]) => k.includes(`/locales/${lang}/`))
    .map(([, v]) => v)
    .join("\n");

function skip(src: string, i: number): number {
  const q = src[i];
  let j = i + 1;
  while (j < src.length && src[j] !== q) {
    if (src[j] === "\\") j++;
    else if (q === "`" && src[j] === "$" && src[j + 1] === "{") {
      let depth = 1;
      j += 2;
      while (depth > 0) {
        if (src[j] === "{") depth++;
        else if (src[j] === "}") depth--;
        else if (src[j] === '"' || src[j] === "'" || src[j] === "`") j = skip(src, j);
        j++;
      }
      continue;
    }
    j++;
  }
  return j;
}

function keyAt(src: string, from: number, key: string): number {
  let depth = 0;
  for (let i = from; i < src.length; i++) {
    const ch = src[i];
    if (ch === '"' || ch === "'" || ch === "`") {
      i = skip(src, i);
      continue;
    }
    if (ch === "{" || ch === "(" || ch === "[") depth++;
    else if (ch === "}" || ch === ")" || ch === "]") {
      if (depth === 0) break;
      depth--;
    } else if (depth === 0 && src.startsWith(`${key}:`, i) && !/[\w$]/.test(src[i - 1] ?? "")) return i + key.length + 1;
  }
  throw new Error(`no ${key}`);
}

function blackshard(lang: Lang, name: string, path: string[], args: string[] = []): string {
  const src = source(lang, name);
  let at = src.indexOf("= {") + 3;
  for (const key of path) {
    at = keyAt(src, at, key);
    while (src[at] === " ") at++;
    if (src[at] === "{") at++;
  }
  if (src[at] === '"') return JSON.parse(src.slice(at, skip(src, at) + 1)) as string;
  const arrow = src.slice(at).match(/^\(([^)]*)\) => `/);
  if (!arrow) throw new Error(`not a string: ${path.join(".")}`);
  const names = arrow[1].split(",").map((p) => p.split(":")[0].trim());
  const start = at + arrow[0].length - 1;
  const body = src.slice(start + 1, skip(src, start));
  return body.replace(/\$\{(\w+)\}/g, (_, n: string) => args[names.indexOf(n)]);
}

type Pair = { name: string; world: (lang: Lang) => string; file: string; path: string[] };

const s = (key: Key) => (lang: Lang) => t(lang, key);
const c = (get: (w: ControlWords) => string) => (lang: Lang) => get(controlWords(lang, ""));

const PAIRS: Pair[] = [
  { name: "language title", world: s("tabLanguage"), file: "common.ts", path: ["language"] },
  { name: "effort title", world: s("effortTitle"), file: "chat.ts", path: ["settings", "effort"] },
  ...(["low", "medium", "high", "xhigh", "max"] as const).flatMap((level) => {
    const key = `effort${level[0].toUpperCase()}${level.slice(1)}` as Key;
    return [
      { name: `effort ${level}`, world: s(key), file: "chat.ts", path: ["settings", "efforts", level, "label"] },
      { name: `effort ${level} note`, world: s(`${key}Note` as Key), file: "chat.ts", path: ["settings", "efforts", level, "note"] },
    ];
  }),
  ...(["title", "body", "defaultName", "defaultBody", "noCard", "noEngrave", "local", "midway", "toolsOn"] as const).map((k) => ({ name: `specter ${k}`, world: c((w) => w.specter[k]), file: "chat.ts", path: ["settings", "specter", k] })),
  { name: "specter while on", world: c((w) => w.specter.whileOn("Legacy")), file: "chat.ts", path: ["settings", "specter", "whileOn"] },
  ...(["legacy", "bond", "expert", "probe", "custom"] as const).flatMap((kind) => [
    { name: `specter ${kind} name`, world: c((w) => w.specter.kinds[kind].name), file: "collective.ts", path: ["specters", "kinds", kind, "name"] },
    { name: `specter ${kind} who`, world: c((w) => w.specter.kinds[kind].who), file: "collective.ts", path: ["specters", "kinds", kind, "who"] },
  ]),
  { name: "research title", world: c((w) => w.research.title), file: "chat.ts", path: ["settings", "research", "title"] },
  ...(["queries", "results", "turns"] as const).flatMap((k) => [
    { name: `research ${k}`, world: c((w) => w.research[k].label), file: "chat.ts", path: ["settings", "research", k, "label"] },
    { name: `research ${k} hint`, world: c((w) => w.research[k].hint), file: "chat.ts", path: ["settings", "research", k, "hint"] },
  ]),
  { name: "free association", world: c((w) => w.research.association.label), file: "chat.ts", path: ["settings", "research", "association", "label"] },
  { name: "association size", world: c((w) => w.research.association.size.label), file: "chat.ts", path: ["settings", "research", "association", "size", "label"] },
  { name: "association size hint", world: c((w) => w.research.association.size.hint), file: "chat.ts", path: ["settings", "research", "association", "size", "hint"] },
  { name: "context size", world: s("contextSize"), file: "chat.ts", path: ["settings", "research", "context", "label"] },
  { name: "conversation summary", world: s("summaryEvery"), file: "chat.ts", path: ["settings", "research", "summary", "label"] },
  { name: "quiet hours", world: s("quietHours"), file: "automation.ts", path: ["proactive", "quiet"] },
  { name: "quiet hours start", world: s("quietFrom"), file: "automation.ts", path: ["proactive", "quietFrom"] },
  { name: "quiet hours end", world: s("quietTo"), file: "automation.ts", path: ["proactive", "quietTo"] },
  { name: "interval hint", world: s("wakeEveryHint"), file: "automation.ts", path: ["proactive", "everyHint"] },
  { name: "interval unit", world: s("wakeUnit"), file: "automation.ts", path: ["proactive", "everyUnit"] },
  ...(["Minute", "Hour", "Day", "Week", "Month"] as const).map((u) => ({ name: `unit ${u}`, world: s(`unit${u}` as Key), file: "automation.ts", path: ["proactive", "units", u.toLowerCase()] })),
];

const ADAPTED: Record<string, string> = {
  languageHint: "BlackShard's language also sets the clone's own speech; in World it sets the interface and speech recognition only",
  wakeTitle: "World's engram wakes in the house and may stay silent; BlackShard's reaching out only writes",
  wakeEvery: "names waking in the house, the World's own act",
  quietHoursHint: "in World it may still write during quiet hours, but what it writes isn't shown",
  memoryTitleHint: "the world's own summaries, kept in the world database",
  contextSizeHint: "the world's own ceiling, with its effect line",
  "research.hint": "names the engram and this world",
  "research.association.hint": "names the engram",
  "specter.noCardHint": "Collective lives in BlackShard, not in World",
  "specter.memory": "names the engram",
  "specter.toolsOff": "World has no tool settings for faded tools to show in",
};

describe("World's settings words are BlackShard's, word for word", () => {
  for (const lang of LANGS) {
    it(`matches every shared setting in ${lang}`, () => {
      const off = PAIRS.filter((p) => p.world(lang) !== blackshard(lang, p.file, p.path, ["Legacy"])).map((p) => `${p.name}: World “${p.world(lang)}” / BlackShard “${blackshard(lang, p.file, p.path, ["Legacy"])}”`);
      expect(off).toEqual([]);
    });

    it(`quotes only BlackShard labels that exist, in ${lang}`, () => {
      const own = new Set(["Engram World", STRINGS.signInSaved[lang], "{title}"]);
      const known = everything(lang);
      const missing: string[] = [];
      for (const [key, words] of Object.entries(STRINGS) as [Key, Record<Lang, string>][]) {
        const text = words[lang];
        if (!/BlackShard|Sohbet ayarları|Chat settings|“API|MCP”/.test(text)) continue;
        for (const [, phrase] of text.matchAll(/“([^”]+)”/g)) if (!own.has(phrase) && !known.includes(phrase)) missing.push(`${key}: “${phrase}”`);
        for (const [path] of text.matchAll(/(?:Sohbet ayarları|Chat settings)(?: → [^→,.;“]+)+/g)) {
          for (const step of path.split(" → ")) {
            const words = step.split("'")[0].trim().split(" ");
            const found = words.some((_, n) => known.includes(`"${words.slice(0, n + 1).join(" ")}"`));
            if (!found) missing.push(`${key}: ${step}`);
          }
        }
      }
      expect(missing).toEqual([]);
    });
  }

  it("names a real string and a reason for every deliberate difference", () => {
    for (const lang of LANGS) {
      const words = controlWords(lang, "") as unknown as Record<string, unknown>;
      for (const [key, why] of Object.entries(ADAPTED)) {
        const found = key.includes(".") ? key.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], words) : STRINGS[key as Key]?.[lang];
        expect(typeof found, key).toBe("string");
        expect(why.length).toBeGreaterThan(10);
      }
    }
  });
});

const LIFE = {
  needs: [{ need: "hunger", minutes: 480, value: 72 }],
  needs_open: true,
  forced_below: 10,
  leisure: true,
  leisure_gap_min: 2,
  leisure_gap_max: 5,
  life_limits: { minutes_min: 10, minutes_max: 10080, forced_below_max: 24, gap_min: 1, gap_max: 60 },
};

async function open(tab: string, opts: Parameters<typeof rig>[0] = {}) {
  const r = await rig({ setup: SETUP, settings: LIFE, ...opts });
  r.push(snapshot());
  act(() => r.c.openSettings(tab));
  await waitFor(() => expect(document.querySelector("[data-settings]")).not.toBeNull());
  await settle();
  return { r, dialog: screen.getByRole("dialog") };
}

describe("World's settings controls are BlackShard's", () => {
  it("sets quiet hours with two hour lists in one row, as BlackShard does", async () => {
    const { r, dialog } = await open("life");
    const from = within(dialog).getByRole("combobox", { name: "Sessiz saatlerin başlangıcı" }) as HTMLSelectElement;
    const to = within(dialog).getByRole("combobox", { name: "Sessiz saatlerin bitişi" }) as HTMLSelectElement;
    expect([...from.options].map((o) => o.textContent)).toEqual(Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, "0")}:00`));
    expect(from.value).toBe("22");
    expect(to.value).toBe("9");
    expect(from.closest("[data-quiet-hours]")).toBe(to.closest("[data-quiet-hours]"));
    expect(dialog.querySelector("[data-wake]")!.contains(from)).toBe(true);
    fireEvent.change(to, { target: { value: "7" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Kaydet" }));
    await settle();
    expect(r.api.changeSettings).toHaveBeenCalledWith({ wake: { quiet_to: 7 } });
  });

  it("sets the wake interval as a number and a unit in one row, as BlackShard does", async () => {
    const { r, dialog } = await open("life");
    const unit = within(dialog).getByRole("combobox", { name: "Birim" }) as HTMLSelectElement;
    expect([...unit.options].map((o) => o.textContent)).toEqual(["dakika", "saat", "gün", "hafta", "ay"]);
    const count = within(dialog).getByRole("spinbutton", { name: "Uyanma aralığı" });
    expect(count.closest("[data-wake-every]")).toBe(unit.closest("[data-wake-every]"));
    fireEvent.change(unit, { target: { value: "hour" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Kaydet" }));
    await settle();
    expect(r.api.changeSettings).toHaveBeenCalledWith({ wake: { unit: "hour" } });
  });

  it("picks the language from BlackShard's language menu", async () => {
    const { dialog } = await open("look");
    expect(within(dialog).queryByRole("radio", { name: /Türkçe/ })).toBeNull();
    expect(within(dialog).getByRole("button", { name: "Dil: Türkçe" })).not.toBeNull();
  });
});

describe("every save and load says what happened and what to do", () => {
  it("says why the settings didn't load and what to do, even when the server gives no words", async () => {
    const r = await rig({ setup: SETUP, settings: LIFE });
    r.api.settings.mockRejectedValue(new ApiError(502, null));
    r.push(snapshot());
    act(() => r.c.openSettings("movement"));
    await settle();
    const error = document.querySelector("[data-panel-error]") as HTMLElement;
    expect(error).not.toBeNull();
    expect(error.textContent).toContain("BlackShard şu an cevap vermiyor");
    expect(error.querySelector("details")).toBeNull();
  });

  it("says plainly that the world server can't be reached when the network is down", async () => {
    const r = await rig({ setup: SETUP, settings: LIFE });
    r.api.settings.mockRejectedValue(new TypeError("Failed to fetch"));
    r.push(snapshot());
    act(() => r.c.openSettings("movement"));
    await settle();
    const error = document.querySelector("[data-panel-error]") as HTMLElement;
    expect(error.textContent).toContain("Evren sunucusuna ulaşılamadı");
    expect(error.textContent).not.toContain("TypeError");
  });

  it("says why the Specters and permissions didn't load in plain words, not folded away", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    try {
      const { dialog } = await open("answer");
      await settle();
      const alerts = [...dialog.querySelectorAll('[data-settings-panel] [role="alert"]')] as HTMLElement[];
      expect(alerts).toHaveLength(2);
      for (const alert of alerts) {
        expect(alert.textContent).toContain("Evren sunucusuna ulaşılamadı");
        expect(alert.querySelector("details")).toBeNull();
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  for (const [what, failure] of [
    ["a server error with no words", () => new ApiError(500, null)],
    ["no network", () => new TypeError("Failed to fetch")],
  ] as const) {
    it(`shows a failed save beside the save button, with what to do, on ${what}`, async () => {
      const { r, dialog } = await open("movement");
      r.api.changeSettings.mockRejectedValueOnce(failure());
      fireEvent.click(within(dialog).getByRole("radio", { name: /Işınlanma/ }));
      fireEvent.click(within(dialog).getByRole("button", { name: "Kaydet" }));
      await settle();
      const footer = dialog.querySelector("[data-settings-footer]")!.parentElement as HTMLElement;
      const alert = footer.querySelector("[data-save-error]") as HTMLElement;
      expect(alert).not.toBeNull();
      expect(alert.textContent).toMatch(/Kaydedilemedi: .+\. .*yeniden kaydedebilirsin/);
      expect(dialog.querySelector("[data-save-state]")!.textContent).toBe("Kaydedilemedi");
    });
  }

  it("keeps what did save when a later part fails, and saves only the rest next time", async () => {
    const { r, dialog } = await open("movement");
    r.api.changePreferences.mockRejectedValueOnce(new ApiError(500, null));
    fireEvent.click(within(dialog).getByRole("radio", { name: /Işınlanma/ }));
    fireEvent.click(within(dialog).getByRole("tab", { name: "Görünüm, ses ve dil" }));
    fireEvent.click(within(dialog).getByRole("switch", { name: "Bildirim sesleri" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Kaydet" }));
    await settle();
    expect(r.api.changeSettings).toHaveBeenCalledTimes(1);
    fireEvent.click(within(dialog).getByRole("button", { name: "Kaydet" }));
    await settle();
    expect(r.api.changeSettings).toHaveBeenCalledTimes(1);
    expect(r.api.changePreferences).toHaveBeenLastCalledWith({ sound: false });
    expect(dialog.querySelector("[data-save-state]")!.textContent).toBe("Kaydedildi");
  });

  it("says when the language choice couldn't be saved", async () => {
    const { r, dialog } = await open("look");
    r.api.changePreferences.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    act(() => r.c.setLang("en"));
    await settle();
    expect(r.api.changePreferences).toHaveBeenCalledWith({ language: "en" });
    expect(dialog.querySelector("[data-language-error]")?.textContent).toContain("Couldn't save your language");
  });

  it("tells the header's language change failed too, when settings are closed", async () => {
    const r = await rig({ setup: SETUP, settings: LIFE });
    r.push(snapshot());
    r.api.changePreferences.mockRejectedValueOnce(new ApiError(500, null));
    act(() => r.c.setLang("en"));
    await settle();
    expect(r.c.ui.toasts.at(-1)?.tone).toBe("error");
    expect(r.c.ui.toasts.at(-1)?.title).toContain("Couldn't save your language");
  });

  it("keeps the start-at-login field and says so when a retry fails", async () => {
    const autostart = vi.fn(async (retry?: boolean) => (retry ? Promise.reject(new Error("gone")) : { state: "failed" as const, reason: "x" }));
    const { dialog } = await open("connections", { deps: { autostart: (retry?: boolean) => autostart(retry).catch(() => null) as never } });
    await waitFor(() => expect(dialog.querySelector("[data-autostart]")).not.toBeNull());
    fireEvent.click(within(dialog.querySelector("[data-autostart]") as HTMLElement).getByRole("button", { name: /Yeniden dene/ }));
    await settle();
    const field = dialog.querySelector("[data-autostart]") as HTMLElement;
    expect(field).not.toBeNull();
    expect(field.dataset.autostart).toBe("failed");
    expect(field.querySelector("[data-autostart-error]")?.textContent).toContain("yeniden denenemedi");
  });
});

describe("a load error says its reason in plain sight", () => {
  it("passes every reason as the error's words, never folded under technical detail", () => {
    const folded = Object.entries(PANEL)
      .filter(([file]) => !file.endsWith("/activity.tsx") && !file.endsWith("/tasks.tsx"))
      .flatMap(([file, text]) => [...text.matchAll(/<(?:LoadError|PanelError)\b[^>]*\bdetail=/g)].map(() => file.split("/").pop()));
    expect(folded).toEqual([]);
  });
});

describe("nothing in the settings is cut or shown twice", () => {
  const long = { connection_id: 7, name: "Evdeki ana bilgisayardaki BlackShard profili (Elif)", base_url: "http://192.168.100.200:47731/v1/very/long/path", created_at: 1, worlds: 1, engram: { name: "Venera Hekate Blackwell-Montgomery Anastasia", birth_date: null, photo: null, gender: "female" } };

  it("shows a connection's name, engram, address and the MCP address whole", async () => {
    const { r, dialog } = await open("connections", { setup: { ...SETUP, mcp_url: "https://engram-world.ev.example.com:47612/mcp/connections/7", connections: [long as never] } });
    r.api.checks.mockResolvedValue({ connection_id: 7, api: "ok", api_detail: "on", blackshard_mcp: "on", mcp: "ok", mcp_refused: false, hooks: "ok", hook_state: "linked", hook_protocol: 1, person: "ok", keys: 1, keys_refused: false });
    const card = dialog.querySelector('[data-connection="7"]') as HTMLElement;
    fireEvent.click(within(card).getByRole("button", { name: /Kurulum adımları/ }));
    await settle();
    const cut = [...dialog.querySelectorAll("[data-settings-panel] *")].filter((el) => /(^| )(truncate|line-clamp-\d)( |$)/.test(el.getAttribute("class") ?? "") && el.textContent!.trim());
    expect(cut.map((el) => el.textContent)).toEqual([]);
    expect(card.textContent).toContain("Venera Hekate Blackwell-Montgomery Anastasia");
  });

  it("gives the sound test row its own words instead of the button's", async () => {
    const { dialog } = await open("look");
    const button = within(dialog).getByRole("button", { name: /Sesi dene/ });
    const row = button.closest(".flex-wrap") as HTMLElement;
    expect(row.querySelector("p")!.textContent).not.toBe(button.textContent!.trim());
  });

  it("gives the connections field its hint where every other field has it", async () => {
    const { dialog } = await open("connections");
    const field = dialog.querySelector("[data-connections]")!.closest("section") as HTMLElement;
    expect(field.querySelector("h3 + p")!.textContent).toBe(t("tr", "connectionsHint"));
  });
});

describe("settings without an effect say so", () => {
  it("turns walking speed off while the character teleports", async () => {
    const { dialog } = await open("movement");
    expect((within(dialog).getByRole("spinbutton", { name: "Yürüme hızı" }) as HTMLInputElement).disabled).toBe(false);
    fireEvent.click(within(dialog).getByRole("radio", { name: /Işınlanma/ }));
    expect((within(dialog).getByRole("spinbutton", { name: "Yürüme hızı" }) as HTMLInputElement).disabled).toBe(true);
  });

  it("restores the server's own defaults", () => {
    const text = Object.values(RULES_RS)[0];
    const decay = (need: string) => {
      const m = text.match(new RegExp(`\\("${need}", ([^)]+)\\)`))![1].split(" * ").map(Number);
      return m.reduce((a, b) => a * b, 1) / 60_000;
    };
    for (const need of Object.keys(NEED_DEFAULT_MINUTES)) expect(NEED_DEFAULT_MINUTES[need]).toBe(decay(need));
    expect(DEFAULTS.walk_speed * 1000).toBe(rule("walk_speed_mms"));
    expect(DEFAULTS.copies).toBe(rule("copies"));
    expect(DEFAULTS.forced_below).toBe(rule("forced_below"));
    expect(DEFAULTS.leisure_gap_min * 60_000).toBe(rule("leisure_gap_min_ms"));
    expect(DEFAULTS.leisure_gap_max * 60_000).toBe(rule("leisure_gap_max_ms"));
    expect(DEFAULTS.summary_every).toBe(rule("summary_every"));
    expect(DEFAULTS.context_tokens).toBe(rule("context_tokens"));
    expect(DEFAULTS.wake.every).toBe(rule("wake_every"));
    expect(DEFAULTS.wake.quiet_from).toBe(rule("quiet_from"));
    expect(DEFAULTS.wake.quiet_to).toBe(rule("quiet_to"));
  });
});

describe("settings words in both languages", () => {
  it("spells English the way BlackShard does", () => {
    const british = Object.entries(STRINGS).filter(([, w]) => /\b\w+(ise[sd]?|ising|isation)\b/.test(w.en.replace(/\b(exercise[sd]?|raise[sd]?|otherwise|promise[sd]?|wise|rise|noise|surprise[sd]?|advise[sd]?|precise|premise[sd]?|concise|expertise|franchise|cruise)\b/gi, "")));
    expect(british.map(([k, w]) => `${k}: ${w.en}`)).toEqual([]);
  });

  it("says the database size line in correct Turkish", () => {
    expect(t("tr", "storageSizeHint")).not.toMatch(/ayarlar her açılışında/);
  });
});

describe("every settings tab is reachable and labelled", () => {
  for (const lang of LANGS) {
    it(`has no serious accessibility violations on any tab in ${lang}`, async () => {
      const r = await rig({ setup: SETUP, settings: LIFE });
      act(() => r.c.setLang(lang, false));
      r.push(snapshot());
      const found: string[] = [];
      for (const tab of ["movement", "needs", "life", "memory", "answer", "look", "connections"]) {
        act(() => r.c.openSettings(tab));
        await settle();
        for (const v of await seriousViolations(screen.getByRole("dialog"))) found.push(`${tab}: ${v}`);
      }
      expect(found).toEqual([]);
    });
  }
});
