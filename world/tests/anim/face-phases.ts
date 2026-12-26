import { VIEW_SEAT, glanceAt } from "../../src/anim/kits/station/seats";
import { STAND_VIEW, spotGlance } from "../../src/anim/kits/station/spots";
import { scopeView } from "../../src/anim/kits/station/scope";
import { ROAST } from "../../src/anim/kits/station/roast";
import { SKIP } from "../../src/anim/kits/station/skip";

export type FacePhase = { reason: string; during: (loopT: number) => boolean };

const VIEW =
  "A seat with a view faces what it is there for, and at the station that view lies wherever the venue puts it: the pond, the artificial horizon, a drawing, the monument or the campfire, so a seat whose view lies away from the camera turns the sitter's face from it while they watch; the sitter then looks round toward the camera side of the venue for the rest of the loop, so the face opens toward the camera again.";

const watching = (span: number[]) => (t: number) => glanceAt(span, t) < 0.999;
const standing = (span: number[]) => (t: number) => spotGlance(span, t) < 0.999;

const SCULPTURE =
  "The lecterns of the sculpture garden stand in front of their sculptures, and the plinths stand in rows on the far side of the lecterns from the camera, so a visitor reading the plaque and looking up at the sculpture turns their face from the camera; the visitor then turns toward the camera and looks round the garden for the rest of the loop.";
const FISHING =
  "The fishing spot stands on the camp lake's south shore and faces the water, which lies away from the camera, so the angler casts and watches the float with the face turned from the camera; after reeling in the angler turns toward the camera and looks round the camp for the rest of the loop.";

const SCOPE =
  "The camp telescope is a refractor whose eyepiece sits on a diagonal at the back of the tube, so the observer stoops over it and puts an eye to the eyepiece with the face turned down into it; the observer straightens to look up at the sky, points at it and then looks round toward the camera side of the camp.";
const ROASTING =
  "The marshmallow stumps stand on the camera side of the campfire, so a roaster at the fire faces it and holds the stick over the flames with the face turned toward the fire and, from the east stump, away from the camera; the roaster turns toward the camera to pull the toasted marshmallow off and eat it, then looks down at the stump to spear the next one.";
const SKIPPING =
  "The stone skipping spot stands on the beach shore and faces the lagoon, which lies away from the camera, so the thrower bends over the stone crate, weighs the stone in the hand, throws side-arm across the water and follows the stone's hops with the face turned from the camera; after the last splash the thrower turns toward the camera and looks round the beach.";

export const FACE_PHASES: Record<string, FacePhase> = {
  park_bench: { reason: VIEW, during: watching(VIEW_SEAT.park.glance) },
  sunset_bench: { reason: VIEW, during: watching(VIEW_SEAT.sunset.glance) },
  gallery_bench: { reason: VIEW, during: watching(VIEW_SEAT.gallery.glance) },
  campfire: { reason: VIEW, during: watching(VIEW_SEAT.fire.glance) },
  sculpture_view: { reason: SCULPTURE, during: standing(STAND_VIEW.sculpture.glance) },
  fishing: { reason: FISHING, during: standing(STAND_VIEW.fishing.glance) },
  camp_telescope: { reason: SCOPE, during: (t) => scopeView(t) > 0.001 },
  marshmallow: { reason: ROASTING, during: (t) => t < ROAST.withdraw[1] || t > ROAST.turn[0] },
  stone_skip: { reason: SKIPPING, during: (t) => t < SKIP.glance[0] + 0.6 || t > SKIP.home[0] },
};
