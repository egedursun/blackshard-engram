import { CORE_KIT } from "./command/core";
import { HACKER_KIT } from "./command/hacker";
import { KANBAN_KIT } from "./command/kanban";
import { SWITCH_KIT } from "./command/switches";
import type { Kit } from "./types";

export const KITS: Kit[] = [HACKER_KIT, CORE_KIT, KANBAN_KIT, SWITCH_KIT];
