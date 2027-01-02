import { act, fireEvent, waitFor } from "@testing-library/react";

// Drives the kit's Picker (src/ui/picker.tsx) the way a person does: open the field, then click a row of its list.
// The list loads on first use (src/ui/picker-list.tsx), so opening waits for it.

export async function listOf(trigger: HTMLElement): Promise<HTMLElement> {
  if (trigger.getAttribute("aria-expanded") !== "true") fireEvent.click(trigger);
  const id = trigger.getAttribute("aria-controls");
  if (!id) throw new Error(`the picker ${trigger.getAttribute("aria-label") ?? trigger.id} did not open`);
  return waitFor(() => {
    const list = document.getElementById(id);
    if (!list) throw new Error(`the picker ${trigger.getAttribute("aria-label") ?? trigger.id} did not show its list`);
    return list;
  });
}

export async function rowsOf(trigger: HTMLElement): Promise<HTMLElement[]> {
  return [...(await listOf(trigger)).querySelectorAll<HTMLElement>('[role="option"]')];
}

export function close(trigger: HTMLElement): void {
  if (trigger.getAttribute("aria-expanded") === "true") act(() => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
}

// The labels the list offers, in order, closing the list again.
export async function optionLabels(trigger: HTMLElement): Promise<string[]> {
  const labels = (await rowsOf(trigger)).map((row) => row.querySelector("[data-label]")?.textContent ?? "");
  close(trigger);
  return labels;
}

// Picks the row holding this value, as choosing it with the mouse does.
export async function pick(trigger: HTMLElement, value: string): Promise<void> {
  const row = (await rowsOf(trigger)).find((r) => r.getAttribute("data-value") === value);
  if (!row) throw new Error(`the picker ${trigger.getAttribute("aria-label") ?? trigger.id} has no option ${value}`);
  fireEvent.click(row);
}

export const valueOf = (trigger: Element | null) => trigger?.getAttribute("data-value") ?? null;
