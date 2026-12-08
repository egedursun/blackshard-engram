const OPEN = ['[role="dialog"][data-state="open"]', '[role="alertdialog"][data-state="open"]', '[role="menu"][data-state="open"]', '[role="listbox"][data-state="open"]'].join(",");

export function releaseStuckModals() {
  let pending = 0;
  const release = () => {
    if (document.body.style.pointerEvents !== "none") return;
    if (document.querySelector(OPEN)) return;
    document.body.style.removeProperty("pointer-events");
  };
  const observer = new MutationObserver(() => {
    window.clearTimeout(pending);
    pending = window.setTimeout(release, 400);
  });
  observer.observe(document.body, { attributes: true, attributeFilter: ["style"], childList: true });
}
