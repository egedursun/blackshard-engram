// The small option menu F opens in first person (DUNYAYA-GIRIS.md "Etkileşim"), and the chip under the crosshair that
// names the item it rests on. Both wear the HUD's glass (the date chip's and the "Dünyaya gir" button's card:
// ui/season-chip.tsx, panel/enter-world.tsx). Plain DOM, in the person's own chunk: the numbers, the arrows and Enter
// choose, a click does too, ← or Backspace goes back a level, Esc (or F) closes.

export type Entry = {
  label: string;
  // A quieter second part (the engram watching that channel, a free seat).
  note?: string;
  // Shown first and chosen at open (the engram's own channel).
  marked?: boolean;
  run?: () => void;
  children?: () => Level;
};

export type Level = { title: string; entries: Entry[] };

export const MENU = {
  // From the crosshair to the menu's left edge and up to its top (px).
  right: 30,
  up: 48,
  pad: 12,
  width: 264,
};

const GLASS =
  "rounded-2xl bg-card/85 shadow-[0_24px_48px_-24px_rgb(0_0_0/0.9)] ring-1 ring-inset ring-border/80 backdrop-blur-xl [background-image:linear-gradient(180deg,rgb(255_255_255/0.05),transparent_60%)]";
const PANEL = `pointer-events-auto fixed z-[3] flex max-h-[min(60vh,440px)] w-[264px] flex-col p-1.5 text-foreground animate-result-in motion-reduce:animate-none ${GLASS}`;
const TITLE = "flex items-center gap-2 px-2.5 pt-1.5 pb-1.5 text-[12px] leading-4 font-semibold text-muted-foreground";
const LIST = "min-h-0 flex-1 overflow-y-auto overscroll-contain";
const ROW =
  "flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2 py-1.5 text-left text-[13px] leading-5 text-foreground outline-none transition-colors duration-150 hover:bg-accent/80 data-[active=true]:bg-accent/80";
const KEY = "grid size-5 shrink-0 place-items-center rounded-md bg-brand-violet/12 text-[11px] leading-none font-semibold text-brand-lavender ring-1 ring-inset ring-brand-violet/25 tabular-nums";
const NOKEY = "grid size-5 shrink-0 place-items-center text-[11px] leading-none text-muted-foreground";
const NOTE = "ml-auto truncate pl-2 text-[11.5px] text-muted-foreground";
const FOOT = "px-2.5 pt-1.5 pb-1 text-[11px] leading-4 text-muted-foreground";
const CHIP = `pointer-events-none fixed z-[2] flex -translate-x-1/2 items-center gap-2 px-2.5 py-1 text-[12px] leading-5 font-medium text-foreground ${GLASS}`;

export type MenuWords = { back: string; foot: string };

export class UseMenu {
  private readonly panel: HTMLDivElement;
  private readonly chip: HTMLDivElement;
  private stack: Level[] = [];
  private active = 0;
  private rows: HTMLButtonElement[] = [];
  private words: MenuWords = { back: "Geri", foot: "" };

  constructor(private readonly doc: Document) {
    this.panel = doc.createElement("div");
    this.panel.className = PANEL;
    this.panel.dataset.ownerMenu = "";
    this.panel.setAttribute("role", "menu");
    this.panel.hidden = true;
    // A click in the menu never reaches the scene under it.
    this.panel.addEventListener("pointerdown", (e) => e.stopPropagation());
    this.panel.addEventListener("wheel", (e) => e.stopPropagation(), { passive: true });
    this.chip = doc.createElement("div");
    this.chip.className = CHIP;
    this.chip.dataset.ownerChip = "";
    this.chip.hidden = true;
    doc.body.append(this.panel, this.chip);
  }

  get open(): boolean {
    return !this.panel.hidden;
  }

  /// Opens `level` beside the crosshair at (x, y).
  show(level: Level, x: number, y: number, words: MenuWords): void {
    this.words = words;
    this.stack = [level];
    this.render();
    this.panel.hidden = false;
    this.place(x, y);
  }

  close(): void {
    this.panel.hidden = true;
    this.stack = [];
    this.rows = [];
  }

  /// The chip under the crosshair: the item's name and what F does there, or nothing.
  label(text: string | null, key: string | null, x: number, y: number): void {
    if (!text) {
      this.chip.hidden = true;
      return;
    }
    const k = key ?? "";
    const want = `${text}\u0000${k}`;
    if (this.chip.dataset.text !== want) {
      this.chip.dataset.text = want;
      this.chip.replaceChildren();
      if (key) {
        const b = this.doc.createElement("span");
        b.className = KEY;
        b.textContent = key;
        this.chip.append(b);
      }
      const t = this.doc.createElement("span");
      t.textContent = text;
      this.chip.append(t);
    }
    this.chip.style.left = `${Math.round(x)}px`;
    this.chip.style.top = `${Math.round(y + 18)}px`;
    this.chip.hidden = false;
  }

