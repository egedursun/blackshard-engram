import type { NeedMinutes, PersonSettings, SettingsPatch } from "../protocol";
import { applyServer, character, characterField, type CharacterPatch, type ServerCharacter } from "../settings/character";
import { api } from "./api";
import { el } from "./dom";
import { falls } from "./format";
import { label, say, type Lang } from "./words";

export const REFRESH_MS = 5000;

export function band(value: number): "ew-low" | "ew-mid" | "" {
  if (value < 25) return "ew-low";
  if (value < 50) return "ew-mid";
  return "";
}

export function lifePatch(before: PersonSettings, minutes: Record<string, number>, forced: number, leisure: boolean, gapMin: number, gapMax: number): SettingsPatch {
  const changed: NeedMinutes[] = before.needs.filter((n) => minutes[n.need] !== undefined && minutes[n.need] !== n.minutes).map((n) => ({ need: n.need, minutes: minutes[n.need] }));
  const patch: SettingsPatch = {};
  if (changed.length) patch.need_minutes = changed;
  if (forced !== before.forced_below) patch.forced_below = forced;
  if (leisure !== before.leisure) patch.leisure = leisure;
  if (gapMin !== before.leisure_gap_min) patch.leisure_gap_min = gapMin;
  if (gapMax !== before.leisure_gap_max) patch.leisure_gap_max = gapMax;
  return patch;
}

export type SettingsPage = { root: HTMLElement; close: () => void };

