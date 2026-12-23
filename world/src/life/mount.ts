import { openActivity, type ActivityWindow } from "./activity-window";
import { el } from "./dom";
import { openSettings, type SettingsPage } from "./settings-page";
import { addStyle } from "./style";
import { pickLang, say } from "./words";

export function mountLife(doc: Document = document): void {
  addStyle(doc);
  const lang = pickLang(window.location.search, navigator.language);
  let activity: ActivityWindow | null = null;
  let settings: SettingsPage | null = null;
  const showActivity = () => {
    settings?.close();
    if (activity) return activity.close();
    activity = openActivity(lang, () => (activity = null));
    doc.body.append(activity.root);
  };
  const showSettings = () => {
    activity?.close();
    if (settings) return settings.close();
    settings = openSettings(lang, () => (settings = null));
    doc.body.append(settings.root);
  };
  const dock = el("nav", { class: "ew-dock", "aria-label": "Engram World" }, [
    el("button", { type: "button", "data-open": "activity", text: say("activityTitle", lang), onclick: showActivity }),
    el("button", { type: "button", "data-open": "settings", text: say("settingsTitle", lang), onclick: showSettings }),
  ]);
  doc.body.append(dock);
  doc.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    activity?.close();
    settings?.close();
  });
  const opened = new URLSearchParams(window.location.search).get("open");
  if (opened === "activity") showActivity();
  if (opened === "settings") showSettings();
}

mountLife();
