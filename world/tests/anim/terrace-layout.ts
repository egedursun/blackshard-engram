import type { HouseItem, HouseObstacle, HouseWall } from "../../src/house";

export const TERRACE_ROOM = { x: 45.9, y: 24.32, w: 7.5, h: 7 };

export const TERRACE_WALLS: HouseWall[] = [
  { box: [45.9, 24.16, 48.9, 24.32], outer: null, height: "cut" },
  { box: [50.4, 24.16, 53.56, 24.32], outer: null, height: "cut" },
  { box: [53.4, 24.16, 53.56, 31.48], outer: "right", height: "cut" },
  { box: [45.9, 31.32, 53.56, 31.48], outer: "bottom", height: "cut" },
];

export const TERRACE_ITEMS: HouseItem[] = [
  { id: "ashtray_stand_1", item: "ashtray_stand", room: "teras", name: "ayaklı kül tablası", box: [48.05, 30.68, 48.35, 30.98], stand: [48.75, 30.42], look: [48.2, 30.83], pose: [48.6, 30.78], pose_look: [48.98, 31.81] },
  { id: "cigar_chair_1", item: "cigar_chair", room: "teras", name: "puro koltuğu", box: [46.08, 29.72, 47.34, 30.48], stand: [46.94, 30.86], look: [46.94, 30.1], pose: [46.94, 30.18], pose_look: [46.94, 31.9] },
  { id: "samovar_1", item: "samovar", room: "teras", name: "semaver", box: [50.95, 24.38, 51.8, 24.98], stand: [51.49, 25.3], look: [51.49, 24.68], pose: [51.49, 25.3], pose_look: [51.49, 24.68], alt: { stand: [50.82, 26.3], pose: [50.36, 26.3], look: [52.5, 26.3] } },
  { id: "sand_stove_1", item: "sand_stove", room: "teras", name: "kum ocağı", box: [51.9, 24.38, 52.7, 24.98], stand: [52.3, 25.3], look: [52.3, 24.68], pose: [52.3, 25.3], pose_look: [52.3, 24.68], alt: { stand: [50.82, 27.2], pose: [50.36, 27.2], look: [52.5, 27.2] } },
  { id: "ice_cream_counter_1", item: "ice_cream_counter", room: "teras", name: "dondurma tezgahı", box: [52.78, 24.38, 53.32, 25.02], stand: [53.05, 25.34], look: [53.05, 24.7], pose: [53.05, 25.34], pose_look: [53.05, 24.7], alt: { stand: [52.92, 27.0], pose: [52.98, 27.0], look: [54.4, 27.5] } },
];

export const TERRACE_DECOR: HouseObstacle[] = [
  { name: "korkuluk", box: [46.05, 31.17, 52.55, 31.29] },
  { name: "sedir", box: [50.0, 25.85, 50.6, 27.65] },
  { name: "sini sehpa", box: [51.45, 26.47, 52.01, 27.03] },
  { name: "zeytin agaci", box: [46.0, 24.42, 46.6, 25.02] },
  { name: "cicek kasasi", box: [52.85, 28.2, 53.28, 30.6] },
  { name: "cicek kasasi", box: [52.6, 30.75, 53.28, 31.18] },
  { name: "cicek kasasi", box: [45.95, 25.6, 46.35, 27.4] },
  { name: "saksi", box: [50.5, 24.42, 50.82, 24.74] },
  { name: "saksi", box: [47.62, 29.8, 47.94, 30.12] },
  { name: "fener", box: [46.08, 29.2, 46.36, 29.48] },
  { name: "fener", box: [50.05, 25.45, 50.33, 25.73] },
  { name: "fener", box: [52.2, 30.85, 52.48, 31.13] },
  { name: "fener", box: [48.5, 24.42, 48.78, 24.7] },
];
