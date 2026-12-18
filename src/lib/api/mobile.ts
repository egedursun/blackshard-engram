import { call, subscribe } from "./core";

export type MobileMode = "local" | "managed";

export interface MobileDevice {
  id: string;
  name: string;
  pairedAt: number;
  lastSeen: number | null;
  connected: boolean;
}

export type ManagedState = "off" | "connecting" | "ready" | "balance" | "sync" | "rotated" | "offline" | "unreachable";

export interface MobileOverview {
  devices: MobileDevice[];
  mode: MobileMode;
  keychain: boolean;
  managed: ManagedState;
  tunnel?: string | null;
}

export type FirewallState = "open" | "blocked" | "ask" | "unknown";
export type FirewallGuard = "macos" | "windows" | "ufw" | "firewalld" | "none";

export interface MobileFirewall {
  state: FirewallState;
  guard: FirewallGuard;
  canAllow: boolean;
  canOpenSettings: boolean;
  managed: boolean;
  locked: boolean;
  blockAll: boolean;
  unverified: boolean;
  appPath: string | null;
}

export interface MobileInvitation {
  url: string;
  svg: string;
}

export const mobileApi = {
  mobileOverview: () => call<MobileOverview>("mobile_overview"),
  mobileInvite: (mode: MobileMode) => call<MobileInvitation>("mobile_invite", { mode }),
  mobileCancelInvite: () => call<void>("mobile_cancel_invite"),
  mobileSetMode: (mode: MobileMode) => call<MobileOverview>("mobile_set_mode", { mode }),
  mobileUnpair: (device: string) => call<MobileOverview>("mobile_unpair", { device }),
  mobileFirewall: () => call<MobileFirewall>("mobile_firewall"),
  mobileFirewallAllow: () => call<MobileFirewall>("mobile_firewall_allow"),
  mobileFirewallSettings: () => call<void>("mobile_firewall_settings"),
  onMobileChanged: (handler: () => void) => subscribe<null>("mobile://changed", () => handler()),
};