export function openSettings(lang: Lang, onClose: () => void): SettingsPage {
  let current: PersonSettings | null = null;
  const body = el("div", { class: "ew-page" }, [el("p", { class: "ew-hint", text: say("loading", lang) })]);
  const root = el("section", { class: "ew-window", role: "dialog", "aria-label": say("settingsTitle", lang) }, [
    el("header", { class: "ew-head" }, [
      el("h2", { text: say("settingsTitle", lang) }),
      el("span", { class: "ew-sub ew-grow", text: say("life", lang) }),
      el("button", { class: "ew-x", "aria-label": say("close", lang), text: "×", onclick: () => close() }),
    ]),
    body,
  ]);
  const numbers = new Map<string, { num: HTMLElement; bar: HTMLElement }>();
  const state = el("p", { class: "ew-note" });
  const message = el("span", { class: "ew-note" });

  function drawValues(s: PersonSettings): void {
    state.textContent = `${s.needs_open ? say("live", lang) : say("frozen", lang)} ${say("needsNote", lang)}`;
    for (const n of s.needs) {
      const cell = numbers.get(n.need);
      if (!cell) continue;
      cell.num.textContent = n.value.toFixed(1);
      cell.bar.style.width = `${Math.max(0, Math.min(100, n.value))}%`;
      cell.bar.className = band(n.value);
    }
  }

  function draw(s: PersonSettings): void {
    const limits = s.life_limits;
    const inputs = new Map<string, HTMLInputElement>();
    numbers.clear();
    const rows = s.needs.map((n) => {
      const num = el("td", { class: "ew-num" });
      const bar = el("i");
      numbers.set(n.need, { num, bar });
      const input = el("input", { type: "number", min: limits.minutes_min, max: limits.minutes_max, step: 1, value: n.minutes, "aria-label": `${label("need", n.need, lang)} ${say("fall", lang)}` });
      const human = el("span", { class: "ew-note", text: falls(n.minutes, lang) });
      input.addEventListener("input", () => {
        const v = Number(input.value);
        human.textContent = Number.isFinite(v) ? falls(v, lang) : "";
      });
      inputs.set(n.need, input);
      return el("tr", {}, [el("td", { text: label("need", n.need, lang) }), num, el("td", {}, [el("div", { class: "ew-meter" }, [bar])]), el("td", {}, [input, " ", human])]);
    });
    const forced = el("input", { type: "number", min: 0, max: limits.forced_below_max, step: 1, value: s.forced_below, "aria-label": say("threshold", lang) });
    const leisure = el("input", { type: "checkbox", "aria-label": say("leisure", lang) });
    leisure.checked = s.leisure;
    const gapMin = el("input", { type: "number", min: limits.gap_min, max: limits.gap_max, step: 1, value: s.leisure_gap_min, "aria-label": `${say("gap", lang)} min` });
    const gapMax = el("input", { type: "number", min: limits.gap_min, max: limits.gap_max, step: 1, value: s.leisure_gap_max, "aria-label": `${say("gap", lang)} max` });
    const save = el("button", { class: "ew-btn ew-primary", text: say("save", lang) });
    save.addEventListener("click", async () => {
      if (!current) return;
      const minutes: Record<string, number> = {};
      for (const [k, input] of inputs) minutes[k] = Math.round(Number(input.value));
      const patch = lifePatch(current, minutes, Math.round(Number(forced.value)), leisure.checked, Math.round(Number(gapMin.value)), Math.round(Number(gapMax.value)));
      const answer = await api.change(patch);
      if (answer.ok) {
        current = answer.value;
        message.className = "ew-note";
        message.textContent = say("saved", lang);
        draw(answer.value);
      } else {
        message.className = "ew-error";
        message.textContent = answer.error?.error[lang] ?? say("failed", lang);
      }
    });
    applyServer(character, s as PersonSettings & ServerCharacter);
    const look = el("div", { class: "ew-card ew-character" }, [characterField(document, character, (p) => void saveCharacter(p), lang)]);
    body.replaceChildren(
      look,
      el("div", { class: "ew-card" }, [
        el("h3", { text: say("needs", lang) }),
        state,
        el("table", { class: "ew-needs" }, [
          el("thead", {}, [el("tr", {}, [el("th", { text: say("need", lang) }), el("th", { text: say("value", lang) }), el("th", { text: "" }), el("th", { text: say("fall", lang) })])]),
          el("tbody", {}, rows),
        ]),
        el("p", { class: "ew-note", text: `${say("range", lang)}: ${falls(limits.minutes_min, lang)} – ${falls(limits.minutes_max, lang)}` }),
      ]),
      el("div", { class: "ew-card" }, [
        el("h3", { text: say("life", lang) }),
        el("div", { class: "ew-form" }, [
          el("label", { text: say("threshold", lang) }),
          forced,
          el("span", { class: "ew-note", text: `${say("thresholdHint", lang)} 0–${limits.forced_below_max}` }),
          el("label", { text: say("leisure", lang) }),
          el("label", { class: "ew-pair" }, [leisure, say("on", lang)]),
          el("span", { class: "ew-note", text: say("leisureHint", lang) }),
          el("label", { text: say("gap", lang) }),
          el("span", { class: "ew-pair" }, [gapMin, "–", gapMax]),
          el("span", { class: "ew-note", text: `${say("range", lang)}: ${limits.gap_min}–${limits.gap_max} ${say("minutes", lang)}` }),
        ]),
        el("div", { class: "ew-actions" }, [message, save]),
      ]),
    );
    drawValues(s);
  }

  async function saveCharacter(p: CharacterPatch): Promise<void> {
    const answer = await api.change(p as SettingsPatch);
    if (answer.ok) current = answer.value;
  }

  async function load(full: boolean): Promise<void> {
    const answer = await api.settings();
    if (!answer.ok) {
      body.replaceChildren(el("p", { class: "ew-hint ew-error", text: answer.status === 401 ? say("signedOut", lang) : say("failed", lang) }));
      return;
    }
    if (full || !current) {
      current = answer.value;
      draw(answer.value);
    } else {
      drawValues(answer.value);
    }
  }

  const timer = setInterval(() => void load(false), REFRESH_MS);
  function close(): void {
    clearInterval(timer);
    root.remove();
    onClose();
  }
  void load(true);
  return { root, close };
}
