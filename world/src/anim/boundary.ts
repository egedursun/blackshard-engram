// The segment boundary rule's numbers, shared by the Actor, the screen's snap log and the boundary gate.
// `start`: how far (m) a segment's first frame may sit from the rendered root before the screen walks the gap.
// `tail`: how long (s) the gate keeps sampling after a stream's last event, so the last exit plays out.
// `chunk`: how many streams one gate test replays.
// `before`, `dense`, `coarse`: the gate samples roots at the frame rate from `before` s ahead of every boundary until
// `dense` s after it (enter blends, cut exits and settles all end within it), and every `coarse` frames elsewhere.
// `settle`: the longest bridge walk (m) the gate accepts, one short step: an exit that leaves the body a few
// centimetres off the next move's first frame at the same spot. Any longer bridge means the server started a move
// somewhere it never walked the body, and fails the gate.
// `walk`: the longest gap (m) the screen bridges with a walk; a longer one (a play sent for a spot across the house)
// fades across in TELEPORT_FADE, so the play starts at most that late and never seconds behind the server.
export const BOUNDARY = { start: 0.05, tail: 8, chunk: 40, before: 0.25, dense: 3, coarse: 6, settle: 0.35, walk: 2.5 };
