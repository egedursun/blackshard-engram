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
  { file: "src/scene/space.ts", geometry: "SphereGeometry", reason: "the star sky is a backdrop sphere 60 m out that only carries the star texture; the planet, its atmosphere and the moon are celestial bodies seen through the windows, not architecture or decor" },
];
