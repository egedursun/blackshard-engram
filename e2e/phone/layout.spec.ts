import { expect, test, type Page } from "@playwright/test";

const WIDTHS = [320, 360, 390, 430];
const LANGS = ["tr", "en"] as const;
const PAGES = ["overview", "chat", "automation", "archive", "collective", "questions", "memories", "experiences", "people", "writings", "gallery", "voice", "face", "body", "dna", "account", "about"];
const HEIGHT = 780;
const SETTLE_MS = 400;
const UNREACHABLE = { tr: "Kodu yeniden okut", en: "Scan the code again" } as const;
const AFTER_CLONE = { tr: "Klondan sonra", en: "After the clone" } as const;
const QUESTION = { tr: "Soru 1", en: "Question 1" } as const;

const app = (page: string, lang: string) => `/?remote&user&page=${page}&lang=${lang}`;

const ticket = Buffer.from(
  JSON.stringify({
    v: 1,
    p: "p",
    n: "Deniz",
    k: "12D3KooWDpJ7As7BWAwRMfu1VU2WCqNjvq387JEYKDBj4kx6nXTN",
    c: "uEiAkH5a4DPGKUuOBjYw0CgwjvcJCJMD2K_1aluKR_tpevQ",
    o: 9,
    i: ["192.0.2.1"],
    t: "token",
    m: "local",
  }),
).toString("base64url");

const homeScreen = () => {
  Object.defineProperty(navigator, "standalone", {
    configurable: true,
    value: true,
  });
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 480;
  const stream = (canvas as HTMLCanvasElement & { captureStream(): MediaStream }).captureStream();
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia: async () => stream },
  });
};

function overflow() {
  const vw = document.documentElement.clientWidth;
  const label = (el: Element) => `${el.tagName.toLowerCase()}.${(el.getAttribute("class") ?? "").split(/\s+/).slice(0, 6).join(".")} "${(el.textContent ?? "").trim().slice(0, 30)}"`;
  const intended = (el: Element) => /(^|\s)(overflow-x-auto|overflow-x-scroll|overflow-auto|overflow-scroll)(\s|$)/.test(el.getAttribute("class") ?? "");
  const problems: string[] = [];
  if (document.documentElement.scrollWidth > vw) problems.push(`document scrollWidth ${document.documentElement.scrollWidth} > ${vw}`);
  for (const el of [document.body, ...document.querySelectorAll("body *")]) {
    const style = getComputedStyle(el);
    const scroller = el === document.body || style.overflowX === "auto" || style.overflowX === "scroll";
    if (scroller && el.scrollWidth > el.clientWidth + 1 && !intended(el)) problems.push(`pans sideways: ${label(el)} ${el.scrollWidth} > ${el.clientWidth}`);
    if (el.closest(".sr-only")) continue;
    const box = el.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) continue;
    let left = box.left;
    let right = box.right;
    let inside = false;
    for (let parent = el.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
      if (getComputedStyle(parent).overflowX === "visible") continue;
      if (intended(parent)) {
        inside = true;
        break;
      }
      const clip = parent.getBoundingClientRect();
      left = Math.max(left, clip.left);
      right = Math.min(right, clip.right);
    }
    if (!inside && right - left > 0 && (right > vw + 0.5 || left < -0.5)) problems.push(`past the edge: ${label(el)} [${Math.round(left)}, ${Math.round(right)}]`);
  }
  return problems;
}

async function check(page: Page, where: string, failures: string[]) {
  await page.waitForTimeout(SETTLE_MS);
  for (const problem of await page.evaluate(overflow)) failures.push(`${where}: ${problem}`);
}

