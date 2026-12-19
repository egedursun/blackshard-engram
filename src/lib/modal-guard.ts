const OPEN = ['[role="dialog"][data-state="open"]', '[role="alertdialog"][data-state="open"]', '[role="menu"][data-state="open"]', '[role="listbox"][data-state="open"]'].join(",");

export function releaseStuckModals(): () => void {
  let pending: number | undefined;
  let stopped = false;
  const release = () => {
    pending = undefined;
    if (stopped || typeof document === "undefined") return;
    if (document.body.style.pointerEvents !== "none") return;
    if (document.querySelector(OPEN)) return;
    document.body.style.removeProperty("pointer-events");
  };
  const observer = new MutationObserver(() => {
    if (stopped) return;
    window.clearTimeout(pending);
    pending = window.setTimeout(release, 400);
  });
  observer.observe(document.body, { attributes: true, attributeFilter: ["style"], childList: true });
  const stop = () => {
    if (stopped) return;
    stopped = true;
    observer.disconnect();
    window.clearTimeout(pending);
    pending = undefined;
    window.removeEventListener("pagehide", stop);
  };
  window.addEventListener("pagehide", stop);
  return stop;
}
