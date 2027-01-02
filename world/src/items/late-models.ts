import * as archery from "./archery";
import * as bowling from "./bowling";
import * as cinema from "./cinema";
import * as dans from "./dans/index";
import * as go from "./go";
import * as greenhouse from "./greenhouse";
import * as hallway from "./hallway";
import * as hobby from "./hobby/index";
import * as karaoke from "./karaoke/index";
import * as makine from "./makine/index";
import * as music from "./music";
import * as spa from "./spa/index";
import * as mutfak from "./mutfak/index";
import * as pong from "./pong/index";
import type { LateGroup } from "./late";

export const LATE_MODELS: LateGroup[] = [cinema, music, hobby, bowling, archery, greenhouse, makine, dans, karaoke, spa, mutfak, pong, go, hallway];
