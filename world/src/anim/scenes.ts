import { roomBox, type Box } from "../house";
import type { BodyType } from "../character/outfit";
import { flightSeconds, type Flight } from "../fx/capsule";
import type { Point } from "../layout";
import { Actor, SEGMENT_BLEND } from "./actor";
import { hasMove, move } from "./moves";
import { pathOf, WALK } from "./kits/kit";
import { BAYS, dockedAt } from "./bays";
import type { Origin } from "./kits/types";
import { animScript, focusOf, type Cast, type Script } from "./scripts";
import { spot, walkRoute } from "./spots";

const ROBOT_ROOM = roomBox("robot");

export const SCENE = {
  door: { x: ROBOT_ROOM[2] - 0.47, y: ROBOT_ROOM[1] + 4.5 },
  wake: 0.5,
  departGap: 0.35,
  robots: 4,
  capsuleAgent: { x: ROBOT_ROOM[0] + 6.68, y: ROBOT_ROOM[1] + 4.04, heading: Math.PI / 2 },
  capsuleRobot: { x: ROBOT_ROOM[0] + 10.88, y: ROBOT_ROOM[1] + 4.74, heading: -Math.PI / 2 },
  blueAt: 0.8,
  greenAt: 4.2,
  hold: 2.5,
  top: 2.6,
  pad: 0.8,
};

export const SCENES = ["dock_out", "dock_in", "lift_up", "lift_down", "capsules", "agent_run"] as const;

function walkTo(actor: Actor, from: Point, to: Point, start: number): number {
  const pts = walkRoute(from, to);
  const duration = pathOf(pts).length / WALK;
  actor.push({ type: "actor_move", start, duration, path: pts });
  return start + duration;
}

function bayId(bay: number): string {
  return BAYS[Math.min(Math.max(bay, 1), BAYS.length) - 1];
}

function leave(actor: Actor, bay: string, at: number): number {
  const s = spot(bay);
  const m = move("robot_dock_out");
  actor.push({ type: "animation_start", start: at, animation: m.id, item: bay });
  const done = at + m.loop;
  actor.push({ type: "animation_stop", at: done, animation: m.id });
  return walkTo(actor, s.pose, SCENE.door, done + m.exit);
}

function robotIn(bay: string): Actor {
  return new Actor({ robot: true, start: dockedAt(spot(bay)) });
}

function roomFocus(points: Point[]): Box {
  return focusOf(points, null, SCENE.pad);
}

export function sceneScript(name: string, bay: number, body: BodyType = "male"): Script {
  const id = bayId(bay);
  const s = spot(id);
  const cast: Cast[] = [];
  const flights: Flight[] = [];
  let length = 6;
  let focus: Box = roomFocus([s.stand, dockedAt(s), SCENE.door]);
  if (name === "dock_out") {
    const r = robotIn(id);
    length = leave(r, id, SCENE.wake) + SCENE.hold;
    cast.push({ name: "robot", actor: r });
  } else if (name === "dock_in") {
    const r = new Actor({ robot: true, start: { ...SCENE.door, heading: -Math.PI / 2 } });
    const arrive = walkTo(r, SCENE.door, s.pose, 0.3);
    const m = move("robot_dock_in");
    r.push({ type: "animation_start", start: arrive, animation: m.id, item: id });
    length = arrive + m.loop + SCENE.hold;
    cast.push({ name: "robot", actor: r });
  } else if (name === "lift_up") {
    const r = new Actor({ robot: true, start: { x: s.pose.x, y: s.pose.y, heading: s.poseLook } });
    const m = move("robot_lift_up");
    r.push({ type: "animation_start", start: -SEGMENT_BLEND, animation: m.id, item: id });
    r.push({ type: "animation_stop", at: m.loop - SEGMENT_BLEND, animation: m.id });
    const f = s.front(0, 0, 0.25);
    length = walkTo(r, { x: f[0], y: f[2] }, SCENE.door, m.loop - SEGMENT_BLEND + m.exit) + SCENE.hold;
    cast.push({ name: "robot", actor: r });
  } else if (name === "lift_down") {
    const r = robotIn(id);
    const m = move("robot_lift_down");
    r.push({ type: "animation_start", start: SCENE.wake, animation: m.id, item: id });
    length = SCENE.wake + m.loop + SCENE.hold;
    cast.push({ name: "robot", actor: r });
  } else if (name === "capsules") {
    const a = new Actor({ start: SCENE.capsuleAgent, body });
    const r = new Actor({ robot: true, start: SCENE.capsuleRobot });
    const agentMove = hasMove("agent_message") ? "agent_message" : "think";
    const robotMove = hasMove("parent_message") ? "parent_message" : "think";
    a.push({ type: "animation_start", start: 0.2, animation: agentMove, item: null });
    r.push({ type: "animation_start", start: 0.2, animation: "think", item: null });
    r.push({ type: "animation_stop", at: SCENE.greenAt - 1.2, animation: "think" });
    r.push({ type: "animation_start", start: SCENE.greenAt - 1.2, animation: robotMove, item: null });
    const blue = flightSeconds([SCENE.capsuleAgent.x, 1.5, SCENE.capsuleAgent.y], [SCENE.capsuleRobot.x, 1.5, SCENE.capsuleRobot.y]);
    flights.push({ color: "blue", from: "agent", to: "robot", start: SCENE.blueAt, duration: blue });
    flights.push({ color: "green", from: "robot", to: "agent", start: SCENE.greenAt, duration: blue });
    cast.push({ name: "agent", actor: a }, { name: "robot", actor: r });
    length = SCENE.greenAt + blue + 2;
    focus = roomFocus([SCENE.capsuleAgent, SCENE.capsuleRobot]);
  } else if (name === "agent_run") {
    const st = spot("robot_station_1");
    const a = new Actor({ start: { x: st.stand.x, y: st.stand.y, heading: st.look }, body });
    const m = move("agent_run");
    a.push({ type: "animation_start", start: 0, animation: m.id, item: st.id });
    const lever = m.enter + (m.beats?.find((b) => b.id === "lever")?.at ?? 0);
    a.push({ type: "animation_stop", at: m.enter + m.loop, animation: m.id });
    cast.push({ name: "agent", actor: a });
    let end = 0;
    for (let k = 0; k < SCENE.robots; k++) {
      const bid = BAYS[k];
      const r = robotIn(bid);
      end = Math.max(end, leave(r, bid, lever + k * SCENE.departGap));
      cast.push({ name: `robot${k + 1}`, actor: r });
    }
    length = end + SCENE.hold;
    focus = roomBox("robot");
  } else return animScript({ id: name, body });
  return { cast, flights, focus, top: SCENE.top, length, label: `${name}` };
}

export function sceneOrigins(name: string, bay: number): Origin[] {
  return sceneScript(name, bay).cast.map((c) => {
    const f = c.actor.frameAt(0);
    return { x: f.x, y: f.y, heading: f.heading };
  });
}
