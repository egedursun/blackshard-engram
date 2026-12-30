import { describe, expect, it } from "vitest";
import { EK_B, MULTI_STOP } from "../src/anim/ekb";
import { hasMove, move } from "../src/anim/kits";
import { copiesOf } from "../src/anim/spots";
import { heldLayer, palmWorld } from "../src/fx/held";
import { ITEMS } from "../src/names";
import { runFor } from "./anim/harness";

const PASTIMES: [string, string, string][] = [
  ["coffee", "coffee_machine", "Kahve makinesi"],
  ["snack", "fridge", "Buzdolabı"],
  ["fruit", "kitchen_island", "Mutfak adası"],
  ["lounge", "sofa", "Köşe koltuk"],
  ["spin", "swivel_chair", "Döner koltuk"],
  ["puzzle", "coffee_table", "Sehpa"],
  ["listen_music", "music_player", "Müzik çalar"],
  ["stargaze", "glass_wall", "Cam duvar"],
  ["plants", "plant_wall", "Bitki duvarı"],
  ["handheld", "armchair", "Tekli koltuk"],
  ["read", "bookshelf", "Kitaplık"],
  ["read.bed", "bed", "Yatak"],
  ["listen_music.record_shelf", "record_shelf", "Plak rafı"],
  ["listen_music.jukebox", "jukebox", "Müzik kutusu"],
  ["wine", "wine_corner", "Şarap köşesi"],
  ["wardrobe", "wardrobe", "Gardırop"],
  ["mirror", "mirror", "Boy aynası"],
  ["aquarium", "aquarium", "Akvaryum"],
  ["swing", "hanging_chair", "Asılı koltuk"],
  ["telescope", "telescope", "Teleskop"],
  ["chess", "chess_table", "Satranç masası"],
  ["planet", "planet_model", "Gezegen maketi"],
  ["gallery", "gallery", "Tablo galerisi"],
  ["garden", "garden_bench", "İç bahçe bankı"],
  ["water_wall", "water_wall", "Su duvarı"],
  ["showcase", "showcase", "Vitrin"],
  ["view_sculpture", "sculpture", "Heykel"],
  ["window_seat", "window_seat", "Seyir koltuğu"],
  ["bench", "bench", "Bank"],
  ["console", "console", "Konsol"],
  ["gauges", "control_console", "Kontrol konsolu"],
  ["plant_walk", "water_recycler", "Su geri dönüşüm tankları"],
  ["dance", "dance_mark", "Dans işareti"],
  ["dance_practice", "ballet_barre", "Bale barı"],
  ["karaoke", "karaoke_stage", "Karaoke sahnesi"],
  ["swim", "swimming_pool", "Yüzme havuzu"],
  ["poolside", "pool_lounger", "Şezlong"],
  ["sauna", "sauna", "Sauna"],
  ["steam_room", "steam_room", "Buhar odası"],
  ["jacuzzi", "jacuzzi", "Jakuzi"],
  ["massage", "massage_table", "Masaj masası"],
  ["massage.chair", "massage_chair", "Masaj koltuğu"],
  ["wardrobe.cabin", "changing_cabin", "Soyunma kabini"],
  ["planter", "planter", "Saksılık"],
  ["nap.sofa", "sofa", "Köşe koltuk"],
  ["nap.armchair", "armchair", "Tekli koltuk"],
  ["nap.swivel_chair", "swivel_chair", "Döner koltuk"],
  ["nap.hanging_chair", "hanging_chair", "Asılı koltuk"],
  ["nap.window_seat", "window_seat", "Seyir koltuğu"],
  ["tv", "tv", "Televizyon"],
  ["guitar", "guitar", "Gitar ve sandalye"],
  ["violin", "violin", "Keman sehpası"],
  ["piano", "piano", "Kuyruklu piyano"],
  ["harp", "harp", "Arp"],
  ["flute", "flute", "Flüt rafı"],
  ["cigarette", "ashtray_stand", "Ayaklı kül tablası"],
  ["cigar", "cigar_chair", "Puro koltuğu"],
  ["tea", "samovar", "Semaver"],
  ["turkish_coffee", "sand_stove", "Kum ocağı"],
  ["ice_cream", "ice_cream_counter", "Dondurma tezgahı"],
  ["face_wash", "washbasin", "Aynalı lavabo"],
  ["shave", "washbasin", "Aynalı lavabo"],
  ["beard_trim", "washbasin", "Aynalı lavabo"],
  ["hair_comb", "washbasin", "Aynalı lavabo"],
  ["hair_dry", "washbasin", "Aynalı lavabo"],
  ["face_mask", "washbasin", "Aynalı lavabo"],
  ["cream", "washbasin", "Aynalı lavabo"],
  ["makeup", "vanity", "Makyaj masası"],
  ["nail_clip", "vanity", "Makyaj masası"],
  ["nail_polish", "vanity", "Makyaj masası"],
  ["perfume", "vanity", "Makyaj masası"],
  ["video_game", "game_console", "Oyun konsolu"],
  ["arcade", "arcade_cabinet", "Arcade makinesi"],
  ["pinball", "pinball_machine", "Pinball makinesi"],
  ["film", "cinema_seat", "Sinema koltuğu"],
  ["series", "cinema_seat", "Sinema koltuğu"],
  ["documentary", "cinema_seat", "Sinema koltuğu"],
  ["popcorn", "popcorn_machine", "Patlamış mısır makinesi"],
  ["darts", "dartboard", "Dart tahtası"],
  ["pool", "pool_table", "Bilardo masası"],
  ["pool.duel", "pool_table", "Bilardo masası"],
  ["table_tennis", "ping_pong_table", "Masa tenisi"],
  ["table_tennis.duel", "ping_pong_table", "Masa tenisi"],
  ["foosball", "foosball_table", "Langırt"],
  ["foosball.duel", "foosball_table", "Langırt"],
  ["go", "go_table", "Go masası"],
  ["go.duel", "go_table", "Go masası"],
  ["knitting", "craft_table", "El işi masası"],
  ["sewing", "craft_table", "El işi masası"],
  ["jewellery", "craft_table", "El işi masası"],
  ["calligraphy", "craft_table", "El işi masası"],
  ["origami", "craft_table", "El işi masası"],
  ["pottery", "pottery_wheel", "Çömlek çarkı"],
  ["scale_model", "workbench", "Maket ve oyma tezgâhı"],
  ["wood_carving", "workbench", "Maket ve oyma tezgâhı"],
  ["painting", "easel", "Şövale"],
  ["run_model_train", "train_table", "Model tren masası"],
  ["jigsaw", "puzzle_table", "Yapboz ve blok masası"],
  ["block_building", "puzzle_table", "Yapboz ve blok masası"],
  ["juggling", "juggling_spot", "Hokkabazlık alanı"],
  ["yoga", "yoga_mat", "Yoga matı"],
  ["meditation", "meditation_cushion", "Meditasyon minderi"],
  ["water_plants", "plant_bed", "Sera yatağı"],
  ["prune", "plant_bed", "Sera yatağı"],
  ["sow", "plant_bed", "Sera yatağı"],
  ["repot", "plant_bed", "Sera yatağı"],
  ["harvest", "plant_bed", "Sera yatağı"],
  ["pick_flowers", "plant_bed", "Sera yatağı"],
];

