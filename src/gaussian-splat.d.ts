declare module "gaussian-splat-renderer-for-lam" {
  export const GaussianSplatRenderer: {
    getInstance(container: HTMLElement, assetPath: string, options?: Record<string, unknown>): Promise<{ dispose: () => void } | undefined>;
  };
}
