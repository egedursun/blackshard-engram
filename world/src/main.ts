import * as THREE from "three";
import { setNight } from "./fx/night";
import { evaluate } from "./anim/sequence";
import { applyPose, poseFor } from "./character/pose";
import { buildRig } from "./character/rig";
import { lookFor } from "./character/outfit";
import { character } from "./settings/character";
import { house, roomBox, type Box } from "./house";
import { STATION_VIEW_TOP, announceStation, onStationFloor, onStationLoaded, stationHull, stationLoaded } from "./station/registry";
import { CAMP, noteCamp } from "./live/camp";
import { hint, label, show } from "./hud";
import { loadLateItems, pieces, placements } from "./items/catalog";
import type { HobbyView } from "./protocol/HobbyView";
import { LAMP, buildTypewriter, lampPool } from "./items/typewriter";
import { forwardOf, rightOf, room, typewriter, typewriters } from "./layout";
import { buildBuilding, corridorBoxes } from "./scene/building";
import { SITE_FLOOR, siteBox } from "./scene/exterior";
import { FOLLOW_HEIGHT, FOLLOW_WIDTH, attachControls, clampTarget, fitBox, framedTarget, groundTarget, type Controls } from "./scene/camera";
import { DETAIL, buildBatches, setGlow, type Piece } from "./scene/instancer";
import type { Mirror } from "./scene/mirror";
import type { Views } from "./scene/views";
import { Daylight, lightOf } from "./scene/daylight";
import { buildPools, lampSpots, type Pools } from "./scene/pools";
import { mixMoved } from "./scene/seasonal";
import { planetLook } from "./scene/space";
import type { CalendarView, ChoreView, SeasonMix } from "./protocol";
import { RESTING, calendarIn, calendarParam, stationIn } from "./live/calendar";
import { choreWork, choresIn, choresParam } from "./live/chores";
import { mopsIn, mopsParam } from "./live/mops";
import { doorwayActors, passThroughDoors } from "./scene/doorway";
import type { MopsView } from "./protocol/MopsView";
import { dronesIn } from "./live/drones";
import type { GreenhouseView } from "./protocol/GreenhouseView";
import type { StationView } from "./protocol/StationView";
import type { StationLayer } from "./items/makine/live";
import type { SpaLayer } from "./items/spa/water";
import type { DroneLayer } from "./items/drones/layer";
import type { DronesView } from "./protocol/DronesView";
import { POOLS } from "./scene/theme";
import { Ghosting, bodyPoints, framePoints, keepOf, ownerBounds, ownerParts } from "./scene/occlusion";
import { CLOSE_VIEW_HEIGHT, DESK_VIEW_HEIGHT, ROOM_VIEW_HEIGHT, buildStage } from "./scene/stage";
import { BRAND, qualityFrom } from "./scene/theme";
import { detectQuality } from "./scene/gpu";
import { demoLabel } from "./hud";
import { demoScript } from "./anim/demo";
import { KaraokePlayer } from "./karaoke/player";
import { DEMO_SONG } from "./karaoke/demo";
import { setKaraoke } from "./karaoke/now";
import { FEED } from "./anim/feed";
import { postSnap, SnapWatch } from "./live/snaps";
import type { HitchWatch } from "./live/hitch";
import { parseView, type Focus } from "./view";
import { buildWorld } from "./world";
import type { ActorFrame } from "./anim/actor";
import { httpApi, socketUrl, webSocketDial } from "./panel/client";
import { Bus } from "./live/bus";
import { honourMotion, storeOf } from "./live/motion";
import { LiveState } from "./live/state";
import { WorldViewModel } from "./live/view";
import { watchFocus, watchVisibility } from "./live/visibility";
import { ENTER_WORLD_EVENT, LEAVE_WORLD_EVENT, liveMode, onFirstPerson, setFirstPerson } from "./live/mode";
import { share } from "./live/shared";
import { boardLayer } from "./fx/board";
import { ScreenLayer } from "./fx/screen";
import { TvDirector } from "./fx/tv-show";
import { GAME_SCREEN, GameDirector, gamePainter, gameSpot, gameView } from "./fx/game-show";
import { TV_DEMO } from "./items/tv";
import type { TvView } from "./protocol/TvView";
import type { Show } from "./tv/show";
import { pickLang } from "./life/words";
import { warmCapsule } from "./fx/capsule";
import { warmMarks } from "./fx/marks";
import { titleLayer } from "./fx/title";
import { followStep, liftStep, makeLift, makePace, paceStep, rigCentre, solvedCentre } from "./live/follow";
import { insetTarget, listenInset, makeInset, stepInset } from "./scene/inset";
import { SCENE_INSET_EVENT } from "./ui/scene-inset";
import { Motion, type Watched } from "./scene/motion";
import { FrameLoop } from "./scene/loop";
import { SPECK, cullSpecks, speckled, specksDue, unitsToPx } from "./scene/specks";
import { FrameStats, heapMb, panelsOpen, postFrames, reportFrames } from "./scene/frame-stats";
import { RenderGuard, postRenderError } from "./scene/render-guard";
import { loadMoves, whenMoves } from "./anim/moves";
import { StillGroup, assemble, drawnSoon, gpuWatch, heldProp, litCopies, propKinds, sliced } from "./scene/prime";
import type { Primer } from "./scene/primer";

import { probeOf, probing, type WorldProbe } from "./probe";
import { floorAt, spot } from "./anim/spots";
import { layoutFor, startBoot } from "./boot";
import { wantsPanel } from "./panel/wants";
import { worldAudio } from "./audio/engine";
import { postReport, reportAudio, tellShell } from "./audio/report";
import { desktopBridge } from "./panel/desktop";
import { roomOf } from "./audio/rooms";
import { VOICE } from "./audio/rules";
import { launch as recorder, type Launch } from "./launch";
import { ceilingView } from "./scene/first-person-view";

declare global {
  interface Window {
    __engram?: { bus: Bus; view: WorldViewModel; live: LiveState | null; startup: Launch };
  }
}

const ITEM_VIEW_MIN_TOP = 1.0;
const PORTRAIT = 0.45;
const EYE_HEIGHT = 1.5;
const EYE_TILT = 10;
const EYE_WIDTH = 12;
// The eye-level still looks at a point this far ahead of where it stands; what is behind the viewer stays out of the frame.
const EYE_AHEAD = 7;
const PORTRAIT_TOP = 1.95;
const ITEM_VIEW_MIN_WIDTH = 2.6;
const WARM = { under: -40 };
const REST_LATE = 16;
const DRONE_STILL_MS = 1000;
// In first person: the view height the key light's shadows span around the body, and how wide the listener hears.
const OWNER_LIGHT_SPAN = 16;
const OWNER_HEARING = 8;

const launch = recorder();
launch.mark("script");
const moves = loadMoves(() => Promise.all([import("./anim/kits"), loadLateItems().catch(() => [])]).then(([kits]) => kits));
const panelled = wantsPanel(window.location.search);
launch.panel = panelled;
layoutFor(document, panelled);
const boot = startBoot(document, { wait: panelled ? ["scene", "panel"] : ["scene"] });
const canvas = document.getElementById("world") as HTMLCanvasElement;
const media = window.matchMedia("(prefers-reduced-motion: reduce)");
const opts = parseView(window.location.search, media.matches);
const quality = qualityFrom(window.location.search, detectQuality());
const stage = launch.span("stage", () => buildStage(canvas, quality));
const building = launch.span("building", () => buildBuilding({ reducedMotion: opts.reducedMotion, quality }));
stage.scene.add(building.group);
// First person's ceilings, raised walls and station dome, built lazily the first time first person starts
// (scene/first-person-view.ts). INTEGRATION POINT: the first-person mode calls `ceilings.set(isFirstPerson())` whenever
// it changes, or `ceilings.bind(source)` once with a FirstPersonSource. `?ceilings` turns it on for a dev check.
const ceilings = ceilingView(stage.scene, { solid: (on) => building.setSolid(on), doors: (make) => building.dressDoors(make), station: () => outdoor !== null, changed: () => redraw() });
// The person's own body in first person (owner/first-person.ts) drives it.
onFirstPerson((on) => ceilings.set(on));
// Every layer the screen loads after the house is on screen. Once all have arrived (or failed), the probe says so and
// records the draw calls of the next frame: the steady scene the perf gate holds to ROOM_DRAWS_STEADY, beside the first
// frame's draw calls it holds to ROOM_DRAWS (e2e/perf.spec.ts).
const layers: Promise<unknown>[] = [moves, building.ready];
let layersLoaded = false;

