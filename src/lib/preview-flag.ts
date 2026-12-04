export const isPreview =
  import.meta.env.DEV && typeof window !== "undefined" && !("__TAURI_INTERNALS__" in window);

export function previewParams(): { user: boolean; page: string | null; lang: string | null } {
  if (!isPreview) return { user: false, page: null, lang: null };
  const params = new URLSearchParams(window.location.search);
  return { user: params.has("user"), page: params.get("page"), lang: params.get("lang") };
}
