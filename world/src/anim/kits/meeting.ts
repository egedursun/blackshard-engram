import { IN_PLACE } from "../ekb";
import { KITS as PHONE } from "./meeting/phone";
import { KITS as AGENTS } from "./meeting/agents";
import { KITS as TABLE } from "./meeting/table";
import type { Kit } from "./types";

export const KITS: Kit[] = [...TABLE, { kind: IN_PLACE, moves: [...PHONE.flatMap((k) => k.moves), ...AGENTS.flatMap((k) => k.moves)] }];
