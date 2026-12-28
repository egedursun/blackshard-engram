use serde_json::{json, Value};

pub const ROOM: &str = "mutfak";
pub const STOVE: &str = "studio_stove";
pub const OVEN: &str = "studio_oven";
pub const FRYER: &str = "fryer";
pub const FRIDGE: &str = "studio_fridge";
pub const PANTRY: &str = "studio_pantry";
pub const SINK: &str = "studio_sink";
pub const COUNTER: &str = "studio_counter";
pub const TABLE: &str = "studio_table";
pub const HERE: &str = "here";
pub const MOVE_PREFIX: &str = "cook.";
pub const COOKED: &str = "eat.cooked";
pub const COOK_PERMILLE: u64 = 250;
pub const TRAY_ID: &str = "tray";

pub const STATIONS: [&str; 8] = [FRIDGE, PANTRY, SINK, COUNTER, STOVE, FRYER, OVEN, TABLE];

pub const NEW_PROPS: [&str; 7] = ["studio_stove", "studio_oven", "grill_pan", "fryer", "rolling_pin", "whisk", "deep_bowl"];

pub const APPROVED_EXTRAS: [(&str, &str); 5] = [
    ("tray", "tepside diz ya da katla"),
    ("oven_mitt", "eldivenle çıkar, dilimle"),
    ("tongs", "maşayla bir kez çevir"),
    ("ladle", "kepçeyle tabağa ya da kâseye al"),
    ("skewer", "köfteyi yoğur, şişe diz"),
];

pub const REUSED_PROPS: [&str; 11] = [
    "plate",
    "bowl",
    "cutting_board",
    "knife",
    "pot",
    "pan",
    "basket",
    "fork",
    "spoon",
    "chopsticks",
    "greenhouse_produce",
];

pub const SHARED_MOVES: [&str; 3] = ["chop", "stir", "flip"];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Method {
    Pan,
    Pot,
    Oven,
    Grill,
    Dough,
    Wrap,
    Fry,
    Prep,
}

impl Method {
    pub const ALL: [Method; 8] = [
        Method::Pan,
        Method::Pot,
        Method::Oven,
        Method::Grill,
        Method::Dough,
        Method::Wrap,
        Method::Fry,
        Method::Prep,
    ];

    pub fn as_str(self) -> &'static str {
        match self {
            Method::Pan => "pan",
            Method::Pot => "pot",
            Method::Oven => "oven",
            Method::Grill => "grill",
            Method::Dough => "dough",
            Method::Wrap => "wrap",
            Method::Fry => "fry",
            Method::Prep => "prep",
        }
    }

    pub fn move_id(self) -> &'static str {
        match self {
            Method::Pan => "cook.pan",
            Method::Pot => "cook.pot",
            Method::Oven => "cook.oven",
            Method::Grill => "cook.grill",
            Method::Dough => "cook.dough",
            Method::Wrap => "cook.wrap",
            Method::Fry => "cook.fry",
            Method::Prep => "cook.prep",
        }
    }

    pub fn way(self) -> &'static Way {
        WAYS.iter().find(|w| w.method == self).unwrap_or(&WAYS[0])
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Source {
    Fridge,
    Pantry,
}

