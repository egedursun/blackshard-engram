export const LIFE_CSS = `
:root {
  --ew-ink: #2f3747;
  --ew-soft: #6b7487;
  --ew-faint: #98a0b1;
  --ew-line: rgba(40, 52, 76, 0.1);
  --ew-glass: rgba(255, 255, 255, 0.9);
  --ew-tint: #f4f6fa;
  --ew-accent: #3d6fd8;
  --ew-accent-soft: rgba(61, 111, 216, 0.1);
  --ew-ok: #2f8f68;
  --ew-warn: #b7772a;
  --ew-bad: #c24a4a;
}
.ew-dock { position: fixed; left: 20px; bottom: 18px; display: flex; gap: 8px; z-index: 30; }
.ew-dock button, .ew-btn {
  font: 600 12.5px/1 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; color: var(--ew-ink);
  background: var(--ew-glass); border: 1px solid var(--ew-line); border-radius: 9px; padding: 8px 12px; cursor: pointer;
  box-shadow: 0 1px 2px rgba(20, 30, 50, 0.06);
}
.ew-dock button:hover, .ew-btn:hover { border-color: rgba(61, 111, 216, 0.35); }
.ew-btn.ew-primary { background: var(--ew-accent); color: #fff; border-color: transparent; }
.ew-btn.ew-danger { color: var(--ew-bad); }
.ew-btn[aria-pressed="true"] { background: var(--ew-accent-soft); border-color: rgba(61, 111, 216, 0.4); color: var(--ew-accent); }
.ew-btn:disabled { opacity: 0.45; cursor: default; }
.ew-window {
  position: fixed; top: 18px; bottom: 18px; left: 20px; right: calc(var(--panel-w, 380px) + 20px); z-index: 40;
  display: flex; flex-direction: column; background: var(--ew-glass); backdrop-filter: blur(10px);
  border: 1px solid var(--ew-line); border-radius: 14px; color: var(--ew-ink);
  box-shadow: 0 2px 6px rgba(20, 30, 50, 0.06), 0 18px 48px rgba(20, 30, 50, 0.14);
  font: 500 13px/1.35 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; overflow: hidden;
}
.ew-head { display: flex; align-items: center; gap: 12px; padding: 14px 16px 10px; }
.ew-head h2 { margin: 0; font-size: 15px; font-weight: 650; letter-spacing: 0.01em; }
.ew-head .ew-sub { color: var(--ew-soft); font-size: 12px; }
.ew-head .ew-grow { flex: 1; }
.ew-x { border: 0; background: transparent; font-size: 18px; line-height: 1; color: var(--ew-soft); cursor: pointer; padding: 4px 6px; border-radius: 6px; }
.ew-x:hover { background: var(--ew-tint); color: var(--ew-ink); }
.ew-bar { display: flex; flex-wrap: wrap; gap: 8px; padding: 0 16px 12px; border-bottom: 1px solid var(--ew-line); align-items: center; }
.ew-bar input[type="search"] { flex: 1 1 240px; min-width: 200px; }
.ew-bar input, .ew-bar select, .ew-form input, .ew-form select {
  font: 500 12.5px/1.2 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; color: var(--ew-ink);
  background: #fff; border: 1px solid var(--ew-line); border-radius: 8px; padding: 7px 9px;
}
.ew-bar input:focus, .ew-bar select:focus, .ew-form input:focus { outline: 2px solid var(--ew-accent-soft); border-color: rgba(61, 111, 216, 0.45); }
.ew-body { flex: 1; display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); min-height: 0; }
.ew-list { overflow: auto; border-right: 1px solid var(--ew-line); }
.ew-row { display: grid; grid-template-columns: 112px minmax(0, 1fr) auto; gap: 4px 12px; padding: 9px 16px; border-bottom: 1px solid var(--ew-line); cursor: pointer; }
.ew-row:hover { background: var(--ew-tint); }
.ew-row.ew-on { background: var(--ew-accent-soft); }
.ew-when { color: var(--ew-soft); font-variant-numeric: tabular-nums; font-size: 12px; padding-top: 1px; }
.ew-name { font-weight: 620; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ew-name small { font-weight: 500; color: var(--ew-faint); margin-left: 6px; }
.ew-meta { grid-column: 2 / 4; display: flex; gap: 6px; flex-wrap: wrap; align-items: center; color: var(--ew-soft); font-size: 12px; }
.ew-peek { grid-column: 2 / 4; color: var(--ew-faint); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-family: ui-monospace, "SF Mono", Menlo, monospace; }
.ew-tag { display: inline-block; padding: 2px 7px; border-radius: 999px; background: var(--ew-tint); color: var(--ew-soft); font-size: 11px; font-weight: 600; }
.ew-tag.ew-tool { background: rgba(61, 111, 216, 0.1); color: var(--ew-accent); }
.ew-tag.ew-life { background: rgba(47, 143, 104, 0.12); color: var(--ew-ok); }
.ew-tag.ew-leisure { background: rgba(183, 119, 42, 0.12); color: var(--ew-warn); }
.ew-state { font-size: 11.5px; font-weight: 650; }
.ew-state.ew-done { color: var(--ew-ok); }
.ew-state.ew-running { color: var(--ew-accent); }
.ew-state.ew-cut, .ew-state.ew-cancelled { color: var(--ew-warn); }
.ew-state.ew-error, .ew-state.ew-denied { color: var(--ew-bad); }
.ew-took { color: var(--ew-soft); font-size: 12px; font-variant-numeric: tabular-nums; text-align: right; }
.ew-detail { overflow: auto; padding: 14px 18px; }
.ew-detail h3 { margin: 0 0 4px; font-size: 15px; }
.ew-detail dl { display: grid; grid-template-columns: 90px 1fr; gap: 4px 10px; margin: 10px 0 14px; font-size: 12.5px; }
.ew-detail dt { color: var(--ew-soft); }
.ew-detail dd { margin: 0; overflow-wrap: anywhere; }
.ew-detail h4 { margin: 12px 0 6px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--ew-soft); }
.ew-detail pre { margin: 0; padding: 10px 12px; background: var(--ew-tint); border: 1px solid var(--ew-line); border-radius: 9px; white-space: pre-wrap; overflow-wrap: anywhere; font: 500 12px/1.45 ui-monospace, "SF Mono", Menlo, monospace; max-height: 42vh; overflow: auto; }
.ew-hint { color: var(--ew-faint); padding: 28px 18px; text-align: center; }
.ew-foot { display: flex; align-items: center; gap: 10px; padding: 10px 16px; border-top: 1px solid var(--ew-line); }
.ew-foot .ew-count { color: var(--ew-soft); font-variant-numeric: tabular-nums; }
.ew-foot .ew-grow { flex: 1; }
.ew-note { color: var(--ew-soft); font-size: 12px; }
.ew-error { color: var(--ew-bad); font-size: 12.5px; }
.ew-page { overflow: auto; padding: 4px 20px 20px; }
.ew-card { border: 1px solid var(--ew-line); border-radius: 12px; padding: 14px 16px; margin: 12px 0; background: #fff; }
.ew-card h3 { margin: 0 0 4px; font-size: 14px; }
.ew-character fieldset { border: 0; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px 18px; align-items: center; }
.ew-character legend { font-weight: 600; font-size: 14px; padding: 0; margin-bottom: 8px; }
.ew-character label { display: inline-flex; gap: 6px; align-items: center; }
.ew-character .hint { flex-basis: 100%; margin: 4px 0 0; color: var(--ew-soft); font-size: 12px; white-space: pre-line; }
.ew-needs { width: 100%; border-collapse: collapse; margin-top: 8px; }
.ew-needs th { text-align: left; font-size: 11.5px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--ew-soft); font-weight: 600; padding: 6px 8px; border-bottom: 1px solid var(--ew-line); }
.ew-needs td { padding: 7px 8px; border-bottom: 1px solid var(--ew-line); vertical-align: middle; }
.ew-num { font-variant-numeric: tabular-nums; font-weight: 650; font-size: 14px; width: 64px; }
.ew-meter { width: 100%; min-width: 80px; height: 6px; border-radius: 999px; background: var(--ew-tint); overflow: hidden; }
.ew-meter i { display: block; height: 100%; border-radius: 999px; background: var(--ew-accent); }
.ew-meter i.ew-low { background: var(--ew-bad); }
.ew-meter i.ew-mid { background: var(--ew-warn); }
.ew-needs input { width: 86px; }
.ew-form { display: grid; grid-template-columns: 190px 1fr; gap: 10px 14px; align-items: center; margin-top: 10px; }
.ew-form .ew-note { grid-column: 2; margin-top: -6px; }
.ew-pair { display: flex; gap: 8px; align-items: center; }
.ew-pair input { width: 70px; }
.ew-actions { display: flex; gap: 10px; align-items: center; justify-content: flex-end; margin-top: 6px; }
@media (max-width: 900px) {
  .ew-window { right: 20px; }
  .ew-body { grid-template-columns: 1fr; }
  .ew-detail { border-top: 1px solid var(--ew-line); }
}
`;

export function addStyle(doc: Document): void {
  if (doc.getElementById("ew-life-style")) return;
  const s = doc.createElement("style");
  s.id = "ew-life-style";
  s.textContent = LIFE_CSS;
  doc.head.append(s);
}
