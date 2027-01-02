import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import type { CollectiveNotices } from "@/lib/api";
import { announcementKind, ServerNotices } from "./server-notices";

const DAY = 86_400_000;
const KEY = "blackshard.collective.announcements.dismissed";
const N = () => t.collective.notices;
const user = userEvent.setup({ delay: null });

type Announcement = CollectiveNotices["announcements"][number];

function ann(id: number, tr: string, en: string, body: string, patch: Partial<Announcement> = {}): Announcement {
  return { id, title: { tr, en }, body: { tr: body, en: body }, starts_at: Date.now() - 5 * DAY, ends_at: null, ...patch };
}

const MAINTENANCE = ann(1, "Planlı bakım", "Planned maintenance", "Cumartesi 03:00–04:00 arasında kısa bir bakım yapılacak.");
const PRICE = ann(2, "Endeks ve trafik fiyatları değişiyor", "Index and traffic prices change", "Mevcut kopyalar için yeni fiyat 30 gün sonra geçerli.");
const SECURITY = ann(3, "Duyuru: güvenlik", "Notice: security", "Kurtarma e-postanı güncel tut.");

function notices(...announcements: Announcement[]): CollectiveNotices {
  return { maintenance: null, announcements, supportAddress: null };
}

function media(matching: string[]) {
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query: string) => ({ matches: matching.includes(query), media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false }) as MediaQueryList,
  );
}

function group() {
  return screen.getByRole("region", { name: N().announcements });
}

beforeEach(() => {
  setDeviceLanguage("tr");
  localStorage.clear();
});

afterEach(() => {
  localStorage.clear();
});

describe("announcement kinds", () => {
  test("maintenance, price, security and general read from the title first, then the body", () => {
    expect(announcementKind(MAINTENANCE)).toBe("maintenance");
    expect(announcementKind(PRICE)).toBe("pricing");
    expect(announcementKind(SECURITY)).toBe("security");
    expect(announcementKind(ann(4, "Yeni arama sayfası", "A new search page", "Sonuçlar sayfa sayfa gelir."))).toBe("general");
    expect(announcementKind(ann(5, "Bilgilendirme", "Heads up", "Outage expected on Sunday."))).toBe("maintenance");
    expect(announcementKind(ann(6, "GÜVENLİK UYARISI", "SECURITY", "x"))).toBe("security");
  });
});

describe("the announcements group", () => {
  for (const lang of ["tr", "en"] as const) {
    test(`three announcements sit in one group with a count, two shown and a quiet toggle for the rest (${lang})`, async () => {
      setDeviceLanguage(lang);
      render(<ServerNotices notices={notices(MAINTENANCE, PRICE, SECURITY)} />);
      const box = group();
      expect(within(box).getByRole("heading", { level: 2, name: N().announcements })).toBeInTheDocument();
      expect(within(box).getByText("3")).toBeInTheDocument();
      expect(within(box).getAllByRole("listitem")).toHaveLength(2);
      expect(within(box).getByText(N().kinds.maintenance)).toBeInTheDocument();
      expect(within(box).getByText(N().kinds.pricing)).toBeInTheDocument();
      expect(within(box).queryByText(N().kinds.security)).not.toBeInTheDocument();

      await user.click(within(box).getByRole("button", { name: N().more(1) }));
      expect(within(box).getAllByRole("listitem")).toHaveLength(3);
      expect(within(box).getByText(N().kinds.security)).toBeInTheDocument();
      await user.click(within(box).getByRole("button", { name: N().fewer }));
      expect(within(box).getAllByRole("listitem")).toHaveLength(2);
    });
  }

  test("one or two announcements show no toggle and no old full-width hide row", () => {
    render(<ServerNotices notices={notices(SECURITY)} />);
    const box = group();
    expect(within(box).getAllByRole("listitem")).toHaveLength(1);
    expect(within(box).queryByRole("button", { name: /duyuru daha/ })).not.toBeInTheDocument();
    expect(within(box).queryByText(N().dismiss)).not.toBeInTheDocument();
    expect(within(box).getByRole("button", { name: N().dismissOne("Duyuru: güvenlik") })).toBeInTheDocument();
  });

  test("the meta line says when it takes effect, until when it runs and whether it is new", () => {
    const soon = ann(7, "Fiyat değişikliği", "Price change", "x", { starts_at: Date.now() + 30 * DAY - 60_000 });
    const fresh = ann(8, "Planlı bakım", "Planned maintenance", "y", { starts_at: Date.now() - 3_600_000, ends_at: Date.now() + 2 * DAY });
    render(<ServerNotices notices={notices(soon, fresh)} />);
    const box = group();
    expect(within(box).getByText(N().startsIn(30))).toBeInTheDocument();
    expect(within(box).getAllByText(N().fresh)).toHaveLength(1);
    expect(within(box).getByText(/tarihine kadar$/)).toBeInTheDocument();
    expect(box.querySelectorAll("time")).toHaveLength(1);
  });

  test("nothing renders when there are no announcements or all are dismissed", () => {
    localStorage.setItem(KEY, JSON.stringify([1]));
    const { container, rerender } = render(<ServerNotices notices={notices(MAINTENANCE)} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<ServerNotices notices={notices()} />);
    expect(container).toBeEmptyDOMElement();
  });

  test("the maintenance state card still shows above the group", () => {
    render(<ServerNotices notices={{ ...notices(PRICE), maintenance: { message: { tr: "", en: "" }, until: null } }} />);
    expect(screen.getByText(N().maintenanceTitle)).toBeInTheDocument();
    expect(group()).toBeInTheDocument();
  });
});