const placed = placements();
const bodyNow = () => opts.body ?? character.get();
let demo: ReturnType<typeof demoScript> | null = null;
const bus = new Bus({ dial: webSocketDial(socketUrl(window.location)) });
const live = liveMode(window.location.search) ? new LiveState(bus.clock, bodyNow()) : null;
const probe = probing(window.location.search);
let probeKit: typeof import("./probe-kit") | null = null;
if (probe) void import("./probe-kit").then((m) => (probeKit = m));
const scripted = !opts.demo && !live;
const itemPieces = pieces(placed, scripted ? new Set([typewriter.id]) : new Set());
const items = launch.span("items", () => buildBatches(itemPieces));
stage.scene.add(items.group);
const pools = buildPools([...lampSpots(itemPieces, items.prototype), ...building.lamps.map((l) => ({ ...l, r: POOLS.sconce }))]);
stage.scene.add(pools.mesh);
let latePools: Pools | null = null;
let poolLevel = 0;
const daylight = new Daylight(calendarParam(window.location.search) ?? RESTING);
let calendarSeen = false;
let seasonSeen: SeasonMix | null = null;
const planet = planetLook(RESTING.mix, 0);
let backdrop: import("./sky/backdrop").Backdrop | null = null;
function sky(dt: number): boolean {
  if (!daylight.step(dt)) return false;
  const l = lightOf(daylight.input);
  stage.setLight(l);
  setGlow(l.glow, { material: building.fill, scale: l.wallFill });
  pools.set(l.pools);
  setNight(l.pools);
  poolLevel = l.pools;
  latePools?.set(l.pools);
  outdoor?.setNight(l.pools);
  outdoor?.sky(daylight.input);
  building.space.setSky(planetLook(daylight.input.mix, daylight.input.turn, planet, daylight.input));
  backdrop?.sky(daylight.input);
  if (mixMoved(seasonSeen, daylight.input.mix)) {
    items.setSeason(daylight.input.mix);
    seasonSeen = { ...daylight.input.mix };
  }
  probeOf(window).sky = { ...daylight.input, pools: l.pools, glow: l.glow };
  return true;
}
const bounds = ownerBounds(itemPieces, items.prototype);
const ghostParts = ownerParts(itemPieces, items.prototype);
const ghosting = new Ghosting(ghostParts);
let latePieces: Piece[] = [];
const lateItems = loadLateItems()
  .then((late) => {
    if (!late.length) return launch.mark("late");
    const lp = launch.span("late_build", () => {
      const lp = pieces(late);
      items.extend(lp);
      return lp;
    });
    latePieces = lp;
    if (seasonSeen) items.setSeason(seasonSeen);
    for (const [k, v] of ownerBounds(lp, items.prototype)) bounds.set(k, v);
    for (const [k, v] of ownerParts(lp, items.prototype)) ghostParts.set(k, v);
    launch.mark("late");
    const spots = lampSpots(lp, items.prototype);
    if (spots.length) {
      latePools = buildPools(spots);
      latePools.set(poolLevel);
      stage.scene.add(latePools.mesh);
    }
    if (opts.focus?.kind === "item" && !focused) {
      focused = focusView(opts.focus);
      focusBox = focusOwner ? bounds.get(focusOwner) ?? null : null;
    }
    redraw();
    return import("./cinema/stage").then((m) => {
      const c = m.mountCinema();
      if (!c) return;
      cinema = c;
      cinemaDemo = { channel: m.SHOW.channel, program: opts.cinema ?? m.SHOW.demo, lines: { tr: [], en: [] } };
      cinemaStill = opts.cinema ? { channel: m.SHOW.channel, program: opts.cinema, since: 0, lines: [], lang: tvLang } : null;
      stage.scene.add(c.group);
      screen.link(c.screen);
      c.screen.onLoad(redraw);
      loop.wake();
    });
  })
  .catch(() => {});
layers.push(lateItems);
let cinema: import("./cinema/stage").CinemaStage | null = null;
// The station around the house loads after the house is on screen; until then the house is the whole map.
let outdoor: import("./station").StationLayer | null = null;
let outdoorAt: { x: number; y: number } | null = null;
const stationDone = lateItems
  .then(() => import("./station"))
  .then(async (m) => {
    // The live screen builds it a step at a time with its pieces hidden and shows it whole (station/stepwise.ts).
    const { layer, bounds: found, parts, busy, waited } = await m.stationFor(items, (o) => stage.renderer.compileAsync(o, stage.camera, stage.scene), !!live, opts.reducedMotion);
    launch.spans.station_build = busy;
    launch.spans.station_wait = waited;
    stage.scene.add(layer.group);
    m.cullByCells(items.group);
    announceStation();
    // The house's own walls ghost the same way for an engram outside, behind them.
    layer.walls.register(building.group);
    if (seasonSeen) items.setSeason(seasonSeen);
    for (const [k, v] of found) bounds.set(k, v);
    for (const [k, v] of parts) ghostParts.set(k, v);
    layer.setNight(poolLevel);
    layer.sky(daylight.input);
    outdoor = layer;
    ceilings.stationReady();
    // A venue's late content (the gallery's drawings) asks for a frame when it is ready.
    layer.redraw(redraw);
    if (sfx) layer.listen(audio, sfx.bank);
    if (opts.focus && !focused) focused = focusView(opts.focus);
    launch.mark("station");
    redraw();
  })
  .catch(() => {});
layers.push(stationDone);
let cinemaDemo: TvView | null = null;
let cinemaStill: Show | null = null;
const screen = new ScreenLayer();
stage.scene.add(screen.group);
const tvLang = pickLang(window.location.search, navigator.language);
const tvStill: Show | null = opts.tv ? { channel: opts.tv, program: "", since: 0, lines: [], lang: tvLang } : null;
const tvDemo: TvView = { channel: opts.tv ?? TV_DEMO, program: "", lines: { tr: [], en: [] } };
const director = new TvDirector();
if (tvStill) screen.set(tvStill);
const gameScreen = new ScreenLayer(gamePainter, gameSpot());
stage.scene.add(gameScreen.group);
screen.link(gameScreen);
const gameStill: Show | null = opts.game ? { channel: GAME_SCREEN.channel, program: opts.game, since: 0, lines: [], lang: tvLang } : null;
const gameDemo = gameView(opts.game ?? GAME_SCREEN.demo);
const games = new GameDirector();
if (gameStill) gameScreen.set(gameStill);

const active = buildTypewriter(typewriter, true);
const lamps = lampPool();
stage.scene.add(lamps.group);
const anchors = new WeakMap<THREE.Object3D, THREE.Object3D | null>();
const anchorOf = (root: THREE.Object3D): THREE.Object3D | null => {
  if (!anchors.has(root)) anchors.set(root, root.getObjectByName(LAMP.anchor) ?? null);
  return anchors.get(root) ?? null;
};
if (scripted) stage.scene.add(active.group, active.chair);
if (opts.view === "side") for (const t of typewriters) if (t.id !== typewriter.id) items.setHidden(t.id, true);

let rig = buildRig(lookFor(bodyNow()), { merged: scripted });
if (scripted) stage.scene.add(rig.root);
character.subscribe(() => {
  if (opts.body) return;
  const body = bodyNow();
  live?.setBody(body);
  if (!scripted) world?.setBody(body);
  else {
    stage.scene.remove(rig.root);
    rig = buildRig(lookFor(body), { merged: scripted });
    stage.scene.add(rig.root);
  }
  if (opts.frozenAt !== null) render();
  loop.wake();
});

