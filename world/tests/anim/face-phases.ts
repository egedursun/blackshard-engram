import { sighting } from "../../src/anim/kits/gameroom/pool";
import { gameSighting, gameWalking } from "../../src/anim/kits/gameroom/pool-game";
import { foosWindows } from "../../src/anim/kits/gameroom/foosball";
import { inWindows } from "../../src/anim/kits/gameroom/sight";
import { tennisWindows } from "../../src/anim/kits/gameroom/tennis";
import { YOGA_DOWN } from "../../src/anim/kits/hobby/floor";
import { BENCH_WALL, facingWork } from "../../src/anim/kits/galeri";

export type FacePhase = { reason: string; during: (loopT: number) => boolean };

const CUE =
  "A pool player sights along the cue to the cue ball from the moment the body goes down over the rail until it rises after the follow-through, so the head and eyes follow the cue line instead of the camera; on the table's west long side that line runs east, 45° to 135° from the camera, and the face opens toward the camera again while the player walks, chalks and waits.";
const ROUND =
  "Against the owner the cue ball can lie anywhere, so the engram walks round the table to the stance behind it and back to its watching spot afterwards; it faces where it walks, so on the legs that lead away from the camera its back is to the camera, and the face opens toward it again once it stops.";
const RALLY =
  "A table tennis player's head and eyes follow the ball from the serve until the last ball flies long, because a stroke is timed by watching the ball onto the paddle; the rally runs along the table's east-west axis, so the face turns from the camera while the ball is in play and opens toward it again while the ball is caught, held and tossed back.";
const KEEP =
  "Keeping a table tennis ball up on the paddle is done by watching the ball onto the paddle at every hit, so the head and eyes stay on the ball from the drop to the catch and the face opens toward the camera again between runs.";
const FIELD =
  "A foosball player watches the ball on the field from the serve until it is in the goal, because every kick, block and pass is timed by the ball; the field lies below and in front of the player, so the face turns down from the camera while the ball is in play and opens toward it again while the ball is fetched from the goal and served from the cup.";

const FOLD =
  "In yoga the raised-arms stretch lifts the gaze to the hands, the swan dive and the forward fold hang the head below the hips toward the mat, and the crescent lunge reaches both arms overhead past the face, so from the raised arms through the dive, the fold, the lunge and the second fold the face turns from the camera; it opens toward the camera again on rising to mountain, in warrior II and in tree.";

const WORK =
  "In the gallery the works hang on the hall's far walls, the ones the camera sees, so looking at a work, stepping in to read its label and stepping back are done facing that wall with the back to the camera; the visitor turns three-quarter to the camera again before and after, taking in the room with the work in the corner of the eye.";
const WALL =
  "A gallery bench faces the wall of works it is there for, on the hall's far side, so while the sitter looks along those works and leans in to them the face is turned from the camera; before and after, the sitter sits three-quarter and looks out across the room toward the glass and the terrace, the face toward the camera.";

export const FACE_PHASES: Record<string, FacePhase> = {
  galeri_view_artwork: { reason: WORK, during: facingWork },
  galeri_view_own_drawing: { reason: WORK, during: facingWork },
  galeri_sit_bench: { reason: WALL, during: (t) => t >= BENCH_WALL[0] && t < BENCH_WALL[1] },
  yoga: { reason: FOLD, during: (t) => YOGA_DOWN.some(([a, b]) => t >= a && t < b) },
  pool: { reason: CUE, during: (t) => sighting("pool", t) },
  "pool.duel": { reason: CUE, during: (t) => sighting("pool.duel", t) },
  pool_game: { reason: `${CUE} ${ROUND}`, during: (t) => gameSighting(t) || gameWalking(t) },
  table_tennis: { reason: KEEP, during: (t) => inWindows(tennisWindows(true), t) },
  "table_tennis.duel": { reason: RALLY, during: (t) => inWindows(tennisWindows(false), t) },
  foosball: { reason: FIELD, during: (t) => inWindows(foosWindows(true), t) },
  "foosball.duel": { reason: FIELD, during: (t) => inWindows(foosWindows(false), t) },
};
