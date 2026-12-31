// What only a probed screen (`?probe`) reads each frame: the scene the actors make and whether the engram's face shows.
// It loads after the screen starts, so the startup JavaScript carries none of it (main.ts frameCount).
export { itemsBetween, passedBetween, sceneOf } from "./live/scene";
export { eyesOf, faceSeen, faceShown } from "./scene/face";