const world = opts.demo || live ? buildWorld(items, { reducedMotion: opts.reducedMotion }) : null;
if (world) stage.scene.add(world.group);
type Warm = { primer: Primer | null; finish: () => void };
let warm: Warm | null = null;
let warmed = false;
let primed = false;
const gpu = probe ? gpuWatch(stage.renderer) : null;

function warmUp(robots: () => void): Warm {
  const under = new StillGroup();
  under.name = "warm";
  under.position.y = WARM.under;
  under.visible = false;
  stage.scene.add(under);
  // The stepper loads after the first frame (scene/primer.ts); it is ready long before the warm-up set is.
  const made = import("./scene/primer").then(({ Primer }) => new Primer(stage.renderer, stage.scene, stage.camera));
  const pause = sliced(() => new Promise<void>((r) => setTimeout(r, 0)));
  const title = () => {
    const t = titleLayer();
    t.set("Engram");
    t.group.visible = true;
    return t.group;
  };
  // One sample per ghost material and layout compiles every ghost program; a ghost per piece would upload thousands of geometries.
  const later = () => [...propKinds().map((k) => () => heldProp(k)), () => items.ghostSamples()];
  const add = (o: THREE.Object3D) => under.add(o);
  void assemble([warmMarks, () => warmCapsule(BRAND.cyan), title], add, pause)
    .then(() => lateItems)
    .then(() => moves.catch(() => null))
    .then(() => lateItems)
    .then(() => assemble(later(), add, pause))
    .then(() => moves)
    .then((t) => litCopies(t.MOVES, add, pause))
    .catch(() => {})
    .then(() => stationDone)
    .then(() => drawnSoon(stage.scene, pause))
    .then((targets) => made.then((primer) => ({ primer, targets })))
    .then(({ primer, targets }) => {
      warming.primer = primer;
      under.settle();
      primer.load(targets);
      launch.mark("prime");
      loop.wake();
    });
  const warming: Warm = {
    primer: null,
    finish: () => {
      stage.scene.remove(under);
      robots();
    },
  };
  return warming;
}
const board = live ? boardLayer() : null;
if (board) stage.scene.add(board.group);
// A demo on a station item (a café table) waits for the station, which loads right after the house is drawn.
const demoStation = (item: string | null | undefined): Promise<void> =>
  !item || house.items.some((i) => i.id === item) || stationLoaded() ? Promise.resolve() : new Promise((done) => void onStationLoaded(() => done()));
if (opts.demo && world)
  void moves.then(() => demoStation(opts.demo?.item)).then(() => {
    const d = demoScript(opts.demo!, bodyNow());
    demo = d;
    for (const c of d.cast) world.add(c.name, c.actor);
    world.flights.push(...d.flights);
    controls.view.target.copy(groundTarget(new THREE.Vector3((d.focus[0] + d.focus[2]) / 2, 0, (d.focus[1] + d.focus[3]) / 2), FOLLOW_HEIGHT));
    if (opts.frozenAt !== null) render();
  });
const choresFixed = choresParam(window.location.search);
let neglect: import("./scene/neglect").NeglectLayer | null = null;
if (live || choresFixed) {
  let latest = choresFixed ?? [];
  bus.on((batch) => {
    if (choresFixed) return;
    for (const env of batch) {
      const c = choresIn(env);
      if (!c) continue;
      latest = c;
      // A snapshot (a reconnect, a re-sync) eases to what it says like any other change while the screen draws; what
      // changed while the window was hidden shows at once (the layer's catch-up rule).
      if (neglect?.set(latest, bus.clock.now())) loop.wake();
    }
  });
  layers.push(import("./scene/neglect").then(({ NeglectLayer, NEGLECT }) => {
    const layer = new NeglectLayer({ reducedMotion: opts.reducedMotion });
    stage.scene.add(layer.group);
    neglect = layer;
    // Before the first frame (and for a `?chores=` still) it is there at once; once the house is on screen it builds up
    // in view.
    if (layer.set(latest, choresFixed ? 0 : bus.clock.now(), !!choresFixed || frameCountSoFar() === 0)) loop.wake();
    if (!choresFixed) setInterval(() => layer.tick(bus.clock.now()) && loop.wake(), NEGLECT.tick);
  }));
}
const mopsFixed = mopsParam(window.location.search);
let mopsView: MopsView | null = null;
let mops: import("./items/mops/layer").MopLayer | null = null;
if (live || mopsFixed) {
  bus.on((batch) => {
    if (mopsFixed) return;
    for (const env of batch) {
      const v = mopsIn(env);
      if (v === undefined) continue;
      mopsView = v;
      mops?.set(v);
      loop.wake();
    }
  });
  layers.push(import("./items/mops/layer")
    .then(async ({ MopLayer }) => {
      const layer = new MopLayer(opts.reducedMotion);
      layer.set(mopsFixed ? (await import("./items/mops/demo")).demoMops(mopsFixed) : mopsView);
      stage.scene.add(layer.group);
      mops = layer;
      passThroughDoors("mops", () => layer.positions());
      redraw();
    })
    .catch(() => {}));
}
const mopsNow = () => (mopsFixed ? mopsFixed.at : bus.clock.smooth());
const view = new WorldViewModel(() => bus.clock.now());
bus.on((batch) => view.apply(batch));
if (live) {
  const singing = new KaraokePlayer(null, () => new Audio());
  bus.on((batch) => {
    for (const env of batch) {
      const e = env.event;
      if (e.type === "activity_state") singing.activity(e);
      else if (e.type === "snapshot") singing.snapshot(e.activity);
    }
  });
} else if (opts.demo?.anim === "karaoke") setKaraoke(DEMO_SONG);
let gardenView: GreenhouseView | null = null;
let gardenShow: (() => void) | null = null;
bus.on((batch) => {
  for (const env of batch) {
    const e = env.event;
    if (!live || (e.type !== "snapshot" && e.type !== "greenhouse")) continue;
    if (e.type === "snapshot") gardenView = e.greenhouse ?? null;
    else gardenView = { plants: e.plants, vase: e.vase, basket: e.basket };
    gardenShow?.();
    loop.wake();
  }
});
if (house.rooms.sera)
  layers.push(lateItems
    .then(() => Promise.all([import("./garden/layer"), import("./garden/catalog")]))
    .then(([{ GARDEN_REFRESH_MS, gardenLayer, gardenNow }, { gardenParam, restingGarden }]) => {
      const layer = gardenLayer();
      stage.scene.add(layer.group);
      const still = gardenParam(window.location.search);
      gardenShow = () => layer.set((live && gardenView ? gardenNow(gardenView, bus.clock.now()) : null) ?? still ?? restingGarden());
      gardenShow();
      if (live)
        setInterval(() => {
          gardenShow?.();
          loop.wake();
        }, GARDEN_REFRESH_MS);
      if (opts.frozenAt !== null) render();
      loop.wake();
    }));
// The camp's fire (live/camp.ts): the camp scene reads it against the server clock.
CAMP.now = () => bus.clock.now();
bus.on((batch) => {
  for (const env of batch) {
    const e = env.event;
    if (!live) continue;
    if (e.type === "snapshot") noteCamp(e.camp);
    else if (e.type === "camp") noteCamp(e);
  }
});
let hobbyView: HobbyView | null = null;
let hobbySet: ((v: HobbyView | null) => void) | null = null;
bus.on((batch) => {
  for (const env of batch) {
    const e = env.event;
    if (!live || (e.type !== "snapshot" && e.type !== "hobby")) continue;
    hobbyView = e.type === "snapshot" ? (e.hobby ?? null) : { works: e.works, making: e.making };
    hobbySet?.(hobbyView);
    loop.wake();
  }
});
if (house.rooms.hobi)
  layers.push(lateItems
    .then(() => import("./hobby/layer"))
    .then(({ hobbyLayer }) => {
      const layer = hobbyLayer(live ? "" : window.location.search);
      stage.scene.add(layer.group);
      hobbySet = (v) => layer.set(v);
      layer.set(hobbyView);
      loop.wake();
    }));
