import * as THREE from "three";
import type { Actor, ActorFrame, ItemFx } from "../anim/actor";
import { FEED } from "../anim/feed";
import { itemPlacements } from "../items/catalog";
import { stationPlacements } from "../station/registry";
import type { Placement } from "../items/spec";
import type { Rig } from "../character/rig";
import type { Look } from "../character/outfit";
import type { LiveState } from "../live/state";
import type { Bus } from "../live/bus";
import type { World } from "../world";
import type { OwnerWorld } from "./first-person";
import { Outline } from "./outline";

// The person's own body's way into the live world (DUNYAYA-GIRIS.md), all of it in the person's own lazy chunk so the
// startup scripts carry none of it: the live state's frame (live/state.ts `frame`) is wrapped while the body is in,
// which hands over the world each frame. While the body plays a move at an item (owner/play.ts) it is one of the
// world's bodies under the name `owner`, drawn on the person's own rig, so it gets everything the engram's body gets
// there: the move's props in its hands, the item's effects (cups fill and empty, the TV shows its channel, the bed's
// covers), the veil of the steam and the sounds (the sound director hears every body of the frame). The screens that
// follow the engram's items (the TV, the cinema) see the person's channel first while the person watches.
//
// It also keeps, from the server's messages, which body holds each item copy (item_state), so the person is never
// offered a seat the engram (or a robot) holds or is walking to.

export const OWNER_BODY = "owner";

export const BRIDGE = {
  // An item with no model to measure is this tall for the look.
  tall: 1.1,
};

type Body = { rig: Rig | unknown; marks: { setHead(top?: number): void }; last: ActorFrame | null };

export class Bridge implements OwnerWorld {
  private world: World | null = null;
  private actor: Actor | null = null;
  private rig: Rig | null = null;
  private look: Look | null = null;
  private readonly frameOf: LiveState["frame"];
  private readonly holders = new Map<string, string | null>();
  private readonly unbus: () => void;
  private readonly outline: Outline;
  private readonly heights = new Map<string, number>();
  private placements: Map<string, Placement> | null = null;
  private patched: { sync: World["sync"]; setBody: World["setBody"] } | null = null;

  constructor(
    private readonly live: LiveState,
    bus: Bus | null,
    private readonly scene: THREE.Scene,
  ) {
    this.frameOf = live.frame;
    live.frame = (world: World) => this.step(world);
    this.unbus =
      bus?.on((batch) => {
        for (const env of batch) {
          const e = env.event;
          const states = e.type === "item_state" ? [e] : e.type === "snapshot" ? e.items : [];
          for (const s of states) for (const c of s.copies) this.holders.set(c.item_id, c.owner ?? null);
        }
      }) ?? (() => {});
    this.outline = new Outline(scene);
  }

  private step(world: World): Map<string, ActorFrame> {
    if (this.world !== world) this.patch(world);
    const frames = this.frameOf.call(this.live, world);
    const mine = this.actor ? (world.bodies.get(OWNER_BODY)?.last ?? null) : null;
    const lead = frames.get(FEED.agent);
    // The screens follow the engram's items: the person's TV or cinema show goes first while the person watches it
    // (or while the engram watches nothing there).
    if (mine && lead) {
      const screens = mine.items.filter((i) => !!i.tv && i.phase !== "idle");
      const theirs = (i: ItemFx) => lead.items.some((x) => x.tv && x.phase !== "idle" && x.move === i.move);
      const first = screens.filter((i) => i.phase === "enter" || i.phase === "loop" || !theirs(i));
      if (first.length) frames.set(FEED.agent, { ...lead, items: [...first, ...lead.items] });
    }
    return frames;
  }

  /// Keeps the person's body among the world's bodies while it plays (the feed's cast knows nothing of it), drawn
  /// on the person's own rig in the person's own look.
  private patch(world: World): void {
    this.unpatch();
    this.world = world;
    const sync = world.sync;
    const setBody = world.setBody;
    this.patched = { sync, setBody };
    world.sync = (cast) => {
      sync(this.actor ? [...cast, { name: OWNER_BODY, actor: this.actor }] : cast);
      this.own();
    };
    world.setBody = (body) => {
      setBody(body);
      this.own(true);
    };
  }

