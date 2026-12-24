import { describe, expect, test } from "vitest";

import { ticketFrom } from "./link";
import fixture from "./ticket.fixture.txt?raw";

const [FIXTURE, LOCAL] = fixture.trim().split("\n");
const URL_PREFIX = "https://egedursun.github.io/blackshard-engram/m/";

describe("the pairing code", () => {
  test("the compact code the desktop writes reads back field by field", () => {
    expect(ticketFrom(`${URL_PREFIX}#${FIXTURE}`.slice(URL_PREFIX.length))).toEqual({
      v: 2,
      k: "12D3KooWBjWsBC6wBqeEMh8AWt23QrVF4v79hugxX7LV5cS44SRM",
      c: "uEiBSNtN0x2gfVR4GhMNaimz0zZVnTNL5kQx_7rcu1-zcyg",
      o: 60241,
      i: ["192.168.1.110", "fd00::1:2", "127.0.0.1"],
      t: "AAECAwQFBgcICQoLDA0ODw",
      m: "managed",
      r: ["/ip4/192.168.1.110/udp/4002/webrtc-direct/certhash/uEiClPMp1kK7vozeNc8tUWS3ZDoiQMoHLYuW-gdnaQ8pafQ/p2p/12D3KooWCJM2CgDuY2Uo28UqrAQAKNiSpVH4ej2kGbjGSupvQs5E"],
      s: ["stun:192.168.1.110:3478"],
      x: "https://collective.example.org",
      w: "self-cooked-drew-spears.trycloudflare.com",
    });
  });

  test("a local code carries no relay, STUN or Collective", () => {
    const local = ticketFrom(`#${LOCAL}`);
    expect(local).toMatchObject({ v: 2, m: "local", o: 60241, i: ["192.168.1.110", "fd00::1:2", "127.0.0.1"], w: "self-cooked-drew-spears.trycloudflare.com" });
    expect(local).not.toHaveProperty("r");
    expect(local).not.toHaveProperty("s");
    expect(local).not.toHaveProperty("x");
  });

  test("a damaged or foreign code is refused, not half read", () => {
    expect(ticketFrom(`#${FIXTURE.slice(0, -1)}`)).toBeNull();
    expect(ticketFrom(`#${FIXTURE}0`)).toBeNull();
    expect(ticketFrom(`#${FIXTURE.slice(0, 40)}`)).toBeNull();
    expect(ticketFrom("#2999")).toBeNull();
    expect(ticketFrom("#3123")).toBeNull();
    expect(ticketFrom("#2")).toBeNull();
    expect(ticketFrom("https://example.org/")).toBeNull();
  });

  test("a code from an older desktop still pairs", () => {
    const old = { v: 1, p: "p", n: "Deniz", k: "12D3KooWDpJ7As7BWAwRMfu1VU2WCqNjvq387JEYKDBj4kx6nXTN", c: "uEiAkH5a4DPGKUuOBjYw0CgwjvcJCJMD2K_1aluKR_tpevQ", o: 41000, i: ["10.0.0.2"], t: "tok", m: "local" };
    const hash = `#p=${Buffer.from(JSON.stringify(old)).toString("base64url")}`;
    expect(ticketFrom(hash)).toEqual(old);
  });
});