let stationView: StationView | null = (calendarParam(window.location.search) ?? RESTING).station ?? null;
let stationChores: ChoreView[] = choresFixed ?? [];
let station: StationLayer | null = null;
let spa: SpaLayer | null = null;
if (house.rooms.spa)
  layers.push(lateItems
    .then(() => import("./items/spa/water"))
    .then(({ spaLayer }) => {
      const layer = spaLayer(opts.reducedMotion, quality);
      stage.scene.add(layer.group);
      spa = layer;
      redraw();
    }));
bus.on((batch) => {
  if (!live) return;
  for (const env of batch) {
    const s = stationIn(env);
    if (s) stationView = s;
    const ch = choresFixed ? null : choresIn(env);
    if (ch) stationChores = ch;
    if ((s || ch) && station) {
      station.set(stationView);
      station.setChores(stationChores);
      loop.wake();
    }
  }
});
if (house.rooms.makine)
  layers.push(lateItems
    .then(() => import("./items/makine/live"))
    .then(({ stationLayer }) => {
      const layer = stationLayer(() => bus.clock.now(), opts.reducedMotion);
      stage.scene.add(layer.group);
      layer.set(stationView);
      layer.setChores(stationChores);
      station = layer;
      redraw();
    }));
let dronesView: DronesView | null = null;
let drones: DroneLayer | null = null;
let dronesHeard = false;
bus.on((batch) => {
  if (!live) return;
  for (const env of batch) {
    const s = stationIn(env);
    if (s) drones?.setStation(s);
    const d = dronesIn(env);
    if (!d) continue;
    dronesView = d;
    drones?.set(d);
    loop.wake();
  }
});
layers.push(lateItems
  .then(() => import("./items/drones/layer"))
  .then(({ droneLayer, dronesParam }) => {
    const layer = droneLayer({ still: dronesParam(window.location.search), reduced: opts.reducedMotion });
    stage.scene.add(layer.group);
    layer.set(dronesView);
    layer.setStation(stationView);
    drones = layer;
    passThroughDoors("drones", () => layer.positions());
    hearDrones();
    redraw();
  }));
function hearDrones(): void {
  const bank = sfx?.bank;
  if (!drones || !bank || dronesHeard) return;
  dronesHeard = true;
  void import("./items/drones/sound").then(({ DroneSound }) => drones?.listen(new DroneSound(audio, bank)));
}
let mirror: Mirror | null = null;
if (house.rooms.dans && world)
  layers.push(lateItems
    .then(() => import("./scene/mirror"))
    .then(({ buildMirror }) => {
      const m = buildMirror();
      if (!m) return;
      m.addPieces(latePieces, items.prototype);
      stage.scene.add(m.group);
      mirror = m;
      redraw();
    }));
let views: Views | null = null;
layers.push(lateItems
  .then(() => import("./scene/views"))
  .then(({ buildViews }) => {
    const v = buildViews(stage.renderer, stage.scene, building.space, opts.reducedMotion);
    stage.scene.add(v.group);
    for (const [k, parts] of v.owners) ghostParts.set(k, parts);
    views = v;
    redraw();
  }));
// Every layer is in (or failed to load): the next drawn frame is the steady scene (see `layers` above).
void Promise.allSettled(layers).then(() => {
  layersLoaded = true;
  redraw();
});
function viewsStep(): void {
  views?.step(stage.camera, (id) => ghosts.has(id));
}
function mirrorStep(): void {
  if (!mirror || !world) return;
  stage.camera.updateMatrixWorld();
  mirror.update(
    [...world.bodies.values()].flatMap((b) => [b.rig.root, b.held.group]).concat(owner ? [owner.rig.root] : []),
    ownerViewing() && owner ? owner.camera : stage.camera,
  );
}
let musicAt: Pick<CalendarView, "part" | "season"> = RESTING;
bus.on((batch) => {
  for (const env of batch) {
    const c = live ? calendarIn(env) : null;
    if (!c) continue;
    musicAt = c;
    daylight.set(c, !calendarSeen);
    calendarSeen = true;
    loop.wake();
  }
});
bus.onState((s) => view.connection(s));
if (live) {
  bus.on((batch) => whenMoves(() => {
    live.apply(batch);
    loop.wake();
  }));
  bus.onState((s) => whenMoves(() => {
    live.connection(s);
    loop.wake();
  }));
}
share({ bus, view });
window.__engram = { bus, view, live, startup: launch };
watchVisibility(document, (v) => bus.setVisible(v));
let teleportMode = false;
const motion = () =>
  void honourMotion(httpApi(), media.matches, storeOf(window))
    .then((mode) => {
      if (mode) teleportMode = mode === "teleport";
    })
    .catch(() => {});
let reconnectedAt = -Infinity;
let returnedAt = -Infinity;
bus.onState((s) => {
  if (s === "open") {
    reconnectedAt = performance.now();
    motion();
  }
});
watchVisibility(document, (v) => {
  if (v) returnedAt = performance.now();
  live?.visibility(v);
  neglect?.visibility(v);
});
const sinceMs = (at: number) => (Number.isFinite(at) ? Math.round(performance.now() - at) : -1);
const motionContext = () => {
  const m = view.get();
  return { teleport: teleportMode, activity: m.life ? `${m.life.activity}${m.life.variant ? `.${m.life.variant}` : ""} ${m.life.status}` : m.agent.activity ?? "none", reconnectMs: sinceMs(reconnectedAt), returnMs: sinceMs(returnedAt) };
};
const snaps = live ? new SnapWatch(postSnap(), motionContext) : null;
// The hitch log: motion that is continuous but badly shaped (live/hitch.ts), on the same actors as the snap log.
// Loaded after startup (it is only for the log); until it arrives no frame is watched.
let hitches: HitchWatch | null = null;
if (live) void import("./live/hitch").then((m) => (hitches = new m.HitchWatch(m.postHitch(), motionContext)));
media.addEventListener?.("change", () => {
  if (bus.state === "open") motion();
});

const hud = document.getElementById("hud");
if (hud) hud.hidden = !opts.hud;

// The person's own body in the world, in first person (owner/first-person.ts, loaded on the first "Dünyaya gir"):
// while `owner.viewing` the camera is their eyes, and the ceilings, full walls and no ghosting of first person follow
// (`ceilings` above, through onFirstPerson); after "Çık" the camera is the map's again and the body fades out where
// it stood.
type Owner = import("./owner/first-person").FirstPerson;
let owner: Owner | null = null;
let entering = false;
const ownerViewing = () => !!owner?.viewing;
const ownerOthers = (): { x: number; y: number }[] => {
  const out: { x: number; y: number }[] = [];
  if (world) for (const b of world.bodies.values()) if (b.last && b.last.opacity > 0.5) out.push({ x: b.last.x, y: b.last.y });
  for (const p of mops?.positions() ?? []) out.push(p);
  // The station's venue robots (waiters, the bartender, the park's) are bodies too: walked around, never through.
  for (const v of outdoor?.venues ?? []) for (const r of v.roots?.() ?? []) out.push({ x: r.x, y: r.y });
  return out;
};
function enterWorld(): void {
  if (!live || !world || entering || owner?.viewing) return;
  entering = true;
  void import("./owner/first-person")
    .then(({ FirstPerson }) => {
      owner?.dispose();
      owner = new FirstPerson({
        scene: stage.scene,
        canvas,
        body: bodyNow(),
        reduced: opts.reducedMotion,
        send: (m) => bus.send(m),
        others: ownerOthers,
        step: (x, y, gain) => sfx?.director.ownerStep(x, y, gain),
      });
      setFirstPerson(true);
      loop.wake();
    })
    .catch(() => {})
    .finally(() => {
      entering = false;
    });
}
function leaveWorld(): void {
  if (!owner?.viewing) return;
  owner.leave();
  controls.follow = true;
  setFirstPerson(false);
  loop.wake();
}
document.addEventListener(ENTER_WORLD_EVENT, enterWorld);
document.addEventListener(LEAVE_WORLD_EVENT, leaveWorld);
bus.onState((s) => {
  if (s === "open") owner?.report(true);
});

