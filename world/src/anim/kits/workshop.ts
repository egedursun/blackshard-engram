import type { Kit } from "./types";
import { DRAFTING_MOVES, draftingFx } from "./workshop/drafting";
import { SYNTH_MOVES, synthFx } from "./workshop/synth";
import { TYPEWRITER_MOVES, buildLiveTypewriter, typewriterFx } from "./workshop/typewriter";
import { WHITEBOARD_MOVES, whiteboardFx } from "./workshop/whiteboard";

export const KITS: Kit[] = [
  { kind: "typewriter", moves: TYPEWRITER_MOVES, build: buildLiveTypewriter, fx: typewriterFx },
  { kind: "whiteboard", moves: WHITEBOARD_MOVES, fx: whiteboardFx },
  { kind: "drawing_table", face: 1, moves: DRAFTING_MOVES, fx: draftingFx },
  { kind: "synthesizer", face: 1, moves: SYNTH_MOVES, fx: synthFx },
];
