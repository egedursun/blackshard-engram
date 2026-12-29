// The beach buffet's kiosk measures that the engram's lounger orders (anim/kits/plaj/buffet*.ts), the kiosk robot and
// its models (station/plaj/buffet*.ts) and the recipe (scripts/venues/plaj-buffet.mjs) agree on. Heights are metres
// above the station deck's top. "Counter-local" is the plaj_buffet item's own frame: x along the counter (east when it
// faces south), z towards its front (the guest's side), the centre of its top at the origin.

export const BUFFET_DIMS = {
  counter: {
    item: "plaj_buffet",
    // The guest's counter: a stone top 1.0 m high, 0.6 m deep.
    top: 1.0,
    depth: 0.6,
    // Where an order stands to be taken: on the counter's middle, a little towards the robot's side so both reach it
    // from where they stand.
    set: { x: 0, z: -0.05 },
    // Where the engram sets the empties down on its way out: the counter's west end, clear of the next order, which
    // the robot sets on the middle. The robot takes them from there into its dish return when it is free.
    back: { x: -0.85, z: -0.05 },
    // Everything set down stands this far over the top, so no face of it lies on the top's face.
    clear: 0.001,
  },
  // The back fitting the robot works at, facing north: its top is the café kitchen's work top (KIT.top), so the
  // café's fountain and blender beats (anim/kits/kafe/kitchen.ts) fit it as they are.
  work: 0.9,
  // The engram at the counter: it steps this far in from the item's stand, leaving its chest a hand's width off the
  // counter's front.
  guest: { step: 0.25 },
};
