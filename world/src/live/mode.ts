export const DEV_PARAMS = ["anim", "scene", "view", "t", "actor"] as const;

export function liveMode(search: string): boolean {
  const q = new URLSearchParams(search);
  return !DEV_PARAMS.some((k) => q.has(k));
}
