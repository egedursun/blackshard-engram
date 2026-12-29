import { kafeDrinkMove, kafeMealMove } from "../../src/anim/kits/kafe/guest";
import { KAFE_TABLE, SERVE } from "../../src/anim/kits/kafe/plan";
import { SHELL } from "../../src/station/kafe/scene";
import type { ServiceEntry } from "../../src/station/kafe/service";
import { installKafe } from "./fixture";
import { serviceSuite } from "./service-suite";

const recipe = installKafe();

serviceSuite({
  name: "café",
  service: recipe.service as ServiceEntry[],
  items: recipe.items,
  features: recipe.features as never,
  table: KAFE_TABLE,
  reach: SERVE.reach,
  partition: SHELL.partition,
  mealMove: kafeMealMove,
  drinkMove: kafeDrinkMove,
});
