export function wantsPanel(search: string): boolean {
  return new URLSearchParams(search).get("panel") !== "0";
}
