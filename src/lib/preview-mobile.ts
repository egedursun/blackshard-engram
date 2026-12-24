function managedState(mode: string): string {
  if (mode !== "managed") return "off";
  return new URLSearchParams(window.location.search).get("managed") ?? "ready";
}

export const NOT_MOBILE = Symbol("not-mobile");

const NAMES = ["iPhone · Safari", "Android · Chrome", "iPad · Safari", "Android · Samsung Internet", "iPhone · Chrome"];

function previewQr(): string {
  const size = 29;
  let seed = 7;
  const random = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
  const finder = (x: number, y: number) => {
    for (const [fx, fy] of [[0, 0], [size - 7, 0], [0, size - 7]]) {
      const dx = x - fx;
      const dy = y - fy;
      if (dx >= 0 && dx < 7 && dy >= 0 && dy < 7) return dx === 0 || dy === 0 || dx === 6 || dy === 6 || (dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4) ? 1 : 0;
      if (dx >= -1 && dx <= 7 && dy >= -1 && dy <= 7) return 0;
    }
    return -1;
  };
  let cells = "";
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const fixed = finder(x, y);
      if (fixed === 1 || (fixed === -1 && random() > 0.52)) cells += `M${x} ${y}h1v1h-1z`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 -4 ${size + 8} ${size + 8}" shape-rendering="crispEdges"><path fill="#000" d="${cells}"/></svg>`;
}

function devices() {
  const wanted = Number(new URLSearchParams(window.location.search).get("devices") ?? "3");
  const now = Date.now();
  return Array.from({ length: Number.isFinite(wanted) ? wanted : 3 }, (_, i) => ({
    id: `12D3KooWPreview${i}`,
    name: NAMES[i % NAMES.length],
    pairedAt: now - (i + 2) * 86_400_000 * 3,
    lastSeen: i === 0 ? now - 60_000 : i === 2 ? null : now - (i + 1) * 3_600_000 * 5,
    connected: i === 0,
  }));
}

let paired: ReturnType<typeof devices> | null = null;
let mode: "local" | "managed" = "local";

export function mobilePreview(cmd: string, args?: Record<string, unknown>): unknown {
  paired ??= devices();
  switch (cmd) {
    case "mobile_overview":
      return { devices: paired, mode, keychain: new URLSearchParams(window.location.search).get("keychain") !== "0", managed: managedState(mode), tunnel: new URLSearchParams(window.location.search).get("tunnel") };
    case "mobile_invite":
      mode = (args?.mode as "local" | "managed") ?? mode;
      return { url: "https://egedursun.github.io/blackshard-engram/m/#p=preview", svg: previewQr() };
    case "mobile_cancel_invite":
      return undefined;
    case "mobile_set_mode":
      mode = (args?.mode as "local" | "managed") ?? mode;
      return { devices: paired, mode, keychain: true, managed: managedState(mode) };
    case "mobile_firewall": {
      const query = new URLSearchParams(window.location.search);
      const guard = query.get("guard") ?? "macos";
      const blockAll = query.get("blockall") !== null;
      return { state: query.get("firewall") ?? "open", guard, canAllow: query.get("managed") === null && !blockAll, canOpenSettings: guard !== "ufw" && guard !== "firewalld" && query.get("locked") === null, managed: query.get("managed") !== null, locked: query.get("locked") !== null, blockAll, unverified: query.get("unverified") !== null, appPath: "/Applications/BlackShard.app" };
    }
    case "mobile_firewall_allow":
      return new Promise((resolve) => setTimeout(() => resolve({ state: "open", guard: new URLSearchParams(window.location.search).get("guard") ?? "macos", canAllow: true, canOpenSettings: true, managed: false, locked: false, blockAll: false, unverified: false, appPath: "/Applications/BlackShard.app" }), 1500));
    case "mobile_firewall_settings":
      return undefined;
    case "mobile_unpair":
      paired = paired.filter((device) => device.id !== args?.device);
      return { devices: paired, mode, keychain: true, managed: managedState(mode) };
    default:
      return NOT_MOBILE;
  }
}