impl Source {
    pub fn item(self) -> &'static str {
        match self {
            Source::Fridge => FRIDGE,
            Source::Pantry => PANTRY,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Step {
    pub id: &'static str,
    pub moves: &'static [&'static str],
    pub at: &'static str,
}

const fn step(id: &'static str, moves: &'static [&'static str], at: &'static str) -> Step {
    Step { id, moves, at }
}

pub const START: [Step; 3] = [
    step("take_ingredients_fridge_or_pantry", &["take"], FRIDGE),
    step("wash_at_sink_if_needed", &["wash"], SINK),
    step("put_on_counter", &["set_down"], COUNTER),
];

pub const END: [Step; 5] = [
    step("plate_it", &["plate"], HERE),
    step("final_touch", &["garnish"], HERE),
    step("carry_to_table", &["carry"], TABLE),
    step("eat", &["eat"], TABLE),
    step("leave_plate_at_sink", &["leave_plate"], SINK),
];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Way {
    pub method: Method,
    pub steps: &'static [Step],
    pub washes: bool,
    pub cooking: bool,
}

pub const WAYS: [Way; 8] = [
    Way {
        method: Method::Pan,
        steps: &[
            step("chop_on_board", &["chop"], COUNTER),
            step("pan_on_stove_add_oil", &["vessel_on"], STOVE),
            step("pour_ingredients", &["pour"], STOVE),
            step("stir_or_flip", &["stir", "flip"], STOVE),
            step("stove_off", &["knob"], STOVE),
        ],
        washes: true,
        cooking: true,
    },
    Way {
        method: Method::Pot,
        steps: &[
            step("chop", &["chop"], COUNTER),
            step("pot_water_or_oil_on_stove", &["vessel_on"], STOVE),
            step("add_ingredients", &["pour"], STOVE),
            step("stir_lid_wait_boil", &["stir_wait"], STOVE),
            step("ladle_to_plate_or_bowl", &["ladle"], STOVE),
        ],
        washes: true,
        cooking: true,
    },
    Way {
        method: Method::Oven,
        steps: &[
            step("chop", &["chop"], COUNTER),
            step("arrange_or_layer_on_tray", &["arrange"], COUNTER),
            step("open_oven_insert_tray", &["oven_in"], OVEN),
            step("wait_looking_through_glass", &["watch"], OVEN),
            step("take_out_with_mitt_slice", &["oven_out"], OVEN),
        ],
        washes: true,
        cooking: true,
    },
    Way {
        method: Method::Grill,
        steps: &[
            step("prepare_meat_or_veg_knead_or_skewer", &["shape"], COUNTER),
            step("heat_grill_pan", &["vessel_on"], STOVE),
            step("lay_on", &["arrange"], STOVE),
            step("flip_once_with_tongs", &["flip"], STOVE),
            step("take_off", &["lift"], STOVE),
        ],
        washes: true,
        cooking: true,
    },
    Way {
        method: Method::Dough,
        steps: &[
            step("knead_flour_water_in_bowl", &["knead"], COUNTER),
            step("roll_out_with_rolling_pin", &["roll_out"], COUNTER),
            step("cut_fill_close", &["fill"], COUNTER),
            step("boil_manti_or_pan_or_oven", &["finish"], STOVE),
        ],
        washes: false,
        cooking: true,
    },
    Way {
        method: Method::Wrap,
        steps: &[
            step("chop_fine", &["chop"], COUNTER),
            step("lay_sheet_lavash_or_seaweed", &["lay_sheet"], COUNTER),
            step("arrange_filling", &["arrange"], COUNTER),
            step("roll", &["roll_up"], COUNTER),
            step("slice_sushi_kimbap_or_leave_whole", &["slice", "press"], COUNTER),
        ],
        washes: true,
        cooking: true,
    },
    Way {
        method: Method::Fry,
        steps: &[
            step("chop_or_slice", &["chop"], COUNTER),
            step("turn_on_fryer", &["knob"], FRYER),
            step("basket_into_oil", &["basket_down"], FRYER),
            step("wait_shake_once", &["shake"], FRYER),
            step("lift_drain_salt", &["drain"], FRYER),
        ],
        washes: true,
        cooking: true,
    },
    Way {
        method: Method::Prep,
        steps: &[
            step("chop", &["chop"], COUNTER),
            step("mix_in_deep_bowl_or_arrange_on_bread", &["stir", "arrange"], COUNTER),
            step("pour_dressing", &["pour"], COUNTER),
            step("toss_or_close", &["stir", "press"], COUNTER),
        ],
        washes: true,
        cooking: false,
    },
];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Dish {
    pub id: &'static str,
    pub method: Method,
    pub source: Source,
    pub alt: bool,
}

const fn dish(id: &'static str, method: Method, source: Source, alt: bool) -> Dish {
    Dish { id, method, source, alt }
}

use Method::{Dough, Fry, Grill, Oven, Pan, Pot, Prep, Wrap};
use Source::{Fridge as F, Pantry as Pa};

pub const MENU: [Dish; 42] = [
    dish("omelette", Pan, F, true),
    dish("shakshuka", Pan, F, false),
    dish("fried_eggs", Pan, F, false),
    dish("fried_rice", Pan, Pa, false),
    dish("pad_thai", Pan, Pa, false),
    dish("steak", Pan, F, true),
    dish("lentil_stew", Pot, Pa, false),
    dish("tomato_soup", Pot, F, false),
    dish("spaghetti", Pot, Pa, false),
    dish("pilaf", Pot, Pa, false),
    dish("curry", Pot, F, false),
    dish("bean_stew", Pot, Pa, false),
    dish("pizza", Oven, Pa, false),
    dish("lasagne", Oven, Pa, false),
    dish("baked_potato", Oven, F, false),
    dish("moussaka", Oven, F, false),
    dish("apple_pie", Oven, Pa, false),
    dish("kofte", Grill, F, false),
    dish("kebab", Grill, F, false),
    dish("grilled_chicken", Grill, F, false),
    dish("grilled_salmon", Grill, F, false),
    dish("grilled_vegetables", Grill, F, false),
    dish("ravioli", Dough, Pa, false),
    dish("pierogi", Dough, Pa, false),
    dish("empanadas", Dough, Pa, true),
    dish("naan", Dough, Pa, true),
    dish("sushi", Wrap, F, false),
    dish("kimbap", Wrap, F, false),
    dish("wrap", Wrap, F, true),
    dish("burrito", Wrap, F, true),
    dish("dolma", Wrap, Pa, true),
    dish("fries", Fry, F, false),
    dish("fried_chicken", Fry, F, false),
    dish("fish_and_chips", Fry, F, false),
    dish("samosa", Fry, Pa, false),
    dish("donut", Fry, Pa, false),
    dish("greek_salad", Prep, F, false),
    dish("caesar_salad", Prep, F, false),
    dish("tabbouleh", Prep, Pa, false),
    dish("ceviche", Prep, F, false),
    dish("poke_bowl", Prep, F, false),
    dish("avocado_toast", Prep, F, true),
];

pub fn dish_of(id: &str) -> Option<&'static Dish> {
    MENU.iter().find(|d| d.id == id)
}

pub fn on_menu(id: &str) -> bool {
    dish_of(id).is_some()
}

pub fn ids() -> Vec<&'static str> {
    MENU.iter().map(|d| d.id).collect()
}

