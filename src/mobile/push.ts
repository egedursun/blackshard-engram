import type { Link } from "./link";

const ASKED = "blackshard.mobile.notifyAsked";

function bytes(base64url: string): Uint8Array {
  const normal = base64url.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normal + "=".repeat((4 - (normal.length % 4)) % 4));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

function same(a: ArrayBuffer | null | undefined, b: Uint8Array): boolean {
  if (!a || a.byteLength !== b.byteLength) return false;
  const view = new Uint8Array(a);
  return view.every((value, index) => value === b[index]);
}

export function pushSupported(): boolean {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

export function shouldAsk(): boolean {
  if (!pushSupported() || Notification.permission !== "default") return false;
  try {
    return localStorage.getItem(ASKED) === null;
  } catch {
    return false;
  }
}

export function markAsked(): void {
  try {
    localStorage.setItem(ASKED, "1");
  } catch {
    return;
  }
}

export async function register(link: Link, vapid: string | null | undefined): Promise<boolean> {
  if (!vapid || !pushSupported() || Notification.permission !== "granted") return false;
  const registration = await navigator.serviceWorker.ready;
  const key = bytes(vapid);
  let subscription = await registration.pushManager.getSubscription();
  if (subscription && !same(subscription.options.applicationServerKey, key)) {
    await subscription.unsubscribe().catch(() => undefined);
    subscription = null;
  }
  subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key as BufferSource });
  const json = subscription.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) return false;
  await link.push({ endpoint: json.endpoint, p256dh: json.keys.p256dh, auth: json.keys.auth });
  return true;
}

export async function allow(link: Link, vapid: string | null | undefined): Promise<boolean> {
  markAsked();
  if (!pushSupported()) return false;
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return false;
  return register(link, vapid).catch(() => false);
}