describe("dismissing", () => {
  test("the × collapses the row, then removes it, remembers it and keeps the rest", async () => {
    render(<ServerNotices notices={notices(MAINTENANCE, PRICE, SECURITY)} />);
    const box = group();
    await user.click(within(box).getByRole("button", { name: N().dismissOne("Planlı bakım") }));
    const leaving = box.querySelector('[data-announcement="1"]')!;
    expect(leaving).toHaveAttribute("aria-hidden", "true");
    expect(leaving.className).toContain("grid-rows-[0fr]");
    await waitFor(() => expect(box.querySelector('[data-announcement="1"]')).toBeNull());
    expect(JSON.parse(localStorage.getItem(KEY) ?? "[]")).toEqual([1]);
    expect(within(box).getAllByRole("listitem")).toHaveLength(2);
    expect(within(box).getByText("2")).toBeInTheDocument();
    expect(within(box).queryByRole("button", { name: /duyuru daha/ })).not.toBeInTheDocument();
  });

  test("with reduced motion it goes at once, and the keyboard focus moves to the next ×", async () => {
    media(["(prefers-reduced-motion: reduce)"]);
    render(<ServerNotices notices={notices(MAINTENANCE, PRICE, SECURITY)} />);
    const box = group();
    const first = within(box).getByRole("button", { name: N().dismissOne("Planlı bakım") });
    first.focus();
    await user.keyboard("{Enter}");
    expect(box.querySelector('[data-announcement="1"]')).toBeNull();
    await waitFor(() => expect(within(box).getByRole("button", { name: N().dismissOne("Endeks ve trafik fiyatları değişiyor") })).toHaveFocus());
    await user.keyboard(" ");
    await waitFor(() => expect(within(box).getByRole("button", { name: N().dismissOne("Duyuru: güvenlik") })).toHaveFocus());
    expect(JSON.parse(localStorage.getItem(KEY) ?? "[]")).toEqual([1, 2]);
  });

  test("the × shows its tooltip on hover or keyboard focus", async () => {
    media(["(hover: hover)"]);
    render(<ServerNotices notices={notices(SECURITY)} />);
    await user.tab();
    expect(screen.getByRole("button", { name: N().dismissOne("Duyuru: güvenlik") })).toHaveFocus();
    expect(screen.getByRole("tooltip")).toHaveTextContent(N().dismiss);
  });
});

describe("long text", () => {
  test("a body longer than two lines is clamped with a read-more toggle", async () => {
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(function (this: HTMLElement) {
      return this.tagName === "P" && this.className.includes("line-clamp-2") ? 80 : 40;
    });
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(40);
    render(<ServerNotices notices={notices(PRICE)} />);
    const body = screen.getByText(/Mevcut kopyalar/);
    expect(body.className).toContain("line-clamp-2");
    const more = screen.getByRole("button", { name: N().readMore });
    expect(more).toHaveAttribute("aria-expanded", "false");
    await user.click(more);
    expect(body.className).not.toContain("line-clamp-2");
    expect(screen.getByRole("button", { name: N().readLess })).toHaveAttribute("aria-expanded", "true");
  });
});
