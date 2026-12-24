export const SCENE_INSET_EVENT = "engram-world:scene-inset";

export function announceInset(doc: Document, right: number): void {
  doc.dispatchEvent(new CustomEvent(SCENE_INSET_EVENT, { detail: { right: Math.max(0, Math.round(right)) } }));
}
