const NOTCHED_SIDE = 812;
const ISLAND_TOP = 62;
const CLASSIC_TOP = 20;
const HOME_INDICATOR = 34;
const STATUS_HAZE = 20;

function measured(side: "top" | "bottom"): number {
  const probe = document.createElement("div");
  probe.style.cssText = `position:fixed;left:0;top:0;width:0;visibility:hidden;pointer-events:none;height:env(safe-area-inset-${side})`;
  document.body.appendChild(probe);
  const value = probe.getBoundingClientRect().height;
  probe.remove();
  return value;
}

function homeScreenApple(): boolean {
  return (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

function apply(): void {
  const root = document.documentElement.style;
  if (!homeScreenApple()) {
    root.removeProperty("--safe-top");
    root.removeProperty("--safe-bottom");
    return;
  }
  const portrait = window.innerHeight >= window.innerWidth;
  const tall = Math.max(window.screen.width, window.screen.height);
  const underBars = portrait && window.innerHeight >= tall - 1;
  const notched = tall >= NOTCHED_SIDE;
  const top = measured("top");
  const bottom = measured("bottom");
  const baseTop = top > 0 ? top : underBars ? (notched ? ISLAND_TOP : CLASSIC_TOP) : 0;
  const baseBottom = bottom > 0 ? bottom : underBars && notched ? HOME_INDICATOR : 0;
  root.setProperty("--safe-top", `${Math.round(baseTop + (portrait ? STATUS_HAZE : 0))}px`);
  root.setProperty("--safe-bottom", `${Math.round(baseBottom)}px`);
}

export function watchSafeArea(): void {
  apply();
  window.addEventListener("resize", apply);
  window.addEventListener("orientationchange", apply);
}
