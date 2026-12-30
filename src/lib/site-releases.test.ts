import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

type Release = { tag_name: string; draft?: boolean; prerelease?: boolean; assets?: { name: string }[] };
type Api = {
  TAG: RegExp;
  WORLD_TAG: RegExp;
  PER_PAGE: number;
  MAX_PAGES: number;
  isBlackShard(r: Release): boolean;
  isWorld(r: Release): boolean;
  first(list: Release[], accept?: (r: Release) => boolean): Release | null;
  latest(fetchPage: (page: number) => Promise<Release[]>, maxPages?: number, accept?: (r: Release) => boolean): Promise<Release | null>;
  latestWorld(fetchPage: (page: number) => Promise<Release[]>, maxPages?: number): Promise<Release | null>;
};

const root = join(__dirname, "..", "..");

function load(): Api {
  const source = readFileSync(join(root, "site", "assets", "releases.js"), "utf8");
  const module = { exports: {} as Api };
  new Function("module", source).call({}, module);
  return module.exports;
}

const world = (v: string): Release => ({ tag_name: `world-v${v}` });
const shard = (v: string, extra: Partial<Release> = {}): Release => ({ tag_name: `v${v}`, ...extra });

describe("the site's download buttons", () => {
  const releases = load();

  test("take only BlackShard's own published releases, never Engram World's", () => {
    expect(releases.isBlackShard(shard("1.4.0"))).toBe(true);
    expect(releases.isBlackShard(world("0.1.0"))).toBe(false);
    expect(releases.isBlackShard({ tag_name: "world-latest" })).toBe(false);
    expect(releases.isBlackShard(shard("1.5.0", { draft: true }))).toBe(false);
    expect(releases.isBlackShard(shard("1.5.0", { prerelease: true }))).toBe(false);
    expect(releases.isBlackShard({ tag_name: "version-2" })).toBe(false);
    expect(releases.first([world("0.2.0"), { tag_name: "world-latest", prerelease: true }, shard("1.4.0"), shard("1.3.0")])?.tag_name).toBe("v1.4.0");
    expect(releases.first([world("0.2.0")])).toBeNull();
  });

  test("page through the releases until a BlackShard release appears", async () => {
    const asked: number[] = [];
    const pages: Record<number, Release[]> = {
      1: Array.from({ length: releases.PER_PAGE }, (_, i) => world(`0.${i}.0`)),
      2: [world("0.0.1"), shard("1.2.0"), shard("1.1.0")],
    };
    const found = await releases.latest(async (page) => {
      asked.push(page);
      return pages[page] ?? [];
    });
    expect(found?.tag_name).toBe("v1.2.0");
    expect(asked).toEqual([1, 2]);
  });

  test("stop at a short page or the page limit when there is none", async () => {
    const short: number[] = [];
    expect(await releases.latest(async (page) => (short.push(page), [world("0.1.0")]))).toBeNull();
    expect(short).toEqual([1]);
    const full: number[] = [];
    const crowded = Array.from({ length: releases.PER_PAGE }, (_, i) => world(`0.${i}.0`));
    expect(await releases.latest(async (page) => (full.push(page), crowded))).toBeNull();
    expect(full).toEqual([1, 2, 3, 4, 5]);
    expect(await releases.latest(async () => null as unknown as Release[])).toBeNull();
  });

  test("the Engram World download takes only World's own published releases", () => {
    expect(releases.isWorld(world("0.1.0"))).toBe(true);
    expect(releases.isWorld(shard("1.4.0"))).toBe(false);
    expect(releases.isWorld({ tag_name: "world-latest" })).toBe(false);
    expect(releases.isWorld({ tag_name: "world-music", prerelease: true })).toBe(false);
    expect(releases.isWorld({ tag_name: "world-v0.2.0", draft: true })).toBe(false);
    expect(releases.isWorld({ tag_name: "world-v0.2.0", prerelease: true })).toBe(false);
    expect(releases.first([{ tag_name: "world-latest" }, shard("1.4.0"), world("0.2.0"), world("0.1.0")], releases.isWorld)?.tag_name).toBe("world-v0.2.0");
    expect(releases.first([shard("1.4.0"), { tag_name: "world-latest" }], releases.isWorld)).toBeNull();
  });

  test("find World's release across pages, and nothing while World has none", async () => {
    const pages: Record<number, Release[]> = {
      1: Array.from({ length: releases.PER_PAGE }, (_, i) => shard(`1.${i}.0`)),
      2: [{ tag_name: "world-latest" }, world("0.1.0"), shard("0.9.0")],
    };
    const asked: number[] = [];
    expect((await releases.latestWorld(async (page) => (asked.push(page), pages[page] ?? [])))?.tag_name).toBe("world-v0.1.0");
    expect(asked).toEqual([1, 2]);
    expect(await releases.latestWorld(async () => [shard("1.4.0"), { tag_name: "world-latest" }, { tag_name: "world-music", prerelease: true }])).toBeNull();
    expect(await releases.latest(async () => [world("0.1.0"), shard("1.4.0")])).toMatchObject({ tag_name: "v1.4.0" });
  });

  test("the World download stays hidden until a World release is found, with the source build shown instead", () => {
    const page = readFileSync(join(root, "scripts", "site", "page.mjs"), "utf8");
    expect(page).toMatch(/data-world-download hidden/);
    expect(page).toContain("world/README.md");
    expect(page).toContain("#installation");
    const script = readFileSync(join(root, "site", "assets", "site.js"), "utf8");
    expect(script).toContain("latestWorld(releasePage)");
    expect(script).toContain("worldDownload.hidden = false");
    expect(script).toContain("worldSource.hidden = true");
  });

  test("the pages load the picker before the site script and ask for full pages", () => {
    const page = readFileSync(join(root, "scripts", "site", "page.mjs"), "utf8");
    const picker = page.indexOf('src="../assets/releases.js"');
    const site = page.indexOf('src="../assets/site.js"');
    expect(picker).toBeGreaterThan(-1);
    expect(picker).toBeLessThan(site);
    const script = readFileSync(join(root, "site", "assets", "site.js"), "utf8");
    expect(script).toContain("BlackShardReleases");
    expect(script).not.toContain("per_page=10\"");
    expect(script).toContain('"&page=" + page');
  });
});
