export type Box = [number, number, number, number];
export type P2 = [number, number];
export type Venue = { id: string; kind?: string; box: Box; size?: P2; gates?: { side: string; box: Box }[] };
export type ServiceRobot = { id: string; post: P2; pass: [number, number, number]; seats: { item: string; route: P2[]; table: P2 }[] };
export type KitchenEntry = {
  id: string;
  kitchen: { drinks: Box; cook: Box; island: Box; barista: P2; chef: P2; work: number; walk: number; west: number; east: number; pass: { y: number; top: number; spots: { robot: string; x: number }[] } };
};
export type TenderEntry = { id: string; bar: { station: string; shelf: Box; line: number; front: number; pass: [number, number, number]; stools: { item: string; x: number }[] } };
export type Recipe = {
  walls: ({ box: Box; kind: "building"; height: "full" | "cut"; side: string; venue: string; part?: "restoran" | "bar" } | { box: Box; kind: "verge"; side: string } | { box: Box; kind: "water"; side: string; venue: string })[];
  obstacles: { name: string; box: Box; face: "north" | "south" | "east" | "west" }[];
  items: { id: string; item: string; room: string; name?: string; box: Box; stand: P2; look: P2; pose: P2; pose_look: P2 }[];
  details: { name: string; box: Box }[];
  features: { kind: string; name: string; box: Box }[];
  lights: { at: P2; height: number; kind: "lamp" | "feature" }[];
  service: (ServiceRobot | KitchenEntry)[];
  sections: { id: string; box: Box; pending?: true }[];
};
export declare const KAFE: {
  section: Box;
  pending: { restoran: Box; bar: Box };
  street: Box;
  building: Box;
  wall: number;
  table: { half: number; chair: number; reach: number; side: number; serve: number };
  hall: { cols: number[]; rows: number[] };
  terrace: { cols: number[]; rows: number[] };
  counter: Box[];
  lanes: { aisle: number; front: number; door: number; step: number; join: number };
  pass: Box;
  kitchen: { drinks: Box; cook: Box; island: Box; rack: Box; cold: Box; barista: P2; chef: P2; work: number; walk: number; west: number; east: number };
  robots: { id: string; post: P2; pass: [number, number, number]; zone: string; cols: number[] }[];
  awnings: Box[];
  canopy: Box;
  toilet: { box: Box; stand: number; look: number; pose: number; poseLook: number };
};
export declare function tableOf(cx: number, cy: number): { box: Box; stand: P2; look: P2; pose: P2; pose_look: P2; serve: P2 };
export declare function kafe(v: Venue, at: (b: Box) => Box): Recipe;
