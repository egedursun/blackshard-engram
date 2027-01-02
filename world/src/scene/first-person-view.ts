import type * as THREE from "three";
import type { DoorDress, DoorLeaf } from "./building";

// What first person changes in how the house and the station are drawn (human-scratchpad/DUNYAYA-GIRIS.md, "Bakış ve
// kontroller", "Tavan"): every room and venue building gets a real ceiling with its skylights and lights, the walls the
// top-down view cuts to 0.35 m stand at full height and nothing ghosts, and on the station the dome and the pavilions'
// full glass show. The top-down and orbit views draw none of it.
//
// The ceilings are built lazily (scene/ceilings.ts, station/ceilings.ts), the first time first person starts, so none
// of it is in the startup bundle.

// The first-person mode, as this layer needs it. Whatever owns the camera (the world-entry work) either calls
// `set(on)` on the view below whenever first person starts or ends, or hands it a source with `bind`.
export type FirstPersonSource = {
  isFirstPerson(): boolean;
  // Calls back with the new state whenever first person starts or ends.
  onFirstPersonChange(listener: (on: boolean) => void): void;
};

export type CeilingHooks = {
  // Stands the house's door leaves at full height (true) or back at the cut height (false).
  solid(on: boolean): void;
  // Hands the house its doors' first-person dress (scene/ceilings.ts doorDress), once the layer has loaded.
  doors(make: (leaves: DoorLeaf[], panels: THREE.InstancedMesh, plain: THREE.Material) => DoorDress): void;
  // Whether the station is in the scene, so its part can be built.
  station(): boolean;
  // A frame is wanted.
  changed(): void;
};

export type CeilingView = {
  // Shows the ceilings, the raised walls and the dome (first person) or hides them (every other view).
  set(on: boolean): void;
  // True while first person's drawing is on: the ghosting of furniture and station walls is off then.
  on(): boolean;
  // Follows a first-person source from now on.
  bind(source: FirstPersonSource): void;
  // The station has arrived in the scene: builds its part if first person is on.
  stationReady(): void;
  // Resolves once everything asked for so far is built and in the scene.
  settled(): Promise<void>;
};

export function ceilingView(scene: THREE.Object3D, hooks: CeilingHooks): CeilingView {
  let on = false;
  let house: THREE.Object3D | null = null;
  let station: THREE.Object3D | null = null;
  let houseLoad: Promise<void> | null = null;
  let stationLoad: Promise<void> | null = null;
  const apply = () => {
    if (house) house.visible = on;
    if (station) station.visible = on;
    hooks.changed();
  };
  const ensure = () => {
    if (!on) return;
    houseLoad ??= import("./ceilings").then((m) => {
      house = m.buildHouseCeilings();
      scene.add(house);
      hooks.doors(m.doorDress);
      apply();
    });
    if (hooks.station())
      stationLoad ??= import("../station/ceilings").then((m) => {
        station = m.buildStationCeilings();
        scene.add(station);
        apply();
      });
  };
  const view: CeilingView = {
    set(next) {
      if (next === on) return;
      on = next;
      hooks.solid(on);
      ensure();
      apply();
    },
    on: () => on,
    bind(source) {
      view.set(source.isFirstPerson());
      source.onFirstPersonChange((v) => view.set(v));
    },
    stationReady: () => {
      ensure();
    },
    settled: async () => {
      await houseLoad;
      await stationLoad;
    },
  };
  return view;
}
