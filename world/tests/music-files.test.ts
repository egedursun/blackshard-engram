import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";

import { byteRange, LAZY, musicMiddleware, musicPath, sfxMiddleware, sfxPath, startupProblems } from "../vite.config";

type Answer = { status: number; headers: Record<string, string>; body: Buffer };

function ask(handler: ReturnType<typeof musicMiddleware | typeof sfxMiddleware>, url: string, range?: string, method = "GET"): Promise<Answer | "next"> {
  return new Promise((done) => {
    const chunks: Buffer[] = [];
    const headers: Record<string, string> = {};
    const res = new PassThrough() as unknown as PassThrough & { statusCode: number; setHeader: (k: string, v: string) => void };
    res.statusCode = 200;
    res.setHeader = (k, v) => {
      headers[k.toLowerCase()] = v;
    };
    res.on("data", (c: Buffer) => chunks.push(c));
    res.on("finish", () => done({ status: res.statusCode, headers, body: Buffer.concat(chunks) }));
    const req = { url, method, headers: range ? { range } : {} };
    handler(req as never, res as never, () => done("next"));
  });
}

describe("music files in development", () => {
  const dir = mkdtempSync(join(tmpdir(), "music-"));
  const bytes = Buffer.from(Array.from({ length: 4096 }, (_, i) => i % 256));
  writeFileSync(join(dir, "jazz-a-track.opus"), bytes);
  mkdirSync(join(dir, "sub"));
  writeFileSync(join(dir, "sub", "x.opus"), "x");

  it("serves a listed file whole and in byte ranges, the way the desktop app does", async () => {
    const handler = musicMiddleware(dir);
    const whole = (await ask(handler, "/music/jazz-a-track.opus")) as Answer;
    expect(whole.status).toBe(200);
    expect(whole.body.equals(bytes)).toBe(true);
    expect(whole.headers["content-type"]).toBe("audio/ogg");
    expect(whole.headers["accept-ranges"]).toBe("bytes");
    const part = (await ask(handler, "/music/jazz-a-track.opus", "bytes=100-199")) as Answer;
    expect([part.status, part.headers["content-range"]]).toEqual([206, "bytes 100-199/4096"]);
    expect(part.body.equals(bytes.subarray(100, 200))).toBe(true);
    const tail = (await ask(handler, "/music/jazz-a-track.opus", "bytes=-16")) as Answer;
    expect(tail.body.equals(bytes.subarray(4080))).toBe(true);
    const past = (await ask(handler, "/music/jazz-a-track.opus", "bytes=5000-")) as Answer;
    expect([past.status, past.headers["content-range"]]).toEqual([416, "bytes */4096"]);
    expect(await ask(handler, "/assets/main.js")).toBe("next");
  });

  it("answers nothing outside the music folder", async () => {
    const handler = musicMiddleware(dir);
    for (const url of ["/music/../vite.config.ts", "/music/%2e%2e/x.opus", "/music/sub/x.opus", "/music/Jazz.opus", "/music/jazz-a-track.mp3", "/music/missing.opus", "/music/"]) {
      expect(((await ask(handler, url)) as Answer).status, url).toBe(404);
      expect(musicPath(url, dir), url).toBeNull();
    }
    expect(((await ask(handler, "/music/jazz-a-track.opus", undefined, "POST")) as Answer).status).toBe(404);
    expect(byteRange(undefined, 10)).toBeNull();
    expect(byteRange("bytes=2-", 10)).toEqual([2, 9]);
    expect(byteRange("bytes=8-100", 10)).toEqual([8, 9]);
    expect(byteRange("bytes=0-1,4-5", 10)).toBe("bad");
    expect(byteRange("bytes=-0", 10)).toBe("bad");
  });

  it("serves the sound effects from their own folder the same way, and nothing else under that route", async () => {
    const sfx = mkdtempSync(join(tmpdir(), "sfx-"));
    const click = Buffer.from(Array.from({ length: 512 }, (_, i) => 255 - (i % 256)));
    writeFileSync(join(sfx, "door-open.opus"), click);
    const handler = sfxMiddleware(sfx);
    const whole = (await ask(handler, "/sfx/door-open.opus")) as Answer;
    expect([whole.status, whole.headers["content-type"]]).toEqual([200, "audio/ogg"]);
    expect(whole.body.equals(click)).toBe(true);
    const part = (await ask(handler, "/sfx/door-open.opus", "bytes=0-9")) as Answer;
    expect([part.status, part.headers["content-range"]]).toEqual([206, "bytes 0-9/512"]);
    expect(await ask(handler, "/music/jazz-a-track.opus")).toBe("next");
    for (const url of ["/sfx/jazz-a-track.opus", "/sfx/../vite.config.ts", "/sfx/Door.opus", "/sfx/"]) {
      expect(((await ask(handler, url)) as Answer).status, url).toBe(404);
      expect(sfxPath(url, sfx), url).toBeNull();
    }
    expect(LAZY.some((r) => r.test("/w/src/sfx/director.ts"))).toBe(true);
  });

  it("keeps the music catalogue out of the JavaScript the screen loads at startup", () => {
    expect(LAZY.some((r) => r.test("/w/src/music/catalogue.ts"))).toBe(true);
    const chunk = (fileName: string, moduleIds: string[], isEntry = false) => ({ type: "chunk", fileName, code: "x", imports: [], isEntry, moduleIds });
    expect(startupProblems({ main: chunk("main.js", ["/w/src/main.ts", "/w/src/music/catalogue.ts"], true) })).toEqual(["main.js loads /w/src/music/catalogue.ts at startup, which must load later"]);
    expect(startupProblems({ main: chunk("main.js", ["/w/src/main.ts"], true), late: chunk("music.js", ["/w/src/music/catalogue.ts"]) })).toEqual([]);
  });
});