for (const lang of LANGS) {
  test.describe(`in ${lang}`, () => {
    test.use({ locale: lang === "tr" ? "tr-TR" : "en-US" });
    for (const width of WIDTHS) {
      test(`${lang} at ${width}px: no phone screen pans sideways`, async ({ page }) => {
        test.setTimeout(180_000);
        await page.setViewportSize({ width, height: HEIGHT });
        const failures: string[] = [];
        for (const key of PAGES) {
          await page.goto(app(key, lang));
          await expect(page.locator("#main-content")).toBeVisible();
          await check(page, key, failures);
        }
        await page.goto(app("memories", lang));
      await page.getByRole("radio", { name: AFTER_CLONE[lang] }).click();
      await page.getByText("Ayşe").first().click();
      await check(page, "a memory from a chat, after the clone", failures);
      await page.goto(app("questions", lang));
      await page.locator("#main-content button").filter({ hasText: QUESTION[lang] }).first().click();
      await check(page, "an open question", failures);
      await page.goto(app("overview", lang));
        await page.locator("#main-content ~ nav li:nth-child(3) button").click();
        await expect(page.getByRole("dialog")).toBeVisible();
        await check(page, "engram sheet", failures);
        await page.keyboard.press("Escape");
        await page.locator("#main-content").locator("xpath=preceding-sibling::header").getByRole("button").last().click();
        await check(page, "account menu", failures);
        await page.goto(`/mobile.html?lang=${lang}`);
        await expect(page.locator("#root > *").first()).toBeVisible();
        await check(page, "phone first screen", failures);
        await page.addInitScript(homeScreen);
        await page.goto(`/mobile.html?lang=${lang}`);
        await page.locator("#root button").first().click();
        await expect(page.locator("video")).toBeAttached();
        await check(page, "phone scanner", failures);
        await page.goto(`/mobile.html?lang=${lang}&pair#p=${ticket}`);
        await check(page, "phone pairing", failures);
        await expect(page.getByRole("button", { name: UNREACHABLE[lang] })).toBeVisible({ timeout: 30_000 });
        await check(page, "phone unreachable", failures);
        expect(failures).toEqual([]);
      });
    }
  });
}

function edges() {
  const main = document.getElementById("main-content");
  const shell = main?.parentElement;
  const header = shell?.querySelector(":scope > header");
  const footer = shell?.querySelector(":scope > nav");
  const root = document.getElementById("root")!;
  return {
    header: header?.getBoundingClientRect().top ?? null,
    footer: footer?.getBoundingClientRect().top ?? null,
    scrollY: window.scrollY,
    scrollX: window.scrollX,
    room: document.documentElement.scrollHeight - document.documentElement.clientHeight,
    shellRoom: root.scrollHeight - root.clientHeight,
  };
}

function overscroll(to: number) {
  window.scrollTo(to, to);
  document.documentElement.scrollTop = to;
  document.body.scrollTop = to;
  for (const el of document.querySelectorAll("*")) {
    const style = getComputedStyle(el);
    if (style.overflowY === "auto" || style.overflowY === "scroll") el.scrollTop = to;
  }
}

function settings() {
  const scrollers = [...document.querySelectorAll("#main-content *")].filter((el) => {
    const style = getComputedStyle(el);
    return (style.overflowY === "auto" || style.overflowY === "scroll") && el.scrollHeight > el.clientHeight;
  });
  const value = (el: Element) => getComputedStyle(el).overscrollBehaviorY;
  return {
    html: value(document.documentElement),
    body: value(document.body),
    root: value(document.getElementById("root")!),
    scrollers: scrollers.map(value),
  };
}

test("the header and the tab bar never move when a screen is pulled past either end", async ({ page, browserName }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 390, height: HEIGHT });
  for (const key of PAGES) {
    await page.goto(app(key, "tr"));
    await expect(page.locator("#main-content")).toBeVisible();
    await page.waitForTimeout(SETTLE_MS);
    const start = await page.evaluate(edges);
    expect(start.header, key).not.toBeNull();
    expect(start.footer, key).not.toBeNull();
    expect(start.room, `${key}: the document itself never scrolls`).toBe(0);
    expect(start.shellRoom, `${key}: nothing escapes the screen's own scroller and stretches the shell`).toBe(0);
    const behavior = await page.evaluate(settings);
    expect({ html: behavior.html, body: behavior.body, root: behavior.root }, key).toEqual({ html: "none", body: "none", root: "none" });
    for (const value of behavior.scrollers) expect(value, `${key}: a scroller never stretches or hands its pull to the page`).toBe("none");
    for (const end of [1e6, -1e6]) {
      await page.evaluate(overscroll, end);
      if (browserName === "chromium") {
        await page.mouse.move(195, 400);
        for (let turn = 0; turn < 4; turn++) await page.mouse.wheel(0, end > 0 ? 2400 : -2400);
        const cdp = await page.context().newCDPSession(page);
        await cdp.send("Input.synthesizeScrollGesture", {
          x: 195,
          y: 400,
          yDistance: end > 0 ? -1600 : 1600,
          xDistance: 0,
          gestureSourceType: "touch",
          speed: 4000,
        });
        await cdp.send("Input.synthesizeScrollGesture", {
          x: 195,
          y: 400,
          xDistance: -600,
          yDistance: 0,
          gestureSourceType: "touch",
          speed: 4000,
        });
        await cdp.detach();
      }
      await page.waitForTimeout(SETTLE_MS);
      const after = await page.evaluate(edges);
      expect(after, `${key} pulled past the ${end > 0 ? "end" : "start"}`).toEqual(start);
    }
  }
});
