import * as THREE from "three";
import { afterEach, describe, expect, it } from "vitest";
import { BODIES, OUTFITS, SERVED, lookFor, outfitOf, serveLooks, servedLook, type BodyType, type Outfit } from "../src/character/outfit";
import { buildRig } from "../src/character/rig";
import { characterStore } from "../src/settings/character";
import type { BodyLooks } from "../src/protocol";
import wardrobe from "../src/protocol/wardrobe.json";

const BEFORE: Record<BodyType, Outfit> = {
  male: {
    hair: { style: "short", color: "#3b2a24" },
    top: { color: "#3d5a94", light: "#4a6aa8", joint: "#33497c", panel: true, inner: null, cropped: false },
    bottom: { color: "#28324f" },
    shoes: { color: "#2b2f37", sole: "#eef1f5" },
    accents: { color: "#ff8a5c" },
    skin: { color: "#f1c6a4", shade: "#e2b08e" },
    face: { eye: "#1d2029", white: "#ffffff", mouth: "#b8574a", lashes: false, brows: "straight" },
  },
  female: {
    hair: { style: "long", color: "#5b3626" },
    top: { color: "#1f6168", light: "#2a737b", joint: "#1a535a", panel: false, inner: "#efe6d8", cropped: false },
    bottom: { color: "#3b3350" },
    shoes: { color: "#6a4a3e", sole: "#eef1f5" },
    accents: { color: "#ff8a5c" },
    skin: { color: "#eec09a", shade: "#ddaa84" },
    face: { eye: "#1d2029", white: "#ffffff", mouth: "#c4645c", lashes: true, brows: "soft" },
  },
};

function colours(body: BodyType, outfit?: Outfit): string[] {
  const rig = buildRig(outfit ? { body, outfit } : lookFor(body));
  const out: string[] = [];
  rig.root.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if ((o as THREE.Mesh).isMesh && m?.color) out.push(`${o.name}:${m.color.getHexString()}:${m.emissive?.getHexString() ?? ""}`);
  });
  return out;
}

afterEach(() => {
  serveLooks(null);
});

describe("the look comes from the server", () => {
  it("draws today's two looks exactly as the hard-coded outfits did", () => {
    expect(OUTFITS).toEqual(BEFORE);
    for (const body of BODIES) {
      expect(lookFor(body).outfit).toEqual(BEFORE[body]);
      expect(outfitOf(servedLook(body), body)).toEqual(BEFORE[body]);
      expect(colours(body)).toEqual(colours(body, BEFORE[body]));
    }
  });

  it("names today's pieces from the catalog and keeps their exact tones", () => {
    expect(SERVED.male.outer?.piece).toBe("jacket");
    expect(SERVED.male.top).toBeNull();
    expect(SERVED.female.top?.piece).toBe("tshirt");
    expect(SERVED.female.outer?.colour).toBe("green");
    expect(SERVED.male.outer?.tone?.main).toBe("#3d5a94");
    expect(SERVED.female.build).toBe("medium");
    expect(wardrobe.colours.map((c) => c.tr)).toEqual(["siyah", "beyaz", "gri", "lacivert", "mavi", "yeşil", "kırmızı", "turuncu", "sarı", "pembe", "mor", "kahverengi"]);
    expect(wardrobe.builds.map((b) => [b.tr, b.modelled])).toEqual([["ince", false], ["orta", true], ["iri", false]]);
  });

  it("draws a look the server sends, with catalog tones for a newly chosen colour", () => {
    const red = { ...SERVED.male, outer: { piece: "jacket", colour: "red", pattern: "plain", tone: null } };
    const looks: BodyLooks = { male: red, female: red };
    expect(serveLooks(looks)).toBe(true);
    expect(serveLooks(looks)).toBe(false);
    const drawn = lookFor("male").outfit;
    expect(drawn.top.color).toBe("#c23b3b");
    expect(drawn.top.light).not.toBe(drawn.top.color);
    expect(drawn.top.joint).not.toBe(drawn.top.color);
    expect(lookFor("female").outfit.top.color).toBe("#c23b3b");
    expect(lookFor("female").outfit.face.lashes).toBe(true);
    serveLooks(null);
    expect(lookFor("male").outfit).toEqual(BEFORE.male);
  });

  it("tells the character's listeners when the served look changes and not when it stays", () => {
    const store = characterStore({ body: "female" });
    const seen: BodyType[] = [];
    store.subscribe((b) => seen.push(b));
    store.serve(SERVED);
    expect(seen).toEqual([]);
    store.serve({ male: SERVED.male, female: { ...SERVED.female, hair: { ...SERVED.female.hair, style: "bob" } } });
    expect(seen).toEqual(["female"]);
    expect(lookFor("female").outfit.hair.style).toBe("bob");
  });
});
