import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { act, fireEvent, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AudioEngine, setWorldAudio, type AudioHost } from "../../src/audio/engine";
import { CATEGORIES, MIX_KEY, type Category } from "../../src/audio/rules";
import { STRINGS } from "../../src/panel/strings";
import { SFX_CATALOGUE } from "../../src/sfx/catalogue";
import { cueSounds } from "../../src/sfx/director";
import { rig, SETUP, settle, snapshot } from "./rig";

const world = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

type Read = [file: string, pattern: RegExp];

const LIFE = {
  needs: [{ need: "hunger", minutes: 480, value: 72 }],
  needs_open: true,
  forced_below: 10,
  leisure: true,
  leisure_gap_min: 2,
  leisure_gap_max: 5,
  life_limits: { minutes_min: 10, minutes_max: 10080, forced_below_max: 24, gap_min: 1, gap_max: 60 },
};

const BOOK = { engraved: true, workspace_supported: true, specters: [{ id: "expert", kind: "expert", name: null, description: null, on: true, ready: true, workspace: false }] };

const ANSWERING = {
  chat: { max_turns: 24, query_count: 5, retrieval_size: 10, association: true, association_size: 5 },
  specter: null,
  chat_defaults: { max_turns: 24, query_count: 5, retrieval_size: 10, association: true, association_size: 5 },
  chat_limits: { max_turns_min: 1, max_turns_max: 100, query_count_min: 1, query_count_max: 10, retrieval_size_min: 3, retrieval_size_max: 50, association_size_min: 1, association_size_max: 10 },
};