  private unpatch(): void {
    if (this.world && this.patched) {
      this.world.sync = this.patched.sync;
      this.world.setBody = this.patched.setBody;
    }
    this.patched = null;
  }

  private own(always = false): void {
    const w = this.world;
    const b = w?.bodies.get(OWNER_BODY) as Body | undefined;
    if (!w || !b || !this.rig || (!always && b.rig === this.rig)) return;
    if (b.rig !== this.rig) w.group.remove((b.rig as Rig).root);
    b.rig = this.rig;
    w.group.add(this.rig.root);
    b.marks.setHead(this.rig.headTop);
    if (this.look) this.actor?.fitTo(this.look.body, this.look.build);
  }

  now(): number {
    return this.live.time();
  }

  join(actor: Actor, rig: Rig, look: Look): void {
    this.actor = actor;
    this.rig = rig;
    this.look = look;
    actor.fitTo(look.body, look.build);
  }

  /// Out of the world's bodies again: the rig goes back to the scene, for the keys to pose.
  part(): void {
    this.actor = null;
    this.world?.remove(OWNER_BODY);
    if (this.rig) this.scene.add(this.rig.root);
    this.rig = null;
  }

  frame(): ActorFrame | null {
    return this.actor ? (this.world?.bodies.get(OWNER_BODY)?.last ?? null) : null;
  }

  engram(): ActorFrame | null {
    return this.world?.bodies.get(FEED.agent)?.last ?? null;
  }

  /// Who holds the copy `id` on the server (the engram, a robot), or is walking to play there.
  holder(id: string): string | null {
    const held = this.holders.get(id);
    if (held) return held;
    const agent = this.live.feed.cast.get(FEED.agent)?.actor;
    if (!agent) return null;
    const now = this.live.time();
    const list = agent.list();
    for (let i = list.length - 1; i >= 0; i--) {
      const e = list[i];
      if (e.type !== "animation_start") continue;
      if (e.start <= now) break;
      if (e.item === id) return FEED.agent;
    }
    return null;
  }

  private placement(id: string): Placement | undefined {
    if (!this.placements || !this.placements.has(id)) this.placements = new Map([...itemPlacements(), ...stationPlacements()].map((p) => [p.id, p]));
    return this.placements.get(id);
  }

  /// How tall the item is (its model's top), measured once.
  height(id: string): number {
    const known = this.heights.get(id);
    if (known !== undefined) return known;
    const p = this.placement(id);
    const m = p ? this.outline.model(p) : null;
    const top = m ? new THREE.Box3().setFromObject(m).max.y : NaN;
    const h = Number.isFinite(top) && top > 0.05 ? top : BRIDGE.tall;
    this.heights.set(id, h);
    return h;
  }

  /// The rim round the item the crosshair rests on (owner/outline.ts), or none.
  glow(g: { id: string } | null): void {
    this.outline.show(g ? (this.placement(g.id) ?? null) : null);
  }

  /// The props the body holds now, where they are and what space they take (the ride camera frames them, the probe
  /// checks they are in view): each shown prop's bounds in the world.
  props(): { position: THREE.Vector3; box: THREE.Box3 }[] {
    const b = this.actor ? (this.world?.bodies.get(OWNER_BODY) as { held?: { group: THREE.Group } } | undefined) : undefined;
    const out: { position: THREE.Vector3; box: THREE.Box3 }[] = [];
    if (!b?.held) return out;
    b.held.group.updateMatrixWorld(true);
    for (const o of b.held.group.children) {
      if (!o.visible) continue;
      let lit = false;
      o.traverse((m) => {
        const mat = (m as THREE.Mesh).material as THREE.Material | undefined;
        if ((m as THREE.Mesh).isMesh && m.visible && mat && !Array.isArray(mat) && mat.opacity > 0.3) lit = true;
      });
      if (!lit) continue;
      const box = new THREE.Box3().setFromObject(o);
      if (box.isEmpty()) continue;
      out.push({ position: box.getCenter(new THREE.Vector3()), box });
    }
    return out;
  }

  dispose(): void {
    if (this.actor) this.part();
    this.unpatch();
    delete (this.live as { frame?: unknown }).frame;
    this.unbus();
    this.outline.dispose();
  }
}
