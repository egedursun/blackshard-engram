import { it } from "vitest";
import { move } from "../../src/anim/kits";
import { itemsFor, runFor } from "../anim/harness";
import { actorProblems } from "../anim/snap";
import { timesOf, orderOfPark, PICNIC_STEPS, BENCH_STEPS } from "../../src/anim/kits/park/buffet-plan";
import { tripOf } from "../../src/anim/kits/park/buffet-trip";
import { buildCtx } from "../../src/anim/actor";

for (const id of (process.env.PROBE ?? "park_picnic.hamburger").split(","))
  it(`probe ${id}`, () => {
    const m = move(id);
    const item = itemsFor(m)[0];
    const T = timesOf(orderOfPark(id)!, null);
    const ctx = buildCtx(m, item, { x: 0, y: 0, heading: 0 }, null, false);
    const trip = tripOf(ctx);
    const steps = id.startsWith("park_picnic") ? PICNIC_STEPS : BENCH_STEPS;
    let at = T.leave + trip.own;
    const marks: string[] = [`leave ${T.leave.toFixed(2)} own ${trip.own.toFixed(2)} walk ${T.walk} enter ${T.enter} exit ${T.exit}`];
    for (const [k, v] of Object.entries(steps.enter)) { marks.push(`${k}@${at.toFixed(2)}`); at += v; }
    console.log(item, marks.join(" "));
    const run = runFor(m, item, { loops: 2 });
    console.log(actorProblems(run.actor, run.end).join("\n"));
  });
