import { restoranDrinkMove, restoranMealMove } from "../../src/anim/kits/kafe/guest";
import { RESTORAN_SERVED } from "../../src/anim/kits/kafe/plan";
import { RESTORAN_SHELL } from "../../src/station/restoran/scene";
import type { ServiceEntry } from "../../src/station/kafe/service";
import { serviceSuite } from "../kafe/service-suite";
import { installKafeSokak, isPart } from "./fixture";

const recipe = installKafeSokak();

// The restaurant's waiters run the café's service on their own, longer rails: the same gates hold at its 40 tables.
serviceSuite({
  name: "restaurant",
  service: recipe.service.filter(isPart("restoran_")) as ServiceEntry[],
  items: recipe.items,
  features: recipe.features.filter((f) => f.name.startsWith("restoran")) as never,
  table: RESTORAN_SERVED.item,
  reach: RESTORAN_SERVED.reach,
  partition: RESTORAN_SHELL.partition,
  mealMove: restoranMealMove,
  drinkMove: restoranDrinkMove,
});