const roomCenter = new THREE.Vector3(room.x + room.w / 2 - 0.6, 1.0, room.y + room.d / 2 - 0.6);
const fwd = forwardOf(typewriter.pose_look);
const right = rightOf(typewriter.pose_look);
const deskTarget = new THREE.Vector3(typewriter.pose.x + 0.1, 0.75, typewriter.pose.y - 0.05);
const closeTarget = new THREE.Vector3(typewriter.pose.x + fwd.x * 0.36 + 0.02, 0.84, typewriter.pose.y + fwd.y * 0.36);
const seatTarget = new THREE.Vector3(typewriter.pose.x + fwd.x * 0.2, 0.75, typewriter.pose.y + fwd.y * 0.2);
const parkedItem = typewriters
  .filter((t) => t.id !== typewriter.id)
  .reduce((a, b) => (Math.hypot(b.pose.x - typewriter.pose.x, b.pose.y - typewriter.pose.y) < Math.hypot(a.pose.x - typewriter.pose.x, a.pose.y - typewriter.pose.y) ? b : a));
const parkedTarget = new THREE.Vector3(parkedItem.pose.x + 0.25, 0.6, parkedItem.pose.y - 0.35);
const behindDir = new THREE.Vector3(-fwd.x, 0.42, -fwd.y).normalize();
const sideDir = new THREE.Vector3(right.x, 0.12, right.y).normalize();
const target = new THREE.Vector3();
const charPos = new THREE.Vector3();

const hull = siteBox();
const houseView = () => fitBox(hull, stage.aspect(), undefined, undefined, SITE_FLOOR);
const mapBox = (): Box => stationHull() ?? hull;
const mapView = () => fitBox(mapBox(), stage.aspect(), STATION_VIEW_TOP, undefined, SITE_FLOOR);
const zoneView = () => (outdoorAt && onStationFloor(outdoorAt) ? mapView() : houseView());
const first = opts.actor ?? evaluate(opts.frozenAt ?? 0, { reducedMotion: opts.reducedMotion });
const controls: Controls = { view: { target: groundTarget(new THREE.Vector3(first.x, 0, first.y), FOLLOW_HEIGHT), width: FOLLOW_WIDTH }, follow: true, dispose: () => {} };
attachControls(
  canvas,
  controls,
  {
    max: () => mapView().width,
    aspect: () => stage.aspect(),
    clamp: (v) => clampTarget(v, mapBox()),
  },
  () => {},
);

function focusView(f: Focus): { target: THREE.Vector3; width: number; direction?: THREE.Vector3; distance?: number } | null {
  const aspect = stage.aspect();
  if (f.kind === "top" || f.kind === "eye") {
    const n = f.id.split(",").map(Number);
    if (n.some((v) => !Number.isFinite(v))) return null;
    if (f.kind === "top" && n.length >= 4) return { target: new THREE.Vector3((n[0] + n[2]) / 2, 0, (n[1] + n[3]) / 2), width: Math.max(n[2] - n[0], (n[3] - n[1]) * aspect) * 1.04, direction: new THREE.Vector3(0, 1, 1e-3).normalize() };
    if (f.kind === "eye" && n.length >= 3) {
      const a = (n[2] * Math.PI) / 180;
      // An optional tilt (degrees down) and eye height (metres) look down onto something, such as a screen in a hand.
      const e = ((n[4] ?? EYE_TILT) * Math.PI) / 180;
      const back = new THREE.Vector3(-Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e));
      const width = n[3] ?? EYE_WIDTH;
      const height = n[5] ?? Math.max(EYE_HEIGHT, width / aspect / 2);
      const target = new THREE.Vector3(n[0], height, n[1]).addScaledVector(back, -EYE_AHEAD);
      return { target, width, direction: back, distance: EYE_AHEAD };
    }
    return null;
  }
  if (f.kind === "room" && house.rooms[f.id]) return fitBox(roomBox(f.id), aspect, 2.2, 1.06);
  if (f.kind === "corridor") {
    const m = /^([1-4])([we]?)$/.exec(f.id);
    const b = m ? corridorBoxes()[Number(m[1]) - 1] : undefined;
    if (!m || !b) return null;
    const mid = (b[0] + b[2]) / 2;
    const part: Box = m[2] === "w" ? [b[0], b[1], mid, b[3]] : m[2] === "e" ? [mid, b[1], b[2], b[3]] : b;
    return fitBox(part, aspect, 2.0, 1.03);
  }
  if (f.kind === "area") {
    const n = f.id.split(",").map(Number);
    if (n.length < 4 || n.some((v) => !Number.isFinite(v))) return null;
    return fitBox([n[0], n[1], n[2], n[3]], aspect, n[4] ?? 1.2, 1.04, n[5] ?? 0);
  }
  if (f.kind === "item") {
    const solid = bounds.get(f.id) ?? (f.id === typewriter.id ? new THREE.Box3().setFromObject(active.group) : null);
    if (!solid) return null;
    const b = solid.clone();
    for (const p of itemPieces) if (p.owner === f.id) b.max.y = Math.max(b.max.y, new THREE.Box3().setFromObject(items.prototype(p.key)).max.y);
    const box: Box = [b.min.x - 0.15, b.min.z - 0.15, b.max.x + 0.15, b.max.z + 0.15];
    const v = fitBox(box, aspect, Math.max(b.max.y, ITEM_VIEW_MIN_TOP), 1.06);
    v.target = groundTarget(v.target, Math.min(b.max.y * 0.45, 1.0));
    v.width = Math.max(v.width, ITEM_VIEW_MIN_WIDTH);
    return v;
  }
  return null;
}
let focused = opts.focus ? focusView(opts.focus) : null;
// A still from straight above (`view=top:x0,y0,x1,y1`) or at eye height looking along a heading
// (`view=eye:x,y,deg[,width[,tilt[,height]]]`: tilt in degrees down, height in metres).
function frameFocus(f: { target: THREE.Vector3; width: number; direction?: THREE.Vector3; distance?: number }): void {
  if (f.direction) stage.frame(f.target, f.width / stage.aspect(), f.direction, f.distance);
  else stage.frameWidth(f.target, f.width);
}

window.addEventListener("resize", () => stage.resize());
void import("./panel").then(({ startPanel }) => {
  if (startPanel(document, bus)) window.dispatchEvent(new Event("resize"));
  launch.mark("panel");
});
stage.resize();

const startedAt = performance.now();
let frames = 0;
let last = performance.now();
const inset = makeInset();
listenInset(document, inset);
const lift = makeLift();
const pace = makePace();
const followFrame = (dt: number) => {
  const right = stepInset(inset, dt, opts.reducedMotion);
  const width = controls.view.width;
  stage.frameWidth(insetTarget(framedTarget({ target: controls.view.target.clone().add(lift.at), width }, controls.follow, zoneView(), mapView()), width, canvas.clientWidth || window.innerWidth, right), width);
};
const deltas: number[] = [];
const audio = worldAudio();
audio.useRooms(roomOf);
if (live) reportAudio(audio, postReport());
const shellInvoke = desktopBridge(window);
if (live && shellInvoke) tellShell(audio, shellInvoke);
let music: import("./music/start").Music | null = null;
let sfx: import("./sfx/start").Sfx | null = null;
if (live && opts.frozenAt === null) {
  void import("./music/start").then(({ startMusic }) => {
    music = startMusic(audio, musicAt);
  });
  void import("./sfx/start").then(({ startSfx }) => {
    sfx = startSfx(audio, musicAt.part);
    hearDrones();
    outdoor?.listen(audio, sfx.bank);
  });
  void import("./sky/backdrop").then(({ mountBackdrop }) => {
    backdrop = mountBackdrop(document, { reducedMotion: opts.reducedMotion, centre: houseView().target.clone() });
    backdrop.sky(daylight.input);
  });
  bus.on((batch) => music?.take(batch));
  bus.on((batch) => sfx?.take(batch));
  view.subscribe((m) => music?.agent(m.agent));
}
const hearFrom = (lead: { x: number; y: number } | null) => {
  const ground = groundTarget(controls.view.target, 0);
  audio.listen(ground.x, ground.z, controls.view.width);
  if (lead) audio.place(VOICE.anchor, lead.x, lead.y);
};
const frameStats = new FrameStats(performance.now());
const renderGuard = new RenderGuard(() => stage.scene, postRenderError(), undefined, () => frameStats.errors++);
const loop = new FrameLoop(
  (f) => requestAnimationFrame(f),
  render,
  () => {
    last = performance.now();
  },
  undefined,
  undefined,
  (error) => renderGuard.failed(error),
);
if (live)
  reportFrames(
    frameStats,
    () => ({
      geometries: stage.renderer.info.memory.geometries,
      textures: stage.renderer.info.memory.textures,
      programs: stage.renderer.info.programs?.length ?? 0,
      heapMb: heapMb(performance),
      width: canvas.width,
      height: canvas.height,
      pixelRatio: stage.renderer.getPixelRatio(),
      quality,
      focused: !loop.blurred,
      follow: controls.follow,
      warming: !primed,
      restores: restoresSeen(),
      panels: panelsOpen(document),
    }),
    () => document.visibilityState === "visible" && !loop.resting,
    postFrames(),
  );
