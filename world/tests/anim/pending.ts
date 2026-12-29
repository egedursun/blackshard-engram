
export const ENCLOSED = new Set(["shower", "toilet", "cryo_in", "cryo_out"]);

export const CROUCH = new Set(["trash", "laundry", "dust", "drawing_search", "exercise.jump_rope", "exercise.punch_bag", "exercise.treadmill", "exercise.pull_up", "yoga", "park_yoga", "bowling_game", "plaj_sandcastle", "plaj_skip"]);

export const BENT_KNEES: Record<string, string> = {
  bowling_game:
    "A bowler lifts the ball from the return the way a heavy ball is lifted: knees bent and a moderate hinge at the hips with the back straight and the eyes on the ball, then stands up with it at the chest; going down and coming up passes through the standing height with the knees still bending or straightening, which the straight-knee rule for standing moves would flag, while every other joint limit still applies.",
  dance:
    "Dancing to a song keeps the knees soft: the groove bounces down on every beat and each step lands into a slight bend, as street and jazz dance are danced; the bounce passes the straight-knee limit for standing moves on the down beat and comes back up on the off beat, while every other joint limit still applies.",
  dance_practice:
    "Barre work bends the knees on purpose: a demi-plié lowers the hips over turned-out feet with the knees opening over the toes, and the combination drilled at the mirror keeps the same soft-kneed bounce as free dance; the straight-knee rule for standing moves does not hold for these, while every other joint limit still applies.",
  park_yoga:
    "The park's yoga is the house's yoga flow (hobby/floor.ts yogaAt) on a mat spread on the grass: the same crescent lunge and warrior II bend the front knee deep while the body stays upright, as yoga is taught; the straight-knee rule for standing moves does not hold for these poses, while every other joint limit still applies.",
  "exercise.park_run":
    "A jog lands on a flexed knee and keeps it bent through the stance, about 35 to 40 degrees at mid-stance as running is measured, so the leg absorbs the landing and pushes off; a straight stance knee would be a stiff-legged hop, while every other joint limit, the foot plants and the flight phase still apply.",
  yoga: "Yoga's crescent lunge and warrior II bend the front knee deep while the body stays upright, and stepping into and out of them softens the standing knee before the hips sink, as yoga is taught; the straight-knee rule for standing moves does not hold for these poses, while every other joint limit still applies.",
};

export const FACE_DOWN: Record<string, string> = {
  massage:
    "A table massage is given face-down, as a massage table with a face cradle is used: the engram lies prone with its face in the cradle's opening while the robot kneads its upper back, so the face is out of the camera's sight for the whole loop by design, and the spa's own test checks that the head looks down into the cradle; the facing, joint limit, squat and seam rules still apply.",
};

export const SLIDES: Record<string, string> = {
  bowling_game:
    "A bowling delivery ends in a slide: on the last step the left foot glides along the approach on the shoe's slide sole while the right foot trails on its toe, as the game is played; only the foot the move marks as sliding, during that step, is let move on the floor, and every other step, and every other check, still applies.",
};

const LIST: [string, string][] = [
];

export const PENDING = new Map<string, Set<string>>();
for (const [id, rule] of LIST) PENDING.set(id, new Set([...(PENDING.get(id) ?? []), rule]));

export function pending(id: string, rule: string): boolean {
  return !process.env.MOVES && !!PENDING.get(id)?.has(rule);
}