pub fn method_of_move(id: &str) -> Option<Method> {
    Method::ALL.into_iter().find(|m| m.move_id() == id)
}

pub fn steps(m: Method) -> Vec<Step> {
    let way = m.way();
    let start = START.iter().copied().filter(|s| way.washes || s.at != SINK);
    let here = way.steps.last().map_or(COUNTER, |s| s.at);
    let end = END.iter().copied().map(|s| if s.at == HERE { Step { at: here, ..s } } else { s });
    start.chain(way.steps.iter().copied()).chain(end).collect()
}

pub fn move_for(d: &Dish, s: &Step) -> &'static str {
    if d.alt && s.moves.len() > 1 {
        s.moves[1]
    } else {
        s.moves[0]
    }
}

pub fn stations(m: Method) -> Vec<&'static str> {
    let mut out: Vec<&'static str> = Vec::new();
    for s in steps(m) {
        if out.last() != Some(&s.at) {
            out.push(s.at);
        }
    }
    out
}

pub fn fits(id: &str, hour: u32) -> bool {
    dish_of(id).is_some() && crate::rules::meals::fits(id, hour)
}

pub fn catalog() -> Value {
    let step_json = |s: &Step| json!({ "id": s.id, "moves": s.moves, "at": s.at });
    json!({
        "room": ROOM,
        "stations": STATIONS,
        "new_props": NEW_PROPS,
        "approved_extras": APPROVED_EXTRAS.iter().map(|(p, why)| json!({ "prop": p, "spec": why })).collect::<Vec<_>>(),
        "reused_props": REUSED_PROPS,
        "shared_moves": SHARED_MOVES,
        "start": START.iter().map(step_json).collect::<Vec<_>>(),
        "end": END.iter().map(step_json).collect::<Vec<_>>(),
        "methods": WAYS.iter().map(|w| json!({
            "id": w.method.as_str(),
            "move": w.method.move_id(),
            "washes": w.washes,
            "cooking": w.cooking,
            "steps": w.steps.iter().map(step_json).collect::<Vec<_>>(),
            "sequence": steps(w.method).iter().map(|s| json!({ "id": s.id, "moves": s.moves, "at": s.at })).collect::<Vec<_>>(),
            "stations": stations(w.method),
        })).collect::<Vec<_>>(),
        "menu": MENU.iter().map(|d| json!({
            "id": d.id,
            "method": d.method.as_str(),
            "source": d.source.item(),
            "alt": d.alt,
        })).collect::<Vec<_>>(),
    })
}

