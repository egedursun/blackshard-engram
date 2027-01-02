import { act, fireEvent } from "@testing-library/react";

// Drives the kit's Picker (src/ui/picker.tsx) the way a person does: open the field, then click a row of its list.

export function listOf(trigger: HTMLElement): HTMLElement {
  if (trigger.getAttribute("aria-expanded") !== "true") fireEvent.click(trigger);
  const id = trigger.getAttribute("aria-controls");
  const list = id ? document.getElementById(id) : null;
  if (!list) throw new Error(`the picker ${trigger.getAttribute("aria-label") ?? trigger.id} did not open its list`);
  return list;
}

export function rowsOf(trigger: HTMLElement): HTMLElement[] {
  return [...listOf(trigger).querySelectorAll<HTMLElement>('[role="option"]')];
}

// The labels the list offers, in order, closing the list again.
export function optionLabels(trigger: HTMLElement): string[] {
  const labels = rowsOf(trigger).map((row) => row.querySelector("span > span")?.textContent ?? "");
  close(trigger);
  return labels;
}

export function close(trigger: HTMLElement): void {
  if (trigger.getAttribute("aria-expanded") === "true") act(() => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
}

// Picks the row holding this value, as choosing it with the mouse does.
export function pick(trigger: HTMLElement, value: string): void {
  const row = rowsOf(trigger).find((r) => r.getAttribute("data-value") === value);
  if (!row) throw new Error(`the picker ${trigger.getAttribute("aria-label") ?? trigger.id} has no option ${value}`);
  fireEvent.click(row);
}

export const valueOf = (trigger: HTMLElement) => trigger.getAttribute("data-value");
export const shownOf = (trigger: HTMLElement) => trigger.querySelector("[data-picker-value]")?.textContent ?? "";
