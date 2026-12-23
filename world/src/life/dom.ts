type Attrs = Record<string, string | number | boolean | undefined | ((e: Event) => void)>;

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, kids: (Node | string | null | undefined)[] = []): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (typeof v === "function") node.addEventListener(k.replace(/^on/, ""), v);
    else if (k === "class") node.className = String(v);
    else if (k === "text") node.textContent = String(v);
    else if (k === "value" && "value" in node) (node as HTMLInputElement).value = String(v);
    else node.setAttribute(k, v === true ? "" : String(v));
  }
  for (const kid of kids) if (kid !== null && kid !== undefined) node.append(kid);
  return node;
}

export function select(name: string, value: string, items: [string, string][], onChange: (v: string) => void): HTMLSelectElement {
  const s = el("select", { name, "aria-label": name, onchange: (e: Event) => onChange((e.target as HTMLSelectElement).value) });
  for (const [v, text] of items) {
    const o = el("option", { value: v, text });
    if (v === value) o.selected = true;
    s.append(o);
  }
  return s;
}
