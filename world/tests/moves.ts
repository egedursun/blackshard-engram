import * as kits from "../src/anim/kits";
import { useMoves } from "../src/anim/moves";
import { loadLateItems } from "../src/items/catalog";

useMoves(kits);

await loadLateItems();