const STEP = 1 / 30;
const MARKERS = ["jump_rope", "dance_mark"];

const gap = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
const inside = (p: { x: number; y: number }, b: number[]) => p.x > b[0] && p.x < b[2] && p.y > b[1] && p.y < b[3];

const single = EK_B.filter((l) => (l.group === "activity" || l.group === "idle_time" || l.group === "chore") && l.item && hasMove(l.id) && !MULTI_STOP[l.id] && !l.id.startsWith("cryo_"));

describe("pastime items (spec 7.3)", () => {
  it("names every pastime's item as the spec does, in Turkish and English", () => {
    for (const [kind, item, name] of PASTIMES) {
      expect(EK_B.find((l) => l.id === kind)?.item, kind).toBe(item);
      expect(ITEMS[item]?.tr, kind).toBe(name);
      expect(ITEMS[item]?.en, kind).toBeTruthy();
    }
    expect(EK_B.filter((l) => l.group === "idle_time").map((l) => l.id)).toEqual(PASTIMES.map(([k]) => k));
  });
});

describe("the shape of an activity (spec 7.4)", () => {
  it("walks to the stand point, takes the pose point on entering and goes back to stand on leaving", () => {
    expect(single.length).toBeGreaterThan(30);
    const off: string[] = [];
    for (const l of single) {
      const m = move(l.id);
      for (const s of copiesOf(m.item!)) {
        const run = runFor(m, s.id, { loops: 1 });
        if (gap(run.actor.at(0), s.stand) >= 0.01) off.push(`${s.id} ${l.id} starts ${gap(run.actor.at(0), s.stand).toFixed(2)} m from stand`);
        if (gap(s.stand, s.pose) > 0.05 && gap(run.actor.at(m.enter), s.pose) >= 0.3) off.push(`${s.id} ${l.id} sits ${gap(run.actor.at(m.enter), s.pose).toFixed(2)} m from the pose point`);
        if (gap(run.actor.at(run.end), s.stand) >= 0.1) off.push(`${s.id} ${l.id} ends ${gap(run.actor.at(run.end), s.stand).toFixed(2)} m from stand`);
      }
    }
    expect(off).toEqual([]);
  });

  it("enters the item box only between entering and leaving", () => {
    for (const l of single) {
      const m = move(l.id);
      for (const s of copiesOf(m.item!)) {
        if (!MARKERS.includes(s.kind)) expect(inside(s.stand, s.box), `${s.id} stand is outside its box`).toBe(false);
        const run = runFor(m, s.id, { loops: 1 });
        const leave = run.stop! + m.exit + 1e-6;
        for (let t = 0; t <= run.end + 1; t += STEP) {
          if (!MARKERS.includes(s.kind) && inside(run.actor.at(t), s.box)) expect(t, `${s.id} ${l.id} is inside its box at ${t.toFixed(2)} s`).toBeLessThanOrEqual(leave);
        }
      }
    }
  });

  it("keeps a held plate, glass, book or cup with the character while it moves", () => {
    const kinds = new Set<string>();
    for (const id of ["eat", "drink", "coffee", "read", "wine", "listen_music.record_shelf"]) {
      const m = move(id);
      const run = runFor(m, copiesOf(m.item!)[0].id, { loops: 1 });
      const layer = heldLayer();
      let carried = 0;
      let last: { x: number; y: number } | null = null;
      let before = new Map<string, { x: number; y: number }>();
      for (let t = 0; t <= run.end; t += STEP) {
        const af = run.actor.at(t);
        layer.update(af);
        const shown = layer.shown();
        const walking = last !== null && gap(last, af) > 0.02;
        const now = new Map<string, { x: number; y: number }>();
        af.held.forEach((h, n) => {
          if (shown[n].opacity < 0.5) return;
          const at = shown[n].position;
          const key = `${h.kind}#${n}`;
          now.set(key, { x: at.x, y: at.z });
          if (h.hand && !h.at) expect(at.distanceTo(palmWorld(af, h.hand)), `${id} ${h.kind} in hand at ${t.toFixed(2)} s`).toBeLessThan(1e-6);
          kinds.add(h.kind);
          const prev = before.get(key);
          if (!walking || !prev || gap(prev, { x: at.x, y: at.z }) < 0.002) return;
          expect(Math.hypot(at.x - af.x, at.z - af.y), `${id} ${h.kind} moves with the character at ${t.toFixed(2)} s`).toBeLessThan(0.7);
          carried++;
        });
        before = now;
        last = { x: af.x, y: af.y };
      }
      if (MULTI_STOP[id]) expect(carried, `${id} carries what it holds between its stops`).toBeGreaterThan(0);
    }
    expect(kinds.size).toBeGreaterThanOrEqual(5);
  });
});
