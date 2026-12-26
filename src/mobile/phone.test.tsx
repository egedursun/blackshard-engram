import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import { PHONE_NOTIFY_EVENT, PHONE_SIGNED_OUT_EVENT, PHONE_SWITCH_EVENT } from "@/lib/open-page";

const PEER = "12D3KooWDpJ7As7BWAwRMfu1VU2WCqNjvq387JEYKDBj4kx6nXTN";

const desk = vi.hoisted(() => ({
  hello: null as null | (() => Promise<unknown>),
  pair: null as null | (() => Promise<unknown>),
  unlock: null as null | ((password: string) => Promise<unknown>),
  accounts: null as null | (() => Promise<unknown>),
  join: null as null | ((profile: string, password: string) => Promise<unknown>),
  links: [] as { target: unknown; status: ((up: boolean) => void)[]; connect: () => Promise<unknown> }[],
  connect: null as null | (() => Promise<unknown>),
  remote: null as null | { call: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> },
  call: null as null | (() => Promise<unknown>),
}));

vi.mock("./link", async (importOriginal) => {
  const real = await importOriginal<typeof import("./link")>();
  class FakeLink {
    status: ((up: boolean) => void)[] = [];
    constructor(public target: unknown) {
      desk.links.push(this as never);
    }
    hello = () => desk.hello!();
    pair = () => desk.pair!();
    unlock = (password: string) => desk.unlock!(password);
    accounts = () => desk.accounts!();
    join = (profile: string, password: string) => desk.join!(profile, password);
    call = () => (desk.call ? desk.call() : Promise.resolve(null));
    upload = async () => null;
    subscribe = async () => () => undefined;
    stage = async () => "";
    stop = async () => undefined;
    connect = () => (desk.connect ? desk.connect() : Promise.resolve(null));
    onStatus(listener: (up: boolean) => void) {
      this.status.push(listener);
      return () => undefined;
    }
  }
  return { ...real, Link: FakeLink };
});
vi.mock("./bridge", () => ({ fileUrlFor: (p: string) => `file:${p}`, listenForPages: () => () => undefined, registerWorker: async () => null, reloadWhenIdle: vi.fn(() => false), serveFiles: () => () => undefined }));
vi.mock("./push", () => ({ allow: vi.fn(async () => true), markAsked: vi.fn(), register: vi.fn(async () => true), shouldAsk: vi.fn(() => false) }));
vi.mock("./scanner", () => ({
  Scanner: ({ onCode, onCancel, message }: { onCode: (text: string) => void; onCancel: () => void; message: string | null }) => (
    <div>
      <p>scanner:{message ?? ""}</p>
      <button onClick={() => onCode("garbage")}>bad code</button>
      <button onClick={() => onCode(`https://phone.example/m/#p=${ticketHash()}`)}>good code</button>
      <button onClick={onCancel}>cancel scan</button>
    </div>
  ),
}));
vi.mock("@/App", () => ({ default: () => <div>the app</div>, expectProfile: vi.fn() }));
vi.mock("@/lib/api/core", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/api/core")>();
  return { ...real, connectRemote: (remote: never) => (desk.remote = remote) };
});

const push = await import("./push");
const bridge = await import("./bridge");
const { RemoteError } = await import("./link");
const { MIN_CONNECTING_MS, Phone, REDIAL_MS } = await import("./phone");

const PROFILE = "a".repeat(32);

function ticket(extra: Record<string, unknown> = {}) {
  return { v: 1, p: "x", n: "Deniz", k: PEER, c: "uEiA", o: 4100, i: ["10.0.0.2"], t: "tok", m: "local", ...extra };
}

