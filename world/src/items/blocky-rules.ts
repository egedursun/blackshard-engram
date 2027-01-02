export const FACET = { sides: 8, tube: 6, curve: 1, ball: 0.4142, tangent: 0.5858, smallTurn: 25, run: 3 };

export const ROUND_CLASSES = ["SphereGeometry", "TorusGeometry", "TorusKnotGeometry", "CapsuleGeometry"] as const;

export const RADIAL_ARGS: Record<string, { seg: number; arc?: number; fallback: number }> = {
  CylinderGeometry: { seg: 3, arc: 7, fallback: 32 },
  ConeGeometry: { seg: 2, arc: 6, fallback: 32 },
  CircleGeometry: { seg: 1, arc: 3, fallback: 32 },
  RingGeometry: { seg: 2, arc: 5, fallback: 32 },
  LatheGeometry: { seg: 1, arc: 3, fallback: 12 },
  TubeGeometry: { seg: 3, fallback: 8 },
};

export const POLY_CLASSES = ["IcosahedronGeometry", "OctahedronGeometry", "DodecahedronGeometry", "TetrahedronGeometry", "PolyhedronGeometry"] as const;

export const FACET_HOME = "src/items/facet.ts";

export type RoundAllow = { file: string; geometry: string; reason: string };

export const ROUND_ALLOW: RoundAllow[] = [
  { file: "src/items/pong/models.ts", geometry: "LatheGeometry", reason: "beer pong's red party cups, the beer in them, the rinse cups and the ping-pong ball are game pieces the owner plays with up close in the first-person pane and watches drunk from at the lips: cut to eight facets they read as octagonal tubs and a rock, so they are smooth turns (facet.ts turned), and nothing else on the table is" },
  { file: "src/scene/space.ts", geometry: "SphereGeometry", reason: "the star sky is a backdrop sphere 60 m out that only carries the star texture; the planet, its atmosphere and the moon are celestial bodies seen through the windows, not architecture or decor" },
];

// Geometries (by name prefix) built smooth through facet.ts `turned`, past the eight-facet cut, each with its reason;
// the file that builds them is in ROUND_ALLOW.
export const TURNED: { prefix: string; reason: string }[] = [{ prefix: "turn:pong.", reason: "beer pong's party cups, beer, rinse cups and ball (src/items/pong/models.ts)" }];

export const ROUND_SMALL_MAX = 0.35;

export type RoundPart = { part: string; reason: string; large?: boolean };

export const ROUND_SMALL: RoundPart[] = [
  { part: "bottle", reason: "a bottle is a turned vessel; it stays an eight-sided faceted turn" },
  { part: "glass", reason: "a drinking glass is a turned vessel held in the hand" },
  { part: "cup", reason: "a cup and its handle are a small turned vessel held in the hand" },
  { part: "ball", reason: "a ball has to read as a ball to be played with; it is the faceted ball" },
  { part: "plate", reason: "weight plates and dinner plates are discs by function; they stay small eight-sided discs" },
  { part: "planet", reason: "a planet model is a celestial body by meaning; the corridor model is the faceted ball", large: true },
  { part: "moon", reason: "a moon is a celestial body by meaning", large: true },
  { part: "orb", reason: "the library memory orbs are the brand's small glowing orbs, faceted" },
  { part: "globe", reason: "a small lamp globe or desk globe, faceted" },
  { part: "bowl", reason: "a small bowl is a turned vessel" },
  { part: "fruit", reason: "fruit is organic and small" },
  { part: "bulb", reason: "a light bulb is small and round by function" },
  { part: "lens", reason: "a lens is a small disc by function" },
  { part: "bubble", reason: "a bubble is a small effect" },
  { part: "handle", reason: "a handle is a small grip shaped for the hand" },
  { part: "elbow", reason: "a pneumatic pipe has to bend; the elbow is a faceted square-section bend" },
  { part: "headphones", reason: "a headphone band follows the head" },
  { part: "knob", reason: "a knob is a small grip for the hand" },
  { part: "bead", reason: "a bead is a small ornament" },
  { part: "drop", reason: "a drop is a small liquid effect" },
  { part: "pearl", reason: "a pearl is a small ornament" },
  { part: "fx", reason: "a small moving effect part, never architecture" },
  { part: "glow", reason: "a small light part, never architecture" },
];
