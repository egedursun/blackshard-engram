import { SERVE } from "../../src/anim/kits/kafe/plan";
import { SHELL } from "../../src/station/kafe/scene";
import type { ServiceEntry } from "../../src/station/kafe/service";
import { installKafe } from "./fixture";
import { kitchenSuite } from "./kitchen-suite";

const recipe = installKafe();

kitchenSuite({ name: "café", service: recipe.service as ServiceEntry[], features: recipe.features as never, reach: SERVE.reach, partition: SHELL.partition });