function ticketHash(extra: Record<string, unknown> = {}) {
  return btoa(JSON.stringify(ticket(extra))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function hello(extra: Record<string, unknown> = {}) {
  return { desktop: __APP_VERSION__, profile: PROFILE, name: "Deniz", language: "en", locked: false, keychain: true, mode: "local", port: 4100, ips: ["10.0.0.3"], vapid: "AQID", ...extra };
}

function saved(extra: Record<string, unknown> = {}) {
  const pairing = { profile: PROFILE, name: "Deniz", peer: PEER, certhash: "uEiA", port: 4100, ips: ["10.0.0.2"], mode: "local", keychain: true, ...extra };
  localStorage.setItem("blackshard.mobile.pairing", JSON.stringify(pairing));
  return pairing;
}

const P = () => t.mobile.phone;

beforeEach(() => {
  setDeviceLanguage("en");
  localStorage.clear();
  sessionStorage.clear();
  desk.links = [];
  desk.hello = async () => hello();
  desk.pair = async () => hello();
  desk.unlock = async () => hello();
  desk.accounts = async () => [];
  desk.join = async () => ({ peer: PEER, certhash: "uEiB", hello: hello({ profile: "b".repeat(32), name: "Ayşe" }) });
  desk.connect = null;
  desk.call = null;
  window.location.hash = "";
  vi.mocked(push.shouldAsk).mockReturnValue(false);
  Object.defineProperty(navigator, "standalone", { value: undefined, configurable: true });
  window.matchMedia = vi.fn(() => ({ matches: false })) as never;
});

afterEach(() => vi.useRealTimers());

describe("the phone", () => {
  test("a first visit welcomes, refuses a code that is not a ticket and pairs with a good one", async () => {
    const user = userEvent.setup();
    render(<Phone />);
    await user.click(await screen.findByRole("button", { name: P().scan }));
    await user.click(screen.getByRole("button", { name: "bad code" }));
    expect(screen.getByText(`scanner:${P().notTicket}`)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "cancel scan" }));
    expect(screen.getByText(P().welcomeTitle)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: P().scan }));
    await user.click(screen.getByRole("button", { name: "good code" }));
    expect(await screen.findByText("the app")).toBeInTheDocument();
    const stored = JSON.parse(localStorage.getItem("blackshard.mobile.pairing")!);
    expect(stored).toMatchObject({ profile: PROFILE, peer: PEER, ips: ["10.0.0.2", "10.0.0.3"] });
    expect(push.register).toHaveBeenCalled();
  });

  test("a ticket in the link pairs straight away; a refused pairing goes back to scanning", async () => {
    window.location.hash = `#p=${ticketHash()}`;
    desk.pair = async () => {
      throw new RemoteError("pairing", "This code was already used.");
    };
    render(<Phone />);
    expect(await screen.findByText("scanner:This code was already used.")).toBeInTheDocument();
  });

  test("a pairing that can't reach the desktop can be tried again with the same ticket", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    window.location.hash = `#p=${ticketHash({ m: "managed", x: "https://collective.example" })}`;
    let attempts = 0;
    desk.pair = async () => {
      attempts += 1;
      if (attempts === 1) throw new RemoteError("unreachable", "");
      return hello();
    };
    const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ availability: "balance" }) }));
    vi.stubGlobal("fetch", fetch);
    render(<Phone />);
    await act(async () => vi.advanceTimersByTimeAsync(1500));
    expect(await screen.findByText(P().unreachableTitle)).toBeInTheDocument();
    expect(await screen.findByText(P().managedBalance)).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledWith(`https://collective.example/v1/mobile/${PEER}`, expect.anything());
    await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(screen.getByRole("button", { name: P().retry }));
    expect(await screen.findByText("the app")).toBeInTheDocument();
    expect(attempts).toBe(2);
  });

  test("a locked profile asks for its password and shows the desktop's refusal", async () => {
    saved();
    desk.hello = async () => hello({ locked: true });
    desk.unlock = async (password) => {
      if (password === "wrong") throw new RemoteError("password", "Wrong password.");
      if (password === "offline") throw new RemoteError("unreachable", "");
      return hello();
    };
    const user = userEvent.setup();
    render(<Phone />);
    expect(await screen.findByText(P().lockedTitle("Deniz"))).toBeInTheDocument();
    const unlock = screen.getByRole("button", { name: P().unlock });
    expect(unlock).toBeDisabled();
    await user.type(screen.getByLabelText(P().password), "wrong");
    await user.click(unlock);
    expect(await screen.findByRole("alert")).toHaveTextContent("Wrong password.");
    await user.clear(screen.getByLabelText(P().password));
    await user.type(screen.getByLabelText(P().password), "offline");
    await user.click(screen.getByRole("button", { name: P().unlock }));
    expect(await screen.findByRole("alert")).toHaveTextContent(P().sendUnreachable);
    await user.clear(screen.getByLabelText(P().password));
    await user.type(screen.getByLabelText(P().password), "right");
    await user.click(screen.getByRole("button", { name: P().unlock }));
    expect(await screen.findByText("the app")).toBeInTheDocument();
  });

  test("a newer desktop updates the phone first, once per desktop version", async () => {
    saved();
    const update = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "serviceWorker", { value: { getRegistration: async () => ({ update }) }, configurable: true });
    desk.hello = async () => hello({ desktop: "99.0.0" });
    render(<Phone />);
    expect(await screen.findByText("the app")).toBeInTheDocument();
    expect(update).toHaveBeenCalled();
    expect(bridge.reloadWhenIdle).toHaveBeenCalled();
    expect(sessionStorage.getItem("blackshard.mobile.updated")).toBe("99.0.0");
    delete (navigator as { serviceWorker?: unknown }).serviceWorker;
  });

  test("the notification question comes once after connecting", async () => {
    saved();
    vi.mocked(push.shouldAsk).mockReturnValue(true);
    const user = userEvent.setup();
    const { unmount } = render(<Phone />);
    await user.click(await screen.findByRole("button", { name: P().notifyAllow }));
    expect(push.allow).toHaveBeenCalledWith(expect.anything(), "AQID");
    expect(screen.getByText("the app")).toBeInTheDocument();
    unmount();
    render(<Phone />);
    await user.click(await screen.findByRole("button", { name: P().notifyLater }));
    expect(push.markAsked).toHaveBeenCalled();
  });

  test("the notifications row on the Account page registers the phone with the computer's key", async () => {
    saved();
    vi.mocked(push.register).mockClear();
    render(<Phone />);
    expect(await screen.findByText("the app")).toBeInTheDocument();
    vi.mocked(push.register).mockClear();
    vi.mocked(push.register).mockResolvedValueOnce(true);
    const done = vi.fn();
    act(() => {
      window.dispatchEvent(new CustomEvent(PHONE_NOTIFY_EVENT, { detail: { done } }));
    });
    await waitFor(() => expect(done).toHaveBeenCalledWith(true));
    expect(push.register).toHaveBeenCalledWith(desk.links[desk.links.length - 1], "AQID");
  });

  test("an unpaired phone offers to scan again and switch to another saved profile", async () => {
    saved();
    localStorage.setItem("blackshard.mobile.pairings", JSON.stringify([{ profile: "c".repeat(32), name: "Ayşe", peer: PEER, certhash: "x", port: 1, ips: [], mode: "local", keychain: true }]));
    desk.hello = async () => {
      throw new RemoteError("unpaired", "");
    };
    let asked = 0;
    desk.accounts = async () => {
      asked += 1;
      if (asked === 1) throw new RemoteError("unpaired", "");
      return [{ profile: "c".repeat(32), name: "Ayşe", photo: null, paired: true, locked: false, current: true }];
    };
    const user = userEvent.setup();
    render(<Phone />);
    expect(await screen.findByText(P().unpairedTitle)).toBeInTheDocument();
    expect(localStorage.getItem("blackshard.mobile.pairing")).toBeNull();
    expect(JSON.parse(localStorage.getItem("blackshard.mobile.pairings")!).map((x: { profile: string }) => x.profile)).toEqual(["c".repeat(32)]);
    await user.click(screen.getByRole("button", { name: P().switchAccount }));
    expect(await screen.findByText("Ayşe")).toBeInTheDocument();
    expect(screen.getByText(P().accountOpen)).toBeInTheDocument();
  });

  test("switching profiles lists them, joins one with its password and falls back to saved ones offline", async () => {
    saved();
    const user = userEvent.setup();
    desk.accounts = async () => [
      { profile: PROFILE, name: "Deniz", photo: null, paired: true, locked: false, current: true },
      { profile: "b".repeat(32), name: "Ayşe", photo: "data:image/png;base64,AA", paired: false, locked: true, current: false },
    ];
    desk.join = async (_profile, password) => {
      if (password === "nope") throw new Error("x");
      return { peer: PEER, certhash: "uEiB", hello: hello({ profile: "b".repeat(32), name: "Ayşe" }) };
    };
    render(<Phone />);
    await screen.findByText("the app");
    act(() => void window.dispatchEvent(new Event(PHONE_SWITCH_EVENT)));
    expect(await screen.findByText(P().accountHere)).toBeInTheDocument();
    await user.click(screen.getByText(P().accountAdd));
    expect(screen.getByText(P().joinTitle("Ayşe"))).toBeInTheDocument();
    await user.type(screen.getByLabelText(P().password), "nope");
    await user.click(screen.getByRole("button", { name: P().join }));
    expect(await screen.findByRole("alert")).toHaveTextContent(P().joinFailed);
    await user.clear(screen.getByLabelText(P().password));
    await user.type(screen.getByLabelText(P().password), "ok");
    await user.click(screen.getByRole("button", { name: P().join }));
    await screen.findByText("the app");
    expect(JSON.parse(localStorage.getItem("blackshard.mobile.pairing")!).profile).toBe("b".repeat(32));

    desk.accounts = async () => {
      throw new RemoteError("unreachable", "");
    };
    act(() => void window.dispatchEvent(new Event(PHONE_SWITCH_EVENT)));
    expect(await screen.findByText(P().accountsOffline)).toBeInTheDocument();
    expect(screen.getAllByText(P().accountLocked).length).toBe(2);
    await user.click(screen.getByRole("button", { name: P().accountsBack }));
    await screen.findByText("the app");
  });

  test("signing out on the desktop reconnects, a lost link redials and a locked call locks the phone", async () => {
    saved({ keychain: false });
    render(<Phone />);
    await screen.findByText("the app");
    desk.hello = async () => hello({ locked: true });
    act(() => void window.dispatchEvent(new Event(PHONE_SIGNED_OUT_EVENT)));
    expect(await screen.findByText(P().lockedTitle("Deniz"))).toBeInTheDocument();
    desk.call = async () => {
      throw new RemoteError("unpaired", "");
    };
    await expect(desk.remote!.call("x")).rejects.toBeInstanceOf(RemoteError);
    expect(await screen.findByText(P().unpairedTitle)).toBeInTheDocument();
  });

  test("a dropped connection that can't be redialled shows the unreachable screen", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    saved({ keychain: false });
    desk.hello = async () => hello({ keychain: false });
    render(<Phone />);
    await screen.findByText("the app");
    const link = desk.links.at(-1)!;
    await waitFor(() => expect(link.status.length).toBeGreaterThan(0));
    desk.connect = async () => {
      throw new RemoteError("unreachable", "");
    };
    act(() => link.status.forEach((listener) => listener(false)));
    await act(() => vi.advanceTimersByTimeAsync(REDIAL_MS));
    await act(() => vi.advanceTimersByTimeAsync(MIN_CONNECTING_MS));
    expect(screen.getByText(P().unreachableTitle)).toBeInTheDocument();
    expect(screen.getByText(P().unlockOnDesktop)).toBeInTheDocument();
    await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(screen.getByRole("button", { name: P().rescan }));
    expect(screen.getByText(`scanner:${P().rescanHint}`)).toBeInTheDocument();
  });

  test("on an iPhone outside the home screen it asks to be added first, in Turkish too", async () => {
    setDeviceLanguage("tr");
    Object.defineProperty(navigator, "standalone", { value: false, configurable: true });
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)");
    render(<Phone />);
    expect(await screen.findByText(t.mobile.phone.installTitle)).toBeInTheDocument();
    expect(t.mobile.phone.installTitle).not.toBe("Add to the home screen first");
    for (const step of t.mobile.phone.installSteps) expect(screen.getByText(step)).toBeInTheDocument();
  });
});
