import * as exercise from "../../src/anim/kits/park/exercise";
import { sweepSuite } from "./suite";

// The park's exercise moves (the laps, the pull-up bar, the parallel bars and the stretching rails) at their items.
sweepSuite("park exercise", [{ kind: "park exercise", moves: exercise.MOVES }]);