const request: Read = ["server/src/request.rs", /pub fn blackshard\(/];

const CONSUMERS: Record<string, Read[]> = {
  "radiogroup:Yürüme modu": [["server/src/body.rs", /self\.settings\.walk_mode == WalkMode::Teleport/]],
  "spin:Yürüme hızı": [["server/src/body.rs", /stride_ms\(length\(path\), self\.settings\.speed_mms\)/]],
  "spin:Eşya kopyası": [["server/src/body.rs", /rank < self\.settings\.copies as usize/]],
  "spin:need": [["server/src/body/life.rs", /decay_rates\(&self\.life\.settings\.decay_ms/]],
  "spin:Zorunluluk sınırı": [["server/src/body/life.rs", /let below = self\.life\.settings\.forced_below;/]],
  "switch:Kendiliğinden oyalansın": [["server/src/body/life.rs", /if !self\.life\.settings\.leisure \{/]],
  "spin:En kısa ara": [["server/src/body/life.rs", /s\.gap_max_ms\.saturating_sub\(s\.gap_min_ms\)/]],
  "spin:En uzun ara": [["server/src/body/life.rs", /s\.gap_max_ms\.saturating_sub\(s\.gap_min_ms\)/]],
  "switch:Kendiliğinden uyansın": [["server/src/wake.rs", /!open \|\| !settings\.enabled/]],
  "spin:Uyanma aralığı": [["server/src/wake.rs", /w\.every\.clamp\(1, rules\.wake_every_max\)/]],
  "select:Birim": [["server/src/wake.rs", /WAKE_UNITS\.iter\(\)\.find\(\|\(u, _\)\| \*u == w\.unit\.as_str\(\)\)/]],
  "select:Sessiz saatlerin başlangıcı": [["server/src/continuity.rs", /w\.quiet_from % rules\.hours_in_day/], ["server/src/wake.rs", /fn is_quiet_now/]],
  "select:Sessiz saatlerin bitişi": [["server/src/continuity.rs", /w\.quiet_to % rules\.hours_in_day/], ["server/src/wake.rs", /fn is_quiet_now/]],
  "spin:Sohbet özeti": [["server/src/memory.rs", /\.map\(\|c\| c\.summary_every\)/]],
  "spin:Bağlam boyutu": [["server/src/memory.rs", /\.context_tokens as usize/], ["server/src/request.rs", /out\.insert\("context_tokens"/]],
  "radiogroup:Akıl yürütme düzeyi": [["server/src/chat.rs", /body\["reasoning_effort"\] = json!\(effort\.as_str\(\)\)/]],
  "switch:BlackShard sohbetlerimi göster": [["server/src/store.rs", /WHERE connection_id = \?1 AND show_app_chats = 1/], ["server/src/hooks.rs", /store::app_chats_world\(/]],
  "radiogroup:Kim cevap versin?": [request, ["server/src/request.rs", /out\.insert\("specter"/]],
  "switch:BlackShard'daki ayarları kullan": [request, ["server/src/request.rs", /if let Some\(chat\) = /]],
  "spin:Sorgu sınırı": [["server/src/request.rs", /out\.insert\("query_count"/]],
  "spin:Sorgu başına sonuç": [["server/src/request.rs", /out\.insert\("retrieval_size"/]],
  "switch:Serbest çağrışım": [["server/src/request.rs", /out\.insert\("association"/]],
  "spin:Aklına gelen parça": [["server/src/request.rs", /out\.insert\("association_size"/]],
  "spin:Tur sınırı": [["server/src/request.rs", /out\.insert\("max_turns"/]],
  "radiogroup:Karakter": [["server/src/wardrobe.rs", /pub fn shown_body\(/], ["src/main.ts", /character\.subscribe\(/]],
  "switch:Bildirim sesleri": [["src/panel/sound.ts", /if \(!this\.enabled\) return false;/]],
  "button:Sesi dene": [["src/panel/sound.ts", /preview\(cue: Cue\): boolean/]],
  "switch:Cevapları otomatik seslendir": [["src/panel/voice.ts", /this\.autoSpeak = prefs\.auto_speak === true/]],
  "button:Varsayılana dön": [["src/audio/engine.ts", /reset\(\): void \{\n\s+this\.setMix\(defaultMix\(\)\)/]],
  "switch:Ortam müziği": [["src/music/director.ts", /if \(!this\.engine\.musicPrefs\(\)\.ambient\)/]],
  "switch:Arka planda müzik çalsın": [["src/audio/engine.ts", /this\.musicNow\.background && MUSIC_CATEGORIES\.includes\(category\)/]],
  "switch:Onay beklerken": [["src/panel/controller.ts", /this\.alerts\.waiting/], ["desktop/src/notices.rs", /Kind::Approval => alerts\.waiting/]],
  "switch:Tetikleyici cevap verince": [["src/panel/controller.ts", /this\.alerts\.triggers/], ["desktop/src/notices.rs", /Kind::Trigger => alerts\.triggers/]],
  "switch:Kendiliğinden yazınca": [["src/panel/controller.ts", /this\.alerts\.proactive/], ["desktop/src/notices.rs", /Kind::Wrote => alerts\.proactive/]],
  "switch:Robotlar bitirince": [["src/panel/controller.ts", /this\.alerts\.robots/], ["desktop/src/notices.rs", /Kind::Robots => alerts\.robots/]],
  "select:Dil": [["src/panel/hooks.ts", /usePanel\(\(c\) => c\.ui\.lang\)/]],
  "button:Kopyala": [["src/ui/copy-value.tsx", /<CopyButton variant="label" text=\{value\}/], ["src/ui/chat/use-copy.ts", /navigator\.clipboard\.writeText\(text\)/]],
  "button:Bağlantı ekle": [["src/panel/setup.tsx", /addConnection/]],
};

const SOURCES: Record<"voice" | "music" | "ambient_music", Read> = {
  voice: ["src/panel/voice.ts", /engine\(\)\.source\("voice"/],
  music: ["src/music/player.ts", /this\.engine\.source\("music"/],
  ambient_music: ["src/music/director.ts", /this\.engine\.source\("ambient_music"/],
};

const MIX_LABEL: Record<Category, string> = {
  voice: STRINGS.mixVoice.tr,
  footsteps: STRINGS.mixFootsteps.tr,
  water: STRINGS.mixWater.tr,
  machines: STRINGS.mixMachines.tr,
  robots: STRINGS.mixRobots.tr,
  ambience: STRINGS.mixAmbience.tr,
  life: STRINGS.mixLife.tr,
  music: STRINGS.mixMusic.tr,
  ambient_music: STRINGS.mixAmbientMusic.tr,
};

const SKIP = /(artır|azalt)$/;

function controlsIn(root: Element): string[] {
  const out: string[] = [];
  for (const g of root.querySelectorAll('[role="radiogroup"]')) out.push(`radiogroup:${g.getAttribute("aria-label")}`);
  for (const s of root.querySelectorAll('[role="switch"]')) out.push(`switch:${s.getAttribute("aria-label")}`);
  for (const s of root.querySelectorAll('[role="spinbutton"]')) out.push(s.closest("[data-needs]") ? "spin:need" : `spin:${s.getAttribute("aria-label")}`);
  for (const s of root.querySelectorAll('input[type="range"]')) out.push(`range:${s.getAttribute("aria-label")}`);
  for (const s of root.querySelectorAll("select")) out.push(`select:${s.getAttribute("aria-label")}`);
  for (const b of root.querySelectorAll<HTMLButtonElement>("button")) {
    const name = (b.getAttribute("aria-label") ?? b.textContent ?? "").trim();
    if (b.getAttribute("aria-haspopup") === "menu") {
      out.push(`select:${name.split(":")[0].trim()}`);
      continue;
    }
    if (b.getAttribute("role") || b.closest('[role="radiogroup"]') || b.closest('[role="tablist"]') || SKIP.test(name) || b.hasAttribute("data-action") || ["Kapat", "Kaydet", "Yeniden dene"].includes(name)) continue;
    out.push(`button:${name}`);
  }
  return out;
}

function source(file: string): string {
  return readFileSync(join(world, file), "utf8");
}

afterEach(() => {
  setWorldAudio(null);
  window.localStorage.removeItem(MIX_KEY);
  vi.unstubAllGlobals();
});

describe("no control without behaviour", () => {
  it("finds a consumer that reads every settings control's value and acts on it", async () => {
    const real = globalThis.fetch;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string, init?: RequestInit) => {
        const path = new URL(String(input), "http://world.test").pathname;
        if (path === "/api/specters") return new Response(JSON.stringify(BOOK), { headers: { "content-type": "application/json" } });
        if (path === "/api/permissions") return new Response(JSON.stringify({ rules: [], blocked_apps: [] }), { headers: { "content-type": "application/json" } });
        return real(input, init);
      }),
    );
    setWorldAudio(new AudioEngine({ localStorage: window.localStorage } as unknown as AudioHost));
    const r = await rig({ setup: SETUP, settings: { ...LIFE, database_bytes: 1000 } });
    r.api.answering.mockResolvedValue(ANSWERING);
    r.push(snapshot());
    const seen = new Set<string>();
    for (const tab of ["movement", "needs", "life", "memory", "answer", "look", "connections"]) {
      act(() => r.c.openSettings(tab));
      await waitFor(() => expect(document.querySelector("[data-settings]")).not.toBeNull());
      await settle();
      if (tab === "answer") await waitFor(() => expect(document.querySelector("[data-specters]")).not.toBeNull());
      for (const c of controlsIn(document.querySelector("[data-settings]")!)) seen.add(c);
    }
    const sliders = [...seen].filter((c) => c.startsWith("range:"));
    expect(sliders.sort()).toEqual(["range:Genel ses", ...CATEGORIES.map((c) => `range:${MIX_LABEL[c]}`)].sort());
    const rest = [...seen].filter((c) => !c.startsWith("range:"));
    expect(rest.filter((c) => !CONSUMERS[c]), "controls with no known consumer").toEqual([]);
    expect(Object.keys(CONSUMERS).filter((c) => !seen.has(c)), "consumers for controls that are gone").toEqual([]);
    for (const [control, reads] of Object.entries(CONSUMERS)) for (const [file, pattern] of reads) expect(source(file), `${control} → ${file}`).toMatch(pattern);
  });

  it("lets every mix slider move its own category, and every category has sounds that play through it", async () => {
    const engine = new AudioEngine({ localStorage: window.localStorage } as unknown as AudioHost);
    setWorldAudio(engine);
    const r = await rig({ setup: SETUP });
    r.push(snapshot());
    act(() => r.c.openSettings("look"));
    await waitFor(() => expect(document.querySelector("[data-mix]")).not.toBeNull());
    await settle();
    const mix = document.querySelector("[data-mix]") as HTMLElement;
    const used = new Set(cueSounds());
    for (const c of CATEGORIES) {
      const slider = within(mix).getByLabelText(MIX_LABEL[c]) as HTMLInputElement;
      act(() => {
        fireEvent.change(slider, { target: { value: "0.25" } });
      });
      expect(engine.mix().levels[c], c).toBe(0.25);
      for (const o of CATEGORIES) if (o !== c) expect(engine.mix().levels[o], `${c} moved ${o}`).not.toBe(0.25);
      act(() => {
        fireEvent.change(slider, { target: { value: "0.8" } });
      });
      if (c === "voice" || c === "music" || c === "ambient_music") {
        const [file, pattern] = SOURCES[c];
        expect(source(file), c).toMatch(pattern);
      } else expect(SFX_CATALOGUE.sounds.filter((s) => s.category === c && used.has(s.id)).length, `${c} has nothing to control`).toBeGreaterThan(0);
    }
    const master = within(mix).getByLabelText(STRINGS.mixMaster.tr) as HTMLInputElement;
    act(() => {
      fireEvent.change(master, { target: { value: "0.3" } });
    });
    expect(engine.mix().master).toBe(0.3);
  });
});
