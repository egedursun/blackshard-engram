import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import { PHONE_NOTIFY_EVENT, type PhoneNotifyDetail } from "@/lib/open-page";

vi.mock("@/lib/preview-flag", () => ({ isRemote: true, isPreview: false, previewParams: () => ({ user: false, page: null, lang: null, world: false }) }));
vi.mock("@/lib/api", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/api")>();
  return { ...real, api: { ...real.api, notifications: async () => ({ waiting: true, triggers: true, proactive: true, helpers: true }) } };
});

import { NotificationsSection, PhoneNotifications } from "./notifications-section";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

let current: NotificationPermission = "default";
let answer: NotificationPermission = "granted";
const requestPermission = vi.fn(async () => {
  current = answer;
  return answer;
});

function phone(agent: string, installed = false) {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(agent);
  window.matchMedia = vi.fn(() => ({ matches: installed })) as never;
}

beforeEach(() => {
  current = "default";
  answer = "granted";
  requestPermission.mockClear();
  localStorage.clear();
  vi.stubGlobal("Notification", { get permission() { return current; }, requestPermission });
  vi.stubGlobal("PushManager", function PushManager() {});
  Object.defineProperty(navigator, "serviceWorker", { value: {}, configurable: true });
  phone(ANDROID);
});

afterEach(() => setDeviceLanguage("tr"));

function computer(registered: boolean) {
  const seen = vi.fn();
  const listener = (event: Event) => {
    seen();
    (event as CustomEvent<PhoneNotifyDetail>).detail.done(registered);
  };
  window.addEventListener(PHONE_NOTIFY_EVENT, listener);
  return { seen, stop: () => window.removeEventListener(PHONE_NOTIFY_EVENT, listener) };
}

describe.each(["tr", "en"] as const)("phone notifications row (%s)", (lang) => {
  beforeEach(() => setDeviceLanguage(lang));

  test("after Not now it asks again, and a grant registers the phone with the computer", async () => {
    localStorage.setItem("blackshard.mobile.notifyAsked", "1");
    const desk = computer(true);
    const P = t.account.notifications.phone;
    render(<PhoneNotifications />);
    expect(screen.getByText(P.off)).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: new RegExp(P.allow) }));
    expect(requestPermission).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(P.on)).toBeInTheDocument();
    expect(desk.seen).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    desk.stop();
  });

  test("a grant the computer can't record offers to try again", async () => {
    const desk = computer(false);
    const P = t.account.notifications.phone;
    render(<PhoneNotifications />);
    await userEvent.setup().click(screen.getByRole("button", { name: new RegExp(P.allow) }));
    expect(await screen.findByText(P.failed)).toBeInTheDocument();
    desk.stop();
    const again = computer(true);
    await userEvent.setup().click(screen.getByRole("button", { name: new RegExp(P.retry) }));
    expect(await screen.findByText(P.on)).toBeInTheDocument();
    again.stop();
  });

  test.each([
    ["iPhone", IPHONE, false, () => t.account.notifications.phone.paths.ios],
    ["Android in Chrome", ANDROID, false, () => t.account.notifications.phone.paths.android(window.location.host)],
    ["Android from the home screen", ANDROID, true, () => t.account.notifications.phone.paths.androidApp],
  ])("a denial on %s names the system path and offers no button", (_, agent, installed, path) => {
    current = "denied";
    phone(agent, installed);
    render(<PhoneNotifications />);
    expect(screen.getByText(t.account.notifications.phone.denied(path()))).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  test("allowing it in the system settings registers the phone when the page comes back", async () => {
    current = "denied";
    const desk = computer(true);
    render(<PhoneNotifications />);
    current = "granted";
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(await screen.findByText(t.account.notifications.phone.on)).toBeInTheDocument();
    expect(desk.seen).toHaveBeenCalledTimes(1);
    desk.stop();
  });

  test("a browser without Web Push says so", () => {
    vi.stubGlobal("PushManager", undefined);
    Reflect.deleteProperty(window, "PushManager");
    render(<PhoneNotifications />);
    expect(screen.getByText(t.account.notifications.phone.unsupported)).toBeInTheDocument();
  });

  test("the Account page's Notifications section shows the row and the phone description on the phone", async () => {
    render(<NotificationsSection />);
    expect(screen.getByText(t.account.notifications.descriptionPhone)).toBeInTheDocument();
    expect(screen.getByTestId("phone-notifications")).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByRole("switch").length).toBeGreaterThan(0));
  });
});
