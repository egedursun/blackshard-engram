import { render } from "@testing-library/react";
import type { ReactElement } from "react";

import { LangContext } from "../../src/ui/i18n";

export type Shape = string;

export function shape(el: Element, ignore: (name: string, el: Element) => boolean = () => false, depth = 0): Shape[] {
  const pad = "  ".repeat(depth);
  const attrs = [...el.attributes]
    .filter((a) => !ignore(a.name, el))
    .map((a) => `${a.name}="${a.value}"`)
    .sort()
    .join(" ");
  const out = [`${pad}<${el.tagName.toLowerCase()}${attrs ? ` ${attrs}` : ""}>`];
  for (const n of el.childNodes) {
    if (n.nodeType === 3) {
      const text = (n.textContent ?? "").replace(/\s+/g, " ");
      if (text.trim()) out.push(`${pad}  "${text}"`);
    } else if (n.nodeType === 1) out.push(...shape(n as Element, ignore, depth + 1));
  }
  return out;
}

export function sideBySide(blackshard: ReactElement, world: ReactElement): { blackshard: HTMLElement; world: HTMLElement } {
  const b = render(<div data-side="blackshard">{blackshard}</div>);
  const w = render(<LangContext.Provider value="en"><div data-side="world">{world}</div></LangContext.Provider>);
  return {
    get blackshard() {
      return b.container.querySelector("[data-side]")!.firstElementChild as HTMLElement;
    },
    get world() {
      return w.container.querySelector("[data-side]")!.firstElementChild as HTMLElement;
    },
  };
}
