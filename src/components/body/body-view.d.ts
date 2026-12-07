export interface BodyView {
  reset(): void;
  dispose(): void;
}

export function createBodyView(container: HTMLElement, url: string, options?: { onLoad?: () => void; onError?: (error: unknown) => void }): BodyView;
