import { mergeConfig } from "vite";

import base from "../vite.config";

export default mergeConfig(base, {
  cacheDir: "node_modules/.vite-e2e",
  clearScreen: false,
  server: { hmr: false, watch: { ignored: ["**/*"] } },
});
