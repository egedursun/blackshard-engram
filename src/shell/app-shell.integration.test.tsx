import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import type { Profile } from "@/lib/api";
import { OPEN_PAGE_EVENT, OPEN_PAGE_KEY } from "@/lib/open-page";
import { AppShell } from "@/shell/app-shell";
import { PROFILE_ID, fire, inLanguages, installBackend } from "@/test/backend";
import { commandCalls, onCommand } from "@/test/ipc";

const PAGE = `blackshard.page.${PROFILE_ID}`;
const profile: Profile = { id: PROFILE_ID, displayName: "Elif Aksoy", createdAt: 0, lastSignedInAt: 0, birthDate: "1992-03-14", passwordChangeRequired: false, language: "tr", gender: "female" } as Profile;

function renderShell() {
  return render(<AppShell profile={profile} onProfileChange={() => undefined} onSignedOut={() => undefined} />);
}

async function nav() {
  return screen.findByRole("navigation", { name: t.shell.navLabel });
}

function setPhone(phone: boolean) {
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query: string) => ({ matches: phone && query.includes("max-width: 767px"), media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false }) as MediaQueryList,
  );
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  setDeviceLanguage("tr");
  installBackend();
  localStorage.setItem(PAGE, JSON.stringify("automation"));
});

describe("app shell", () => {
  test(
    "shows a loader, then the navigation with the remembered page marked and named in the title",
    inLanguages(async () => {
      const view = renderShell();
      expect(screen.getByRole("status")).toHaveTextContent(t.common.loading);
      const bar = await nav();
      const current = within(bar).getByRole("button", { current: "page" });
      expect(current).toHaveTextContent(t.shell.nav.automation);
      await waitFor(() => expect(document.title).toBe(`${t.shell.nav.automation} · BlackShard`));
      view.unmount();
      expect(document.title).toBe("BlackShard");
    }),
  );

  test("choosing a page in the navigation opens it and remembers it", async () => {
    renderShell();
    const bar = await nav();
    await userEvent.click(within(bar).getByRole("button", { name: t.shell.nav.archive }));
    await waitFor(() => expect(within(bar).getByRole("button", { current: "page" })).toHaveTextContent(t.shell.nav.archive));
    expect(localStorage.getItem(PAGE)).toBe(JSON.stringify("archive"));
    await waitFor(() => expect(document.title).toBe(`${t.shell.nav.archive} · BlackShard`));
  });

  test("a failed load explains itself and loads again on retry", async () => {
    let fail = true;
    onCommand("list_answers", () => {
      if (fail) throw { code: "io", message: "Veritabanı kilitli." };
      return [];
    });
    renderShell();
    expect(await screen.findByText("Veritabanı kilitli.")).toBeInTheDocument();
    expect(screen.getByText(t.shell.loadFailedTitle)).toBeInTheDocument();
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: t.common.retry }));
    expect(await nav()).toBeInTheDocument();
  });

  test("a part that failed is reported only on the pages that use it and can be retried", async () => {
    let fail = true;
    onCommand("people_all", () => {
      if (fail) throw { code: "io", message: "Kişiler okunamadı." };
      return [];
    });
    localStorage.setItem(PAGE, JSON.stringify("chat"));
    renderShell();
    const bar = await nav();
    await waitFor(() => expect(commandCalls("people_all").length).toBeGreaterThan(0));
    expect(screen.queryByText(t.shell.partialFailed("Kişiler okunamadı."))).not.toBeInTheDocument();
    await userEvent.click(within(bar).getByRole("button", { name: new RegExp(`^${t.shell.nav.people} · `) }));
    expect(await screen.findByText(t.shell.partialFailed("Kişiler okunamadı."))).toBeInTheDocument();
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: t.common.retry }));
    await waitFor(() => expect(screen.queryByText(t.shell.partialFailed("Kişiler okunamadı."))).not.toBeInTheDocument());
  });

  test("another part of the app can open a page by event, and unknown pages are ignored", async () => {
    renderShell();
    const bar = await nav();
    act(() => {
      window.dispatchEvent(new CustomEvent(OPEN_PAGE_EVENT, { detail: "nowhere" }));
    });
    expect(within(bar).getByRole("button", { current: "page" })).toHaveTextContent(t.shell.nav.automation);
    act(() => {
      window.dispatchEvent(new CustomEvent(OPEN_PAGE_EVENT, { detail: "archive" }));
    });
    await waitFor(() => expect(within(bar).getByRole("button", { current: "page" })).toHaveTextContent(t.shell.nav.archive));
  });

  test("a page asked for before the shell mounted is opened once", async () => {
    sessionStorage.setItem(OPEN_PAGE_KEY, "archive");
    renderShell();
    const bar = await nav();
    expect(within(bar).getByRole("button", { current: "page" })).toHaveTextContent(t.shell.nav.archive);
    expect(sessionStorage.getItem(OPEN_PAGE_KEY)).toBeNull();
  });

  test("unread chats are counted on the chat item", async () => {
    onCommand("chat_unread_count", 3);
    renderShell();
    const bar = await nav();
    await waitFor(() => expect(within(bar).getByRole("button", { name: `${t.shell.nav.chat} · ${t.shell.chatUnread(3)}` })).toBeInTheDocument());
  });

  test("on a phone the side navigation gives way to the tab bar", async () => {
    setPhone(true);
    renderShell();
    await waitFor(() => expect(screen.queryByRole("status")).not.toBeInTheDocument());
    const bar = await nav();
    expect(bar).toHaveClass("md:hidden");
    expect(within(bar).getByRole("button", { name: new RegExp(t.shell.nav.chat) })).toBeInTheDocument();
    expect(document.querySelectorAll("nav")).toHaveLength(1);
  });

  test("on a phone the Engram sheet opens a page and closes", async () => {
    setPhone(true);
    renderShell();
    const bar = await nav();
    await userEvent.click(within(bar).getByRole("button", { name: new RegExp(t.shell.engram.label) }));
    const sheet = await screen.findByRole("dialog");
    await userEvent.click(within(sheet).getByRole("button", { name: new RegExp(t.shell.nav.memories) }));
    await waitFor(() => expect(localStorage.getItem(PAGE)).toBe(JSON.stringify("memories")));
    await waitFor(() => expect(document.title).toBe(`${t.shell.nav.memories} · BlackShard`));
  });

  test("in a short desktop window the Engram pages fold into one entry that opens them in a panel", async () => {
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query: string) => ({ matches: query.includes("max-height: 819px"), media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false }) as MediaQueryList,
    );
    renderShell();
    const bar = await nav();
    expect(within(bar).queryByRole("button", { name: new RegExp(t.shell.nav.memories) })).not.toBeInTheDocument();
    const entry = within(bar).getByRole("button", { name: new RegExp(`^${t.shell.engram.label} · `) });
    expect(entry).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(entry);
    const panel = await screen.findByRole("dialog");
    await userEvent.click(within(panel).getByRole("button", { name: new RegExp(t.shell.nav.memories) }));
    await waitFor(() => expect(localStorage.getItem(PAGE)).toBe(JSON.stringify("memories")));
    await waitFor(() => expect(within(bar).getByRole("button", { current: "page" })).toHaveAccessibleName(new RegExp(`^${t.shell.engram.label}`)));
  });

  test("the mark opens the guide and its title is just BlackShard", async () => {
    renderShell();
    const bar = await nav();
    await userEvent.click(within(bar).getByRole("button", { name: new RegExp(t.shell.whatIs) }));
    await waitFor(() => expect(localStorage.getItem(PAGE)).toBe(JSON.stringify("about")));
    await waitFor(() => expect(document.title).toBe("BlackShard"));
  });

  test("the Engram group opens the overview", async () => {
    renderShell();
    const bar = await nav();
    await userEvent.click(within(bar).getByRole("button", { name: t.shell.engram.label }));
    await waitFor(() => expect(within(bar).getByRole("button", { current: "page" })).toHaveAccessibleName(new RegExp(t.shell.nav.overview)));
  });

  test("an external change reloads the data", async () => {
    renderShell();
    await nav();
    const before = commandCalls("list_answers").length;
    await fire("data://external", null);
    await waitFor(() => expect(commandCalls("list_answers").length).toBeGreaterThan(before));
  });
});