  /// A key while the menu is open; true when the menu took it.
  key(e: KeyboardEvent): boolean {
    if (!this.open) return false;
    const n = this.rows.length;
    const digit = /^Digit([1-9])$/.exec(e.code) ?? /^Numpad([1-9])$/.exec(e.code);
    if (digit) {
      const i = Number(digit[1]) - 1;
      if (i < n) this.choose(i);
      return true;
    }
    switch (e.code) {
      case "ArrowDown":
        this.focus((this.active + 1) % Math.max(1, n));
        return true;
      case "ArrowUp":
        this.focus((this.active - 1 + n) % Math.max(1, n));
        return true;
      case "Enter":
      case "NumpadEnter":
      case "ArrowRight":
      case "Space":
        if (e.code === "ArrowRight" && !this.current()?.entries[this.active]?.children) return true;
        this.choose(this.active);
        return true;
      case "ArrowLeft":
      case "Backspace":
        this.back();
        return true;
      case "Escape":
      case "KeyF":
        this.close();
        return true;
      default:
        return false;
    }
  }

  dispose(): void {
    this.panel.remove();
    this.chip.remove();
  }

  private current(): Level | undefined {
    return this.stack[this.stack.length - 1];
  }

  private back(): void {
    if (this.stack.length <= 1) return;
    this.stack.pop();
    this.render();
  }

  private choose(i: number): void {
    const level = this.current();
    const entry = level?.entries[i];
    if (!entry) return;
    if (entry.children) {
      this.stack.push(entry.children());
      this.render();
      return;
    }
    this.close();
    entry.run?.();
  }

  private focus(i: number): void {
    this.active = i;
    this.rows.forEach((r, k) => (r.dataset.active = String(k === i)));
    this.rows[i]?.scrollIntoView({ block: "nearest" });
  }

  private render(): void {
    const level = this.current();
    if (!level) return;
    const d = this.doc;
    this.panel.replaceChildren();
    const title = d.createElement("div");
    title.className = TITLE;
    if (this.stack.length > 1) {
      const back = d.createElement("button");
      back.type = "button";
      back.className = "cursor-pointer rounded-md px-1 text-muted-foreground hover:text-foreground";
      back.textContent = "‹";
      back.setAttribute("aria-label", this.words.back);
      back.addEventListener("click", () => this.back());
      title.append(back);
    }
    const name = d.createElement("span");
    name.className = "truncate";
    name.textContent = level.title;
    title.append(name);
    const list = d.createElement("div");
    list.className = LIST;
    this.rows = level.entries.map((entry, i) => {
      const row = d.createElement("button");
      row.type = "button";
      row.className = ROW;
      row.setAttribute("role", "menuitem");
      const key = d.createElement("span");
      key.className = i < 9 ? KEY : NOKEY;
      key.textContent = i < 9 ? String(i + 1) : "";
      const label = d.createElement("span");
      label.className = "min-w-0 truncate";
      label.textContent = entry.label;
      row.append(key, label);
      if (entry.note || entry.children) {
        const note = d.createElement("span");
        note.className = NOTE;
        note.textContent = entry.note ?? "›";
        row.append(note);
      }
      row.addEventListener("pointerenter", () => this.focus(i));
      row.addEventListener("click", () => this.choose(i));
      list.append(row);
      return row;
    });
    this.panel.append(title, list);
    if (this.words.foot) {
      const foot = d.createElement("div");
      foot.className = FOOT;
      foot.textContent = this.words.foot;
      this.panel.append(foot);
    }
    const marked = level.entries.findIndex((e) => e.marked);
    this.focus(marked >= 0 ? marked : 0);
  }

  private place(x: number, y: number): void {
    const w = this.panel.offsetWidth || MENU.width;
    const h = this.panel.offsetHeight || 200;
    const vw = this.doc.defaultView?.innerWidth ?? 1280;
    const vh = this.doc.defaultView?.innerHeight ?? 800;
    let left = x + MENU.right;
    if (left + w > vw - MENU.pad) left = Math.max(MENU.pad, x - MENU.right - w);
    const top = Math.max(MENU.pad, Math.min(vh - h - MENU.pad, y - MENU.up));
    this.panel.style.left = `${Math.round(left)}px`;
    this.panel.style.top = `${Math.round(top)}px`;
  }
}
