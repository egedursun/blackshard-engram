const phoneApp = typeof window !== "undefined" && "__BLACKSHARD_REMOTE__" in window;

export const isPreview =
  import.meta.env.DEV && typeof window !== "undefined" && !("__TAURI_INTERNALS__" in window) && !phoneApp;

export const isRemote = phoneApp || (isPreview && new URLSearchParams(window.location.search).has("remote"));

export function previewParams(): { user: boolean; page: string | null; lang: string | null; world: boolean } {
  if (!isPreview) return { user: false, page: null, lang: null, world: false };
  const params = new URLSearchParams(window.location.search);
  return { user: params.has("user"), page: params.get("page"), lang: params.get("lang"), world: params.has("world") };
}
