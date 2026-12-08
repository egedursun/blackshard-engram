import type { SettingsTab } from "@/components/chat/settings/chat-settings-dialog";

let pending: SettingsTab | null = null;

export function requestSettings(tab: SettingsTab) {
  pending = tab;
}

export function takeSettingsRequest(): SettingsTab | null {
  const tab = pending;
  pending = null;
  return tab;
}
