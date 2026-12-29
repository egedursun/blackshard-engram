import { RESTORAN_SERVED } from "../../src/anim/kits/kafe/plan";
import { RESTORAN_SHELL } from "../../src/station/restoran/scene";
import type { ServiceEntry } from "../../src/station/kafe/service";
import { kitchenSuite } from "../kafe/kitchen-suite";
import { installKafeSokak, isPart } from "./fixture";

const recipe = installKafeSokak();

// The restaurant's open kitchen is the café's kitchen moved whole: the same gates hold there.
kitchenSuite({
  name: "restaurant",
  service: recipe.service.filter(isPart("restoran_")) as ServiceEntry[],
  features: recipe.features.filter((f) => f.name.startsWith("restoran")) as never,
  reach: RESTORAN_SERVED.reach,
  partition: RESTORAN_SHELL.partition,
});