// A restored GPU context (the desktop app ends WebKit's GPU process on return, wake and unlock) holds no shader,
// buffer or texture. The scene's shaders compile in parallel before the next draw, so no frame waits on them,
// and the warm-up runs again for everything else.
const specks = speckled();
let restoring: Promise<void> | null = null;
let restores = 0;
let restoresTold = 0;
function restoresSeen(): number {
  const n = restores - restoresTold;
  restoresTold = restores;
  return n;
}
stage.restored(() => {
  if (warm) {
    warm.finish();
    warm = null;
  }
  primed = false;
  const n = ++restores;
  restoring = stage.renderer
    .compileAsync(stage.scene, stage.camera)
    .catch(() => {})
    .then(() => {
      if (n !== restores) return;
      restoring = null;
      warmed = false;
      loop.wake();
    });
  loop.wake();
});
const ghosts = new Map<string, THREE.Object3D>();
const stillness = new Motion();
let seenGhosts = "";
let boardBox: THREE.Box3 | null = null;
const boardWatch: Watched[] = board ? [{ key: board, root: [board.group], bounds: () => (boardBox ??= new THREE.Box3().setFromObject(board.group)) }] : [];
const wake = () => loop.wake();
for (const type of ["pointerdown", "pointermove", "wheel", "dblclick"]) canvas.addEventListener(type, wake, { passive: true });
window.addEventListener("keydown", wake);
window.addEventListener("resize", wake);
document.addEventListener(SCENE_INSET_EVENT, wake);
media.addEventListener?.("change", wake);
// Dev check of first person's ceilings (`?ceilings`): on from the start, and reachable from the console.
if (new URLSearchParams(window.location.search).has("ceilings")) {
  ceilings.set(true);
  (window as unknown as { __ceilings?: unknown }).__ceilings = { view: ceilings, stage, eye: new THREE.PerspectiveCamera(70, canvas.clientWidth / Math.max(1, canvas.clientHeight), 0.05, 400) };
}

const focusOwner = opts.focus?.kind === "item" ? opts.focus.id : null;
let focusBox = focusOwner ? bounds.get(focusOwner) ?? null : null;

function focusOccluders(): string[] {
  if (!focusBox || !focusOwner) return [];
  const points: THREE.Vector3[] = [];
  for (const fx of [0.15, 0.5, 0.85])
    for (const fz of [0.15, 0.5, 0.85])
      for (const fy of [0.1, 0.5, 0.9]) points.push(new THREE.Vector3(focusBox.min.x + fx * (focusBox.max.x - focusBox.min.x), focusBox.min.y + fy * (focusBox.max.y - focusBox.min.y), focusBox.min.z + fz * (focusBox.max.z - focusBox.min.z)));
  const c = focusBox.getCenter(new THREE.Vector3());
  return [...ghosting.update(points, { x: c.x, z: c.z }, 0, new Set([focusOwner]))];
}

function updateGhosts(x: number, z: number, time: number, body: ActorFrame | null = null): void {
  const live = keepOf(world ? world.lives.values() : [], body);
  const points = body ? framePoints(body) : bodyPoints(x, z);
  // Framing one item ghosts what hides that item; any other view ghosts what hides the engram.
  // In first person nothing ghosts: the walls and the furniture stay solid (scene/first-person-view.ts).
  const solid = ceilings.on();
  const now = new Set(solid ? [] : focusOwner ? focusOccluders().filter((id) => !live.has(id)) : ghosting.update(points, { x, z }, time, live));
  // The station's walls, partitions, frames and kerbs ghost the same way while the engram is on the station floor.
  outdoor?.walls.update(!solid && !focusOwner && outdoor.outside({ x, y: z }) ? points : null, { x, z }, time);
  for (const [id, g] of ghosts)
    if (!now.has(id)) {
      stage.scene.remove(g);
      if (!live.has(id)) items.setHidden(id, false);
      ghosts.delete(id);
    }
  for (const id of now)
    if (!ghosts.has(id)) {
      const g = items.ghost(id);
      stage.scene.add(g);
      items.setHidden(id, true);
      ghosts.set(id, g);
    }
}

function stepScreen(time: number): void {
  const view = { camera: stage.camera, perPx: (stage.camera.right - stage.camera.left) / stage.camera.zoom / (canvas.clientWidth || window.innerWidth), hidden: (id: string) => ghosts.has(id) };
  screen.step(time, view);
  gameScreen.step(time, view);
  cinema?.step(time, view);
}

// Draws the frame.
function draw(_dt: number): void {
  const camera = ownerViewing() && owner ? owner.camera : stage.camera;
  if (frames === 0) launch.span("first_draw", () => stage.renderer.render(stage.scene, camera));
  else if (outdoor && launch.spans.station_draw === undefined) launch.span("station_draw", () => stage.renderer.render(stage.scene, camera));
  else stage.renderer.render(stage.scene, camera);
}

// A frame for something that changed: the loop wakes, or a still (`?t=`) draws once.
function redraw(): void {
  if (opts.frozenAt === null) loop.wake();
  else render();
}

