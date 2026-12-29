// Items that only stand outside, in the station's venues, and the venue (its kit of moves) each belongs to. The screen's
// stories name the place of such an item from it, and the About plan reads a venue's activities from its kit's moves.
export const VENUE_ITEMS: Record<string, string> = {
  cafe_table: "kafe",
  ...Object.fromEntries(["kamp_chair", "kamp_fire", "kamp_chest", "kamp_guitar_chest", "kamp_cooler", "kamp_grill", "kamp_stove", "kamp_fishing", "kamp_tent", "kamp_hammock"].map((i) => [i, "kamp"])),
  restoran_table: "restoran",
  ...Object.fromEntries(["bar_stool", "bar_high_table", "bar_station"].map((i) => [i, "barsokak"])),
  ...Object.fromEntries(["galeri_artwork", "galeri_drawing", "galeri_sculpture", "galeri_bench", "galeri_pool_seat"].map((k) => [k, "galeri"])),
  ...Object.fromEntries(["plaj_lane", "plaj_lounger", "plaj_towel", "plaj_sandcastle", "plaj_sunset_bench", "plaj_skip", "plaj_towel_shelf", "plaj_toy_rack", "plaj_buffet", "plaj_book_shelf"].map((i) => [i, "plaj"])),
  ...Object.fromEntries(["park_bench", "park_lawn", "park_picnic", "park_mat", "park_mat_rack", "park_kiosk", "park_book_shelf", "park_pull_up_bar", "park_parallel_bars", "park_stretch", "park_track", "park_trail", "park_jetty"].map((i) => [i, "park"])),
};
