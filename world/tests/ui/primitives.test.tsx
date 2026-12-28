import { render } from "@testing-library/react";
import { ListChecks, Users } from "lucide-react";
import { describe, expect, it } from "vitest";

import { band } from "../../src/life/settings";
import { EmptyState } from "../../src/ui/empty-state";
import { IconTile } from "../../src/ui/icon-tile";
import { Progress, TONE } from "../../src/ui/progress";
import { Needs } from "../../src/ui/status-card";
import { KindIcon } from "../../src/ui/chat/artifact";

describe("the shared panel primitives", () => {
  it("fills a progress bar like BlackShard's and clamps it to its range", () => {
    const { container } = render(
      <>
        <Progress value={3} max={4} aria-label="a" />
        <Progress value={180} aria-label="b" tone="ok" />
        <Progress value={Number.NaN} aria-label="c" tone="low" />
      </>,
    );
    const bars = [...container.querySelectorAll<HTMLElement>("[data-slot=progress]")];
    expect(bars.map((b) => [b.getAttribute("role"), b.getAttribute("aria-valuemax"), b.getAttribute("aria-valuenow")])).toEqual([
      ["progressbar", "4", "3"],
      ["progressbar", "100", "180"],
      ["progressbar", "100", "0"],
    ]);
    const fills = bars.map((b) => (b.firstElementChild as HTMLElement).style.transform);
    expect(fills).toEqual(["translateX(-25%)", "translateX(-0%)", "translateX(-100%)"]);
    expect(bars[0].firstElementChild!.className).toContain("animate-shimmer");
    expect(bars[2].firstElementChild!.className).toContain(TONE.low.fill);
  });

  it("colours a need the same way on the status card as everywhere else, by its band", () => {
    const meters = [80, 40, 10].map((value, i) => ({ need: ["hunger", "thirst", "sleep"][i], label: String(i), sentence: String(i), value }));
    const { container } = render(<Needs meters={meters} title="t" showLabel="s" hideLabel="h" />);
    const icons = [...container.querySelectorAll<HTMLElement>("[data-need]")];
    expect(icons.map((n) => n.getAttribute("data-tone"))).toEqual(meters.map((m) => band(m.value)));
    expect(icons.map((n) => n.querySelector<HTMLElement>("[data-slot=progress]")!.getAttribute("data-tone"))).toEqual(["ok", "mid", "low"]);
    expect(icons.map((n) => n.hasAttribute("data-low"))).toEqual([false, false, true]);
  });

  it("draws every icon tile from the one KindIcon look", () => {
    const { container } = render(
      <>
        <KindIcon kind="code" className="size-9" />
        <IconTile icon={ListChecks} className="size-9" />
        <IconTile icon={Users} tone="pink" className="size-8" />
      </>,
    );
    const tiles = [...container.children] as HTMLElement[];
    const look = (el: HTMLElement) => el.className.split(" ").sort();
    expect(look(tiles[0])).toEqual(look(tiles[1]));
    expect(tiles[2].className).toContain("text-brand-pink");
  });

  it("shows an empty state with its icon, words and action, small inside lists", () => {
    const { container } = render(<EmptyState compact data-x icon={ListChecks} title="Henüz görev yok" body="Engram bir görev üstlendiğinde burada görünür." action={<button type="button">Ekle</button>} />);
    const root = container.firstElementChild as HTMLElement;
    expect([root.hasAttribute("data-empty"), root.hasAttribute("data-x"), root.getAttribute("role")]).toEqual([true, true, "status"]);
    expect(root.textContent).toBe("Henüz görev yokEngram bir görev üstlendiğinde burada görünür.Ekle");
  });
});