function render(): void {
  const nowMs = performance.now();
  const gap = loop.steady && frames > 0 ? nowMs - last : null;
  const dt = Math.min((nowMs - last) / 1000, 0.1);
  if (frames > 0) {
    deltas.push(nowMs - last);
    if (deltas.length > 240) deltas.shift();
  }
  last = nowMs;
  const lit = sky(dt);
  const fading = neglect?.step(dt, frameCountSoFar() === 0) ?? false;
  const time = opts.frozenAt ?? (nowMs - startedAt) / 1000;
  if (live && world) {
    const frames = live.frame(world);
    live.drew();
    if (owner) {
      owner.update(dt, time, inset.now);
      const agent = world.bodies.get(FEED.agent);
      owner.greet(agent && "joints" in agent.rig ? agent.rig : null, frames.get(FEED.agent) ?? null, time, dt);
      if (owner.done) owner = null;
    }
    const viewing = ownerViewing();
    neglect?.working(choreWork(frames.values(), live.time(), bus.clock.smooth()), bus.clock.now());
    board?.update(live.lights());
    lamps.follow([...world.lives.values()].map((l) => anchorOf(l.root)));
    const lead = frames.get(FEED.agent) ?? null;
    const animTime = opts.reducedMotion ? 0 : time;
    drones?.update(bus.clock.smooth(), animTime);
    mops?.update(mopsNow());
    if (snaps) {
      const at = nowMs / 1000;
      const t = live.time();
      for (const [name, f] of frames) snaps.see(name, at, { x: f.x, y: f.y, opacity: f.opacity, trail: () => live.feed.cast.get(name)?.actor.trail(t) ?? null });
      for (const h of mops?.heard ?? []) snaps.see(`mop:${h.robot}`, at, h);
      drones?.poses().forEach((p, k) => (p.docked ? snaps.forget(`drone:${k}`) : snaps.see(`drone:${k}`, at, { x: p.x, y: p.z })));
    }
    const watch = hitches;
    if (watch) {
      const at = nowMs / 1000;
      const t = live.time();
      for (const [name, f] of frames)
        watch.see(name, at, { x: f.x, y: f.y, heading: f.heading, opacity: f.opacity, rootY: f.rootY, floor: floorAt(f.x, f.y), skeleton: f.skeleton, planted: !!f.frame.planted || f.phase === "walking", slides: { L: !!f.frame.feet.L?.slide, R: !!f.frame.feet.R?.slide }, trail: () => live.feed.cast.get(name)?.actor.trail(t) ?? null });
      for (const h of mops?.heard ?? []) watch.see(`mop:${h.robot}`, at, h);
      drones?.poses().forEach((p, k) => (p.docked ? watch.forget(`drone:${k}`) : watch.see(`drone:${k}`, at, { x: p.x, y: p.z, heading: p.heading })));
    }
    building.update(animTime, dt, doorwayActors([...frames.values()].map((f) => ({ x: f.x, y: f.y }))));
    outdoor?.update(animTime, dt, doorwayActors([...frames.values()].map((f) => ({ x: f.x, y: f.y }))));
    // The venues' robots as drawn this frame (after their update, so a root is never one frame stale).
    if (snaps) for (const v of outdoor?.venues ?? []) for (const r of v.roots?.() ?? []) snaps.see(`venue:${r.id}`, nowMs / 1000, r);
    if (watch) for (const v of outdoor?.venues ?? []) for (const r of v.roots?.() ?? []) watch.see(`venue:${r.id}`, nowMs / 1000, r);
    outdoorAt = lead ? { x: lead.x, y: lead.y } : null;
    items.update(animTime);
    station?.update(animTime);
    spa?.update(animTime);
    if (lead) updateGhosts(lead.x, lead.y, time, lead);
    if (viewing && owner) {
      // The map camera stays on the person's body: the key light and its shadows follow it (the eyes draw the frame).
      stage.frame(new THREE.Vector3(owner.x, 0, owner.y), OWNER_LIGHT_SPAN);
    } else if (focused) frameFocus(focused);
    else {
      const fresh = live.snapshots !== seenSnapshots;
      seenSnapshots = live.snapshots;
      const snap = frameCountSoFar() === 0 || fresh;
      if (lead) paceStep(pace, lead, dt, snap);
      else pace.seen = false;
      if (controls.follow && lead) {
        followStep(controls.view.target, lead, dt, snap);
        liftStep(lift, lead, solvedCentre(lead), pace, dt, snap);
      }
      followFrame(dt);
    }
    backdrop?.follow(stage.camera.position);
    if (viewing && owner) {
      audio.listen(owner.x, owner.y, OWNER_HEARING);
      if (lead) audio.place(VOICE.anchor, lead.x, lead.y);
    } else hearFrom(lead);
    sfx?.frame(frames, building.doorOpen(), nowMs / 1000);
    if (outdoor) sfx?.director.airlock(outdoor.doorOpen(), outdoor.doorCentres());
    sfx?.mops(mops?.heard ?? [], mops?.quiet ?? false);
    world.frameMarks({ quaternion: viewing && owner ? owner.camera.quaternion : stage.camera.quaternion, perPx: (stage.camera.right - stage.camera.left) / stage.camera.zoom / (canvas.clientWidth || window.innerWidth) });
    show(hud, `${demoLabel(lead?.move ?? "idle", lead?.phase ?? "idle")}\n${hint()}`);
    items.setDetail(viewing || stage.camera.right - stage.camera.left < DETAIL.width);
    screen.set(director.show(lead?.items ?? null, time, tvLang, null) ?? tvStill);
    gameScreen.set(games.show(lead?.items ?? null, time, tvLang, null) ?? gameStill);
    cinema?.set(lead?.items ?? null, time, tvLang, null, cinemaStill);
    stepScreen(time);
    const ghostKey = [...ghosts.keys()].join(",");
    const moved = stillness.step(stage.camera, [...world.watched(), ...boardWatch], [building, items, screen, ...(outdoor ? [outdoor] : []), ...(cinema ? [cinema] : []), ...(station ? [station] : []), ...(spa ? [spa] : []), ...(drones ? [drones] : []), ...(mops ? [mops] : [])]) || ghostKey !== seenGhosts || !warmed || (warm?.primer?.loaded ?? false) || lit || daylight.busy || fading || !!owner;
    seenGhosts = ghostKey;
    const fresh = views?.due(stage.camera) ?? false;
    if (!moved && !fresh && loop.idling) {
      frameCount(lead?.phase ?? "idle", frames, false);
      loop.next(true, Math.min(world.due(live.time()) * 1000 + REST_LATE, screen.dueMs(time), views?.dueMs(stage.camera) ?? Infinity, drones?.due(bus.clock.now()) ?? Infinity, mops?.due(mopsNow()) ?? Infinity));
      return;
    }
    if (restoring) {
      frameCount(lead?.phase ?? "idle", frames, false);
      loop.next(false);
      return;
    }
    warm?.primer?.step();
    const pxPerUnit = unitsToPx(stage.camera, canvas.width);
    if (specksDue(specks, pxPerUnit)) cullSpecks(stage.scene, specks, pxPerUnit, SPECK.cssPx * stage.renderer.getPixelRatio());
    mirrorStep();
    viewsStep();
    draw(dt);
    if (!warmed) {
      warmed = true;
      warm = warmUp(world.warm(spot("robot_station_1").stand));
    }
    if (warm?.primer?.finished) {
      warm.finish();
      warm = null;
      primed = true;
      launch.mark("warm");
      gpu?.arm();
    }
    frameCount(lead?.phase ?? "idle", frames);
    frameStats.frame(gap, performance.now() - nowMs, stage.renderer.info.render.calls, stage.renderer.info.render.triangles);
    loop.next(!moved, Math.min(world.due(live.time()) * 1000 + REST_LATE, screen.dueMs(time), views?.dueMs(stage.camera) ?? Infinity, drones?.due(bus.clock.now()) ?? Infinity, mops?.due(mopsNow()) ?? Infinity));
    return;
  }
  if (opts.demo && world && !demo) {
    draw(dt);
    if (opts.frozenAt === null) loop.next();
    return;
  }
  if (demo && world) {
    const frames = world.update(opts.frozenAt ?? (demo.length > 0 ? time % demo.length : time));
    lamps.follow([...world.lives.values()].map((l) => anchorOf(l.root)));
    const lead = frames.get(demo.cast[0].name);
    drones?.update(DRONE_STILL_MS + time * 1000, time);
    mops?.update(mopsNow());
    building.update(opts.reducedMotion ? 0 : time, opts.frozenAt === null ? dt : 1, doorwayActors([...frames.values()].map((f) => ({ x: f.x, y: f.y }))));
    outdoor?.update(opts.reducedMotion ? 0 : time, opts.frozenAt === null ? dt : 1, doorwayActors([...frames.values()].map((f) => ({ x: f.x, y: f.y }))));
    outdoorAt = lead ? { x: lead.x, y: lead.y } : null;
    items.update(opts.reducedMotion ? 0 : time);
    station?.update(opts.reducedMotion ? 0 : time);
    spa?.update(opts.reducedMotion ? 0 : time);
    if (lead) updateGhosts(lead.x, lead.y, time, lead);
    const v = opts.view === "house" ? houseView() : opts.view === "portrait" && lead ? fitBox([lead.x - PORTRAIT, lead.y - PORTRAIT, lead.x + PORTRAIT, lead.y + PORTRAIT], stage.aspect(), PORTRAIT_TOP, 1.02) : focused ?? fitBox(demo.focus, stage.aspect(), demo.top, 1.04);
    // A still's own camera direction (`view=top:` or `view=eye:`) holds in a demo too.
    if (focused?.direction) frameFocus(focused);
    else stage.frameWidth(v.target, v.width);
    world.frameMarks({ quaternion: stage.camera.quaternion, perPx: (stage.camera.right - stage.camera.left) / stage.camera.zoom / (canvas.clientWidth || window.innerWidth) });
    show(hud, `${demoLabel(demo.label, lead?.phase ?? "idle")}\n${hint()}`);
    items.setDetail(stage.camera.right - stage.camera.left < DETAIL.width);
    screen.set(director.show(lead?.items ?? null, time, tvLang, tvDemo) ?? tvStill);
    gameScreen.set(games.show(lead?.items ?? null, time, tvLang, gameDemo) ?? gameStill);
    cinema?.set(lead?.items ?? null, time, tvLang, cinemaDemo, cinemaStill);
    stepScreen(time);
    mirrorStep();
    viewsStep();
    draw(dt);
    frameCount(lead?.phase ?? "idle");
    if (opts.frozenAt === null) loop.next();
    return;
  }
  const state = opts.actor ? { ...evaluate(0, { reducedMotion: opts.reducedMotion }), x: opts.actor.x, y: opts.actor.y, heading: Math.PI / 4 } : evaluate(time, { reducedMotion: opts.reducedMotion });
  rig.root.position.set(state.x, 0, state.y);
  rig.root.rotation.y = state.heading;
  applyPose(rig, poseFor(state));
  rig.setOpacity(state.opacity);
  active.update(state);
  lamps.follow([anchorOf(active.group)]);
  const animTime = opts.reducedMotion ? 0 : time;
  drones?.update(DRONE_STILL_MS + time * 1000, animTime);
  mops?.update(mopsNow());
  building.update(animTime, opts.frozenAt === null ? dt : 1, doorwayActors([{ x: state.x, y: state.y }]));
  outdoor?.update(animTime, opts.frozenAt === null ? dt : 1, doorwayActors([{ x: state.x, y: state.y }]));
  outdoorAt = { x: state.x, y: state.y };
  items.update(animTime);
  station?.update(animTime);
  updateGhosts(state.x, state.y, time);

  if (focused) frameFocus(focused);
  else if (opts.view === "close") stage.frame(closeTarget, CLOSE_VIEW_HEIGHT);
  else if (opts.view === "behind") stage.frame(seatTarget, CLOSE_VIEW_HEIGHT, behindDir, 2.4);
  else if (opts.view === "side") stage.frame(seatTarget, CLOSE_VIEW_HEIGHT, sideDir, 1.15);
  else if (opts.view === "desk") stage.frame(deskTarget, DESK_VIEW_HEIGHT);
  else if (opts.view === "parked") stage.frame(parkedTarget, CLOSE_VIEW_HEIGHT + 0.4);
  else if (opts.view === "room") {
    charPos.set(state.x, 0.6, state.y);
    target.copy(roomCenter).lerp(charPos, opts.reducedMotion ? 0 : 0.1);
    stage.frame(target, ROOM_VIEW_HEIGHT);
  } else if (opts.view === "house") {
    const v = houseView();
    stage.frameWidth(v.target, v.width);
  } else {
    const snap = opts.frozenAt !== null || frames === 0;
    paceStep(pace, state, dt, snap);
    if (controls.follow) {
      followStep(controls.view.target, state, dt, snap);
      liftStep(lift, state, rigCentre(rig), pace, dt, snap);
    }
    followFrame(dt);
  }
  show(hud, `${label(state)}\n${hint()}`);
  items.setDetail(stage.camera.right - stage.camera.left < DETAIL.width);
  stepScreen(time);
  viewsStep();
  draw(dt);
  frameCount(state.phase);
  if (opts.frozenAt === null) loop.next();
}

