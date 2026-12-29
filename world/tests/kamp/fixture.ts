import { useStation } from "../station-setup";

// The camp as the station generates it, registered the way the screen does once the station has loaded.
export function installKamp(): void {
  useStation();
}
