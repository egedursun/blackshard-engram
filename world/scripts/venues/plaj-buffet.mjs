// The beach buffet by the gate (DISARI.md "Plaj"; owner 29 Dec): a small kiosk whose robot makes cold drinks and the
// cold-buffet meals and snacks from the house menus in view behind its counter and sets each order on the counter.
// The engram takes it from there to its lounger and brings the empties back. The book shelf for reading on a lounger
// stands at the kiosk's west end, on the walkway to the pool deck. Venue-local coordinates, as in plaj.mjs.
//
// Behind the counter the robot works along the back fitting, facing north, in a corridor closed at both ends (the
// book shelf at the west, the counter's cold end at the east), so nobody else ever walks behind the counter:
//   - the drinks line (the café kitchen's drinks station measures, anim/kits/kafe/kitchen.ts KIT.drinks, from the
//     centre of `drinks`): the blender and the drinks fountain, the glasses on a tray between them;
//   - the dish bin the empties go into, at the fitting's west end;
//   - the ice cream well;
//   - the stacks of plates and bowls, the cutlery pot and the prep board;
//   - the cold cabinet with two sliding doors: the cold trays of the buffet's meals behind the west one, the snacks
//     behind the east one.

export const PLAJ_BUFFET = {
  back: [22.3, 8.8, 27.4, 9.5],
  counter: [22.6, 10.55, 26.0, 11.15],
  // The counter's cold end that closes the robot's corridor at the east: a chilled bottle display.
  end: [26.0, 10.55, 27.4, 11.15],
  stand: 0.45,
  // The café drinks station's box, laid over the back fitting's west end 0.1 m forward of it (the robot works 0.1 m
  // further out than in the café, clear of what stands at the top's front): its equipment offsets put the blender at
  // 22.95 and the fountain at 23.75. Nothing hangs over the top: the robot leans over everything it works at.
  drinks: [22.3, 8.9, 25.5, 9.6],
  bin: { x: 22.58, w: 0.3, d: 0.3, depth: 0.45 },
  glasses: 23.44,
  // The ice cream well (the house ice cream counter's three tubs under a sliding glass lid, its scoop in a cup of
  // water beside them), between the drinks line and the board.
  ice: { x: 24.2, cup: 24.39 },
  board: { x: 25.23, w: 0.3, d: 0.3 },
  // The cutlery pot beside the board: forks, spoons and chopsticks standing in it.
  cutlery: 24.6,
  // The stacks of plates and bowls the robot takes from, on the top beside the board.
  plates: 24.96,
  bowls: 24.74,
  cabinet: { box: [25.6, 8.8, 27.35, 9.5], split: 26.65, height: 1.9 },
  // The robot's post (it waits there facing the back fitting), its working line along the fitting (0.3 m off the
  // top's front, so its hands clear what stands at the front as it walks along) and the line it walks to in front of
  // the counter.
  robot: { id: "plaj_robot", post: [24.3, 9.8], work: 9.8, walk: 10.2 },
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
  // Venue-local x and y to world x and y (the venue is not rotated).
  const wx = (x) => pt([x, 0])[0];
  const wy = (y) => pt([0, y])[1];
  const c = B.counter;
  const cx = (c[0] + c[2]) / 2;
  const cy = (c[1] + c[3]) / 2;
  out.items.push({ id: "plaj_buffet_1", item: "plaj_buffet", room: v.id, name: "plaj büfesi", box: bx(c), stand: pt([cx, c[3] + B.stand]), look: pt([cx, cy]), pose: pt([cx, c[3] + B.stand]), pose_look: pt([cx, cy]) });
  const s = B.shelf.box;
  const sy = (s[1] + s[3]) / 2;
  const sx = (s[0] + s[2]) / 2;
  out.items.push({ id: "plaj_book_shelf_1", item: "plaj_book_shelf", room: v.id, name: "plaj kitap rafı", box: bx(s), stand: pt([s[0] - B.shelf.reach, sy]), look: pt([sx, sy]), pose: pt([s[0] - B.shelf.reach, sy]), pose_look: pt([sx, sy]) });
  out.obstacles.push({ name: "plaj bufe arka tezgahi", box: bx(B.back), face: "south" });
  out.obstacles.push({ name: "plaj bufe soguk ucu", box: bx(B.end), face: "south" });
  out.features.push({ kind: "kiosk", name: "plaj bufesi", box: bx([B.back[0], B.back[1], B.end[2], c[3]]) });
  const R = B.robot;
  const C = B.cabinet;
  out.service.push({
    id: R.id,
    counter: "plaj_buffet_1",
    kiosk: {
      back: bx(B.back),
      drinks: bx(B.drinks),
      counter: bx(c),
      end: bx(B.end),
      bin: { x: wx(B.bin.x), w: B.bin.w, d: B.bin.d, depth: B.bin.depth },
      glasses: wx(B.glasses),
      ice: { x: wx(B.ice.x), cup: wx(B.ice.cup) },
      board: { x: wx(B.board.x), w: B.board.w, d: B.board.d },
      cutlery: wx(B.cutlery),
      plates: wx(B.plates),
      bowls: wx(B.bowls),
      cabinet: { box: bx(C.box), split: wx(C.split), height: C.height },
      post: pt(R.post),
      work: wy(R.work),
      walk: wy(R.walk),
    },
  });
}
