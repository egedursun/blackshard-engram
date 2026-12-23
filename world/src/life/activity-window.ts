import type { ActivityPage, ActivityRecord } from "../protocol";
import { api } from "./api";
import { el, select } from "./dom";
import { blank, clock, oneLine, pageLabel, prevOffset, pretty, queryOf, took, type Filters } from "./format";
import { label, options, say, type Lang } from "./words";

export type ActivityWindow = { root: HTMLElement; refresh: () => Promise<void>; close: () => void };

export function openActivity(lang: Lang, onClose: () => void): ActivityWindow {
  let filters: Filters = blank();
  let page: ActivityPage | null = null;
  let chosen: number | null = null;
  let typing: ReturnType<typeof setTimeout> | null = null;

  const list = el("div", { class: "ew-list", role: "list" });
  const detail = el("div", { class: "ew-detail" }, [el("p", { class: "ew-hint", text: say("pick", lang) })]);
  const count = el("span", { class: "ew-count" });
  const prev = el("button", { class: "ew-btn", text: say("prev", lang), onclick: () => move(prevOffset(page!)) });
  const next = el("button", { class: "ew-btn", text: say("next", lang), onclick: () => move(page?.next_offset ?? null) });
  const idle = el("button", { class: "ew-btn", "aria-pressed": "false", onclick: () => toggleIdle() });
  const status = el("span", { class: "ew-note" });
  const bar = el("div", { class: "ew-bar" });
  const root = el("section", { class: "ew-window", role: "dialog", "aria-label": say("activityTitle", lang) }, [
    el("header", { class: "ew-head" }, [
      el("h2", { text: say("activityTitle", lang) }),
      el("span", { class: "ew-sub ew-grow" }),
      el("button", { class: "ew-x", "aria-label": say("close", lang), text: "×", onclick: () => close() }),
    ]),
    bar,
    el("div", { class: "ew-body" }, [list, detail]),
    el("footer", { class: "ew-foot" }, [
      prev,
      next,
      count,
      el("span", { class: "ew-grow" }),
      status,
      el("button", { class: "ew-btn ew-danger", text: say("remove", lang), onclick: () => remove() }),
    ]),
  ]);

  const pick = (group: "kind" | "actor" | "source" | "status", key: keyof Filters) =>
    select(say(group, lang), String(filters[key]), [["", `${say(group, lang)}: ${say("all", lang)}`], ...options(group).map((o): [string, string] => [o, label(group, o, lang)])], (v) =>
      set({ [key]: v } as Partial<Filters>),
    );

  function drawBar(): void {
    const search = el("input", { type: "search", placeholder: say("search", lang), value: filters.query, "aria-label": say("search", lang) });
    search.addEventListener("input", () => {
      if (typing) clearTimeout(typing);
      typing = setTimeout(() => set({ query: search.value }), 250);
    });
    const sortItems = options("sort").filter((o) => o !== "relevance" || filters.query.trim());
    const sort = select(say("sort", lang), filters.sort, [["", label("sort", filters.query.trim() ? "relevance" : "newest", lang)], ...sortItems.map((o): [string, string] => [o, label("sort", o, lang)])], (v) => set({ sort: v }));
    const forced = select(say("forced", lang), filters.forced, [["", `${say("forced", lang)}: ${say("all", lang)}`], ["true", say("forcedYes", lang)], ["false", say("forcedNo", lang)]], (v) => set({ forced: v as Filters["forced"] }));
    const from = el("input", { type: "datetime-local", value: filters.from, "aria-label": say("from", lang), title: say("from", lang) });
    from.addEventListener("change", () => set({ from: from.value }));
    const to = el("input", { type: "datetime-local", value: filters.to, "aria-label": say("to", lang), title: say("to", lang) });
    to.addEventListener("change", () => set({ to: to.value }));
    const idleOnly = filters.idle;
    bar.replaceChildren(search, ...(idleOnly ? [] : [pick("kind", "kind"), pick("source", "source")]), pick("actor", "actor"), pick("status", "status"), ...(idleOnly ? [] : [forced]), sort, from, to, idle);
  }

  function drawIdle(): void {
    idle.setAttribute("aria-pressed", String(filters.idle));
    const hidden = page && !filters.idle && page.hidden_idle > 0 ? ` · ${page.hidden_idle} ${say("idleHidden", lang)}` : "";
    idle.textContent = filters.idle ? say("idleBack", lang) : `${say("idleShow", lang)}${hidden}`;
  }

  function row(r: ActivityRecord): HTMLElement {
    const kind = r.kind === "tool" || r.kind === "life" || r.kind === "leisure" ? r.kind : "tool";
    const peek = [oneLine(r.input, 90), r.result ? `→ ${oneLine(r.result, 90)}` : ""].filter(Boolean).join("  ");
    const node = el("div", { class: `ew-row${chosen === r.id ? " ew-on" : ""}`, role: "listitem", tabindex: 0, "data-id": r.id }, [
      el("span", { class: "ew-when", text: clock(r.started_at, lang) }),
      el("span", { class: "ew-name" }, [r.name, r.item ? el("small", { text: r.item }) : null]),
      el("span", { class: "ew-took", text: took(r.started_at, r.ended_at, lang) }),
      el("span", { class: "ew-meta" }, [
        el("span", { class: `ew-tag ew-${kind}`, text: label("kind", kind, lang) }),
        el("span", { class: `ew-state ew-${r.status}`, text: label("status", r.status, lang) }),
        el("span", { text: `${label("actor", r.actor, lang)} · ${label("source", r.source, lang)}` }),
        r.forced ? el("span", { class: "ew-tag", text: say("forced", lang) }) : null,
      ]),
      peek ? el("span", { class: "ew-peek", text: peek }) : null,
    ]);
    node.addEventListener("click", () => open(r.id));
    node.addEventListener("keydown", (e) => {
      if ((e as KeyboardEvent).key === "Enter") open(r.id);
    });
    return node;
  }

  function drawList(): void {
    if (!page) return;
    list.replaceChildren(...(page.records.length ? page.records.map(row) : [el("p", { class: "ew-hint", text: say("empty", lang) })]));
    count.textContent = pageLabel(page);
    prev.disabled = prevOffset(page) === null;
    next.disabled = page.next_offset === null;
    drawIdle();
  }

  function showError(status: number): void {
    const text = status === 401 ? say("signedOut", lang) : say("failed", lang);
    list.replaceChildren(el("p", { class: "ew-hint ew-error", text }));
    count.textContent = "";
  }

  async function refresh(): Promise<void> {
    const answer = await api.activity(queryOf(filters));
    if (!answer.ok) {
      showError(answer.status);
      return;
    }
    page = answer.value;
    drawList();
  }

  async function open(id: number): Promise<void> {
    chosen = id;
    drawList();
    detail.replaceChildren(el("p", { class: "ew-hint", text: say("loading", lang) }));
    const answer = await api.record(id);
    if (!answer.ok) {
      detail.replaceChildren(el("p", { class: "ew-hint ew-error", text: answer.error?.error[lang] ?? say("failed", lang) }));
      return;
    }
    const r = answer.value;
    const facts: [string, string][] = [
      [say("kind", lang), label("kind", r.kind, lang)],
      [say("status", lang), label("status", r.status, lang)],
      [say("actor", lang), label("actor", r.actor, lang)],
      [say("source", lang), label("source", r.source, lang)],
      [say("started", lang), clock(r.started_at, lang)],
      [say("ended", lang), r.ended_at === null ? say("running", lang) : clock(r.ended_at, lang)],
      [say("took", lang), took(r.started_at, r.ended_at, lang)],
    ];
    if (r.item) facts.push([say("item", lang), r.item]);
    if (r.forced) facts.push([say("forced", lang), "✓"]);
    if (r.job_id) facts.push([say("job", lang), r.job_id]);
    detail.replaceChildren(
      el("h3", { text: r.name }),
      el("dl", {}, facts.flatMap(([k, v]) => [el("dt", { text: k }), el("dd", { text: v })])),
      el("h4", { text: say("input", lang) }),
      el("pre", { text: pretty(r.input) }),
      el("h4", { text: say("result", lang) }),
      el("pre", { text: r.result === null ? say("noResult", lang) : pretty(r.result) }),
    );
  }

  function set(change: Partial<Filters>): void {
    filters = { ...filters, ...change, offset: 0 };
    drawBar();
    void refresh();
  }

  function move(offset: number | null): void {
    if (offset === null) return;
    filters = { ...filters, offset };
    void refresh();
  }

  function toggleIdle(): void {
    set({ idle: !filters.idle });
  }

  async function remove(): Promise<void> {
    if (!window.confirm(say("removeAsk", lang))) return;
    const answer = await api.clear();
    if (answer.ok) {
      status.textContent = `${answer.value.deleted} ${say("removed", lang)}`;
      chosen = null;
      detail.replaceChildren(el("p", { class: "ew-hint", text: say("pick", lang) }));
      await refresh();
    }
  }

  function close(): void {
    root.remove();
    onClose();
  }

  drawBar();
  drawIdle();
  void refresh();
  return { root, refresh, close };
}
