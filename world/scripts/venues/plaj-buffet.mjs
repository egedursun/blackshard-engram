// The beach buffet by the gate (DISARI.md "Plaj"; owner 29 Dec): a small kiosk whose robot makes cold drinks and the
// cold-buffet meals and snacks from the house menus in view behind its counter and sets each order on the counter.
// The engram takes it from there to its lounger and brings the empties back. The book shelf for reading on a lounger
// stands on the kiosk's west face, on the walkway to the pool deck. Venue-local coordinates, as in plaj.mjs.

export const PLAJ_BUFFET = {
  // The kiosk's back fitting along the north (cold cabinet, blender, shelves) and the counter in front of it.
  back: [22.3, 8.9, 27.4, 9.5],
  counter: [22.6, 10.5, 26.0, 11.2],
  // Where the guest stands at the counter and where the robot works behind it, between the back fitting and the
  // counter, facing south.
  stand: 0.45,
  robot: { id: "plaj_robot", post: [24.3, 9.95], spot: [24.3, 10.85, 1.0] },
  shelf: { box: [21.85, 9.6, 22.25, 10.8], reach: 0.45 },
};

const r3 = (x) => Math.round(x * 1000) / 1000 + 0;

export function plajBuffet(v, at, out) {
  const B = PLAJ_BUFFET;
  const bx = (b) => at(b).map(r3);
  const pt = (p) => {
    const b = at([p[0], p[1], p[0], p[1]]);
    return [r3(b[0]), r3(b[1])];
  };
  const c = B.counter;
  const cx = (c[0] + c[2]) / 2;
  const cy = (c[1] + c[3]) / 2;
  out.items.push({ id: "plaj_buffet_1", item: "plaj_buffet", room: v.id, name: "plaj büfesi", box: bx(c), stand: pt([cx, c[3] + B.stand]), look: pt([cx, cy]), pose: pt([cx, c[3] + B.stand]), pose_look: pt([cx, cy]) });
  const s = B.shelf.box;
  const sy = (s[1] + s[3]) / 2;
  const sx = (s[0] + s[2]) / 2;
  out.items.push({ id: "plaj_book_shelf_1", item: "plaj_book_shelf", room: v.id, name: "plaj kitap rafı", box: bx(s), stand: pt([s[0] - B.shelf.reach, sy]), look: pt([sx, sy]), pose: pt([s[0] - B.shelf.reach, sy]), pose_look: pt([sx, sy]) });
  out.obstacles.push({ name: "plaj bufe arka tezgahi", box: bx(B.back), face: "south" });
  out.features.push({ kind: "kiosk", name: "plaj bufesi", box: bx([B.back[0], B.back[1], B.back[2], c[3]]) });
  out.service.push({ id: B.robot.id, post: pt(B.robot.post), spot: [...pt(B.robot.spot), B.robot.spot[2]], counter: "plaj_buffet_1" });
}