pub fn export(dir: &std::path::Path) -> Result<(), String> {
    let text = serde_json::to_string_pretty(&catalog()).map_err(|e| e.to_string())?;
    std::fs::write(dir.join("cooking.json"), format!("{text}\n")).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::rules::chores::{Comes, CHORES, CHORE_ITEMS};
    use crate::rules::meals::{meal_of, MEALS};

    const SPEC: &str = include_str!("../../../docs/specs/mutfak-atolyesi.json");

    fn spec() -> Value {
        serde_json::from_str(SPEC).unwrap()
    }

    fn strs(v: &Value) -> Vec<&str> {
        v.as_array().unwrap().iter().map(|x| x.as_str().unwrap()).collect()
    }

    fn lower(text: &str) -> String {
        text.replace('I', "ı").replace('İ', "i").to_lowercase()
    }

    #[test]
    fn the_eight_methods_have_exactly_the_owners_step_sequences_each_step_one_short_move_with_chop_stir_and_flip_shared() {
        let s = spec();
        let methods = s["methods"].as_object().unwrap();
        assert_eq!(methods.len(), 8);
        assert_eq!(methods.keys().map(String::as_str).collect::<Vec<_>>().len(), WAYS.len());
        for w in WAYS {
            let want = strs(&methods[w.method.as_str()]["steps"]);
            let have: Vec<&str> = w.steps.iter().map(|s| s.id).collect();
            assert_eq!(have, want, "{}", w.method.as_str());
            for st in w.steps {
                assert!(
                    !st.moves.is_empty() && st.moves.len() <= 2,
                    "{} {}: one move per step, at most one alternative",
                    w.method.as_str(),
                    st.id
                );
                for m in st.moves {
                    assert!(!m.contains(' ') && !MENU.iter().any(|d| d.id == *m), "{m} is a step move, not a dish move");
                }
            }
            assert_eq!(
                methods[w.method.as_str()].get("cooking").and_then(Value::as_bool).unwrap_or(true),
                w.cooking,
                "{}",
                w.method.as_str()
            );
        }
        assert_eq!(strs(&s["shared_start"]), START.iter().map(|s| s.id).collect::<Vec<_>>());
        assert_eq!(strs(&s["shared_end"]), END.iter().map(|s| s.id).collect::<Vec<_>>());
        let shared = strs(&s["moves"]["shared_across_methods"]);
        assert_eq!(shared, SHARED_MOVES);
        for m in shared {
            let used: Vec<&str> = WAYS
                .iter()
                .filter(|w| w.steps.iter().any(|s| s.moves.contains(&m)))
                .map(|w| w.method.as_str())
                .collect();
            assert!(used.len() >= 2, "{m} is shared across methods: {used:?}");
        }
        assert_eq!(s["moves"]["one_short_move_per_step"], true);
        for w in WAYS {
            let seq = steps(w.method);
            let want = START.len() - usize::from(!w.washes) + w.steps.len() + END.len();
            assert_eq!(seq.len(), want, "{}: the shared start, the method and the shared end", w.method.as_str());
        }
        assert!(WAYS.iter().filter(|w| !w.washes).all(|w| w.method == Method::Dough), "only flour is not washed");
    }

    #[test]
    fn flip_once_is_exactly_the_omelette_and_the_steak_and_every_other_alternative_follows_the_dish() {
        let s = spec();
        let flips: Vec<String> = strs(&s["methods"]["pan"]["flip_once"]).into_iter().map(lower).collect();
        let pan: Vec<String> = MENU
            .iter()
            .filter(|d| d.method == Method::Pan && d.alt)
            .map(|d| lower(meal_of(d.id).unwrap().tr))
            .collect();
        assert_eq!(pan, flips);
        for d in MENU {
            for st in steps(d.method) {
                let m = move_for(&d, &st);
                assert!(st.moves.contains(&m), "{} {}", d.id, st.id);
            }
        }
    }

    #[test]
    fn the_menu_is_about_forty_existing_dishes_four_to_six_per_method_with_no_new_dish_model() {
        let s = spec();
        let menu = &s["menu"];
        let (lo, hi) = (
            menu["dish_count_min"].as_u64().unwrap() as usize,
            menu["dish_count_max"].as_u64().unwrap() as usize,
        );
        assert!((lo..=hi).contains(&MENU.len()), "{}", MENU.len());
        let (plo, phi) = (
            menu["per_method_min"].as_u64().unwrap() as usize,
            menu["per_method_max"].as_u64().unwrap() as usize,
        );
        for m in Method::ALL {
            let n = MENU.iter().filter(|d| d.method == m).count();
            assert!((plo..=phi).contains(&n), "{} {n}", m.as_str());
        }
        assert_eq!(menu["new_dish_models_allowed"], false);
        for (i, d) in MENU.iter().enumerate() {
            assert!(MEALS.iter().any(|m| m.id == d.id), "{} is an existing meal model", d.id);
            assert!(MENU[..i].iter().all(|o| o.id != d.id), "{} once", d.id);
            assert!(crate::rules::meals::routed(d.id).is_none(), "{}", d.id);
        }
    }

    #[test]
    fn the_new_props_are_exactly_the_owners_list_plus_the_approved_hand_tools_and_the_rest_is_reused() {
        let s = spec();
        assert_eq!(strs(&s["new_props"]), NEW_PROPS);
        assert_eq!(strs(&s["reused_props"]), REUSED_PROPS);
        assert_eq!(APPROVED_EXTRAS.map(|(p, _)| p), ["tray", "oven_mitt", "tongs", "ladle", "skewer"]);
        for (p, why) in APPROVED_EXTRAS {
            assert!(!NEW_PROPS.contains(&p) && !REUSED_PROPS.contains(&p), "{p}");
            assert!(!why.is_empty(), "{p} cites the spec's step text");
        }
        assert_eq!(s["moves"]["per_dish_animation_allowed"], false);
        let cook_moves: Vec<&str> = crate::anims::all()
            .iter()
            .map(|a| a.id.as_str())
            .filter(|id| id.starts_with(MOVE_PREFIX))
            .collect();
        assert_eq!(cook_moves, Method::ALL.map(Method::move_id), "one move per method, none per dish");
    }

    #[test]
    fn a_cooked_meal_adds_one_to_the_existing_dish_tally_with_no_pot_or_pan_tally_and_its_plate_washes_at_the_kitchen_sink() {
        let s = spec();
        let dishes = &s["dishes"];
        assert_eq!(dishes["separate_dish_system"], false);
        assert_eq!(dishes["pot_and_pan_separate_tally"], false);
        let chore = CHORES.iter().find(|c| c.id == "dishes").unwrap();
        match chore.comes {
            Comes::After { events, every } => {
                assert!(events.contains(&COOKED) && events.contains(&"eat"));
                assert_eq!(u64::from(every), dishes["dish_tally_increment_per_meal"].as_u64().unwrap());
            }
            Comes::Every(_) => panic!("dishes come after meals"),
        }
        assert_eq!(chore.rooms, ["salon"], "the plates pile at the kitchen island's sink end");
        assert_eq!(CHORE_ITEMS.iter().find(|(c, _)| *c == "dishes").map(|(_, i)| *i), Some("kitchen_sink"));
        let wipe = CHORES.iter().find(|c| c.id == "wipe_table").unwrap();
        assert!(
            matches!(wipe.comes, Comes::After { events, .. } if !events.contains(&COOKED)),
            "the salon table is not wiped after a studio meal"
        );
        assert!(CHORES.iter().all(|c| !c.id.contains("pot") && !c.id.contains("pan")));
    }

    #[test]
    fn hunger_and_the_start_rules_follow_the_spec() {
        let s = spec();
        assert!(s["hunger"].as_str().unwrap().contains("synthesizer"));
        let eat = crate::life::kind("eat").unwrap();
        assert_eq!(eat.class, crate::life::Class::Need(crate::needs::index("hunger").unwrap()));
        assert!(
            crate::life::spots_of("eat", None).iter().any(|c| c.item == STOVE),
            "the studio is a place of the meal itself"
        );
        let start = &s["start"];
        assert_eq!(start["engram_sometimes_cooks_instead_of_synthesizer"], true);
        const { assert!(COOK_PERMILLE > 0 && COOK_PERMILLE < 500) };
        assert_eq!(start["user_can_say_cook_it_yourself"], true);
        assert!(crate::life::places("eat").contains(&ROOM));
        assert_eq!(start["engram_may_name_the_dish"], true);
        assert!(MENU.iter().all(|d| crate::choices::accepted("eat").contains(&d.id)));
        assert_eq!(start["otherwise_world_picks_from_menu"], true);
        assert!((0..24).all(|h| !crate::cooking::picks(h).is_empty()));
        let general = &s["general"];
        assert!(general["room"].as_str().unwrap().contains("ayrilmis_3"));
        let r = crate::layout::house().raw.rooms.get(ROOM).unwrap();
        assert_eq!((r.x, r.y), (58.56, 34.48));
        assert!(r.w.max(r.h) / r.w.min(r.h) < 1.05);
    }
}
