import { lookFor } from "../../src/character/outfit";
import { clipSuite } from "./clip";

clipSuite("builds", (body) => (["slim", "large"] as const).map((build) => ({ name: build, look: lookFor(body, undefined, build) })));