let seenSnapshots = 0;
let probedAt: number | null = null;
const faceRay = new THREE.Raycaster();

function fxShown(lives: Iterable<{ root: THREE.Object3D }>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const l of lives)
    l.root.traverse((o) => {
      if (!o.name.startsWith("fx.") || !o.visible) return;
      for (let p = o.parent; p; p = p.parent) if (!p.visible) return;
      out[o.name] = (out[o.name] ?? 0) + 1;
    });
  return out;
}

function frameCountSoFar(): number {
  return frames;
}

function frameCount(phase = "demo", cast: Map<string, ActorFrame> | null = null, drawn = true): void {
  if (drawn) frames++;
  if (frames === 1 && drawn) {
    boot.ready("scene");
    launch.mark("first_frame");
  }
  const time = (performance.now() - startedAt) / 1000;
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  const info = stage.renderer.info.render;
  const hook: WorldProbe = Object.assign(probeOf(window), { ready: true, time, phase, frames, frameMs: mean(deltas), drawCalls: info.calls, triangles: info.triangles, ghosts: [...ghosts.keys()], tv: { ...screen.stats }, game: { ...gameScreen.stats }, cinema: cinema ? { ...cinema.stats, screen: { ...cinema.screen.stats } } : null, drones: drones ? { ...drones.stats(), shown: drones.group.parent === stage.scene } : null });
  if (drawn) {
    hook.firstDrawCalls ??= info.calls;
    if (layersLoaded) hook.steadyDrawCalls ??= info.calls;
  }
  const memory = (hook.memory ??= { geometries: 0, textures: 0, programs: 0 });
  memory.geometries = stage.renderer.info.memory.geometries;
  memory.textures = stage.renderer.info.memory.textures;
  memory.programs = stage.renderer.info.programs?.length ?? 0;
  hook.owner = owner?.probe() ?? null;
  if (mops) hook.mops = { shown: mops.group.visible, robots: mops.heard.length, ...mops.fx(), at: mops.heard.map((h) => ({ x: h.x, y: h.y, kind: h.kind })) };
  if (live && cast && world) {
    if (gpu) hook.gpu = gpu.gpu(primed);
    hook.live = { serverTime: bus.clock.now(), t: live.time(), offset: bus.clock.offset, seq: bus.seq, gaps: bus.gaps, snapshots: live.snapshots, events: live.events, open: live.world?.open ?? null, serving: live.serving, socket: bus.state };
    hook.actors = Object.fromEntries([...cast].map(([name, f]) => [name, { x: f.x, y: f.y, rootY: f.rootY, heading: f.heading, phase: f.phase, move: f.move, opacity: f.opacity }]));
    hook.lit = [...world.lives.keys()];
    hook.flights = world.flights.length;
    const kit = probeKit;
    if (kit) {
      const now = live.time();
      const bodies = [...world.bodies].map(([name, b]) => [name, b.actor] as [string, typeof b.actor]);
      const passed = probedAt === null ? {} : kit.passedBetween(bodies, probedAt, now);
      const since = probedAt ?? now;
      probedAt = now;
      // The item states shown since the last probe: sampled on the actors between the two frames, and every item_state told.
      const between = kit.itemsBetween(bodies, since, now, live.takeTrail());
      hook.scene = kit.sceneOf(live, cast, now, passed, since, between, hook);
      kit.exposeTimeline(hook, world.bodies, () => live.time());
      hook.fx = fxShown(world.lives.values());
      const rig = world.bodies.get(FEED.agent)?.rig;
      if (rig && "joints" in rig && rig.joints.head) {
        const f = kit.faceSeen(rig.joints.head, kit.eyesOf(rig.root), [world.group, items.group], faceRay);
        hook.face = { angle: (f.angle * 180) / Math.PI, hidden: f.hidden, shown: kit.faceShown(f), at: live.time() };
      }
    }
  }
}

watchVisibility(document, (v) => loop.setShown(v));
watchFocus(document, (f) => loop.setFocused(f));
void moves.then(() => launch.mark("moves")).catch(() => {});
launch.info = stage.renderer.info;
launch.mark("scene");
if (live) void import("./startup").then((m) => m.watchStartup(launch));
if (opts.frozenAt === null) loop.next();
else {
  render();
  window.addEventListener("resize", render);
  void Promise.all([screen.ready(), gameScreen.ready()]).then(() => render());
}
screen.onLoad(redraw);
gameScreen.onLoad(redraw);
