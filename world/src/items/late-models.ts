import * as archery from "./archery";
import * as bowling from "./bowling";
import * as cinema from "./cinema";
import * as music from "./music";
import type { LateGroup } from "./late";

export const LATE_MODELS: LateGroup[] = [cinema, music, bowling, archery];
