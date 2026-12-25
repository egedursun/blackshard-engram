use serde_json::{json, Value};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Course {
    Breakfast,
    Main,
    Dessert,
}

impl Course {
    pub const ALL: [Course; 3] = [Course::Breakfast, Course::Main, Course::Dessert];

    pub fn as_str(self) -> &'static str {
        match self {
            Course::Breakfast => "breakfast",
            Course::Main => "main",
            Course::Dessert => "dessert",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Family {
    Plate,
    Bowl,
    Board,
    Basket,
    Pot,
}

impl Family {
    pub const ALL: [Family; 5] = [Family::Plate, Family::Bowl, Family::Board, Family::Basket, Family::Pot];

    pub fn as_str(self) -> &'static str {
        match self {
            Family::Plate => "plate",
            Family::Bowl => "bowl",
            Family::Board => "board",
            Family::Basket => "basket",
            Family::Pot => "pot",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Utensil {
    KnifeFork,
    Spoon,
    Chopsticks,
    Hands,
}

impl Utensil {
    pub const ALL: [Utensil; 4] = [Utensil::KnifeFork, Utensil::Spoon, Utensil::Chopsticks, Utensil::Hands];

    pub fn as_str(self) -> &'static str {
        match self {
            Utensil::KnifeFork => "knife_fork",
            Utensil::Spoon => "spoon",
            Utensil::Chopsticks => "chopsticks",
            Utensil::Hands => "hands",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Meal {
    pub id: &'static str,
    pub tr: &'static str,
    pub en: &'static str,
    pub en_a: &'static str,
    pub course: Course,
    pub family: Family,
    pub utensil: Utensil,
}

const fn meal(id: &'static str, (tr, en, en_a): (&'static str, &'static str, &'static str), course: Course, family: Family, utensil: Utensil) -> Meal {
    Meal {
        id,
        tr,
        en,
        en_a,
        course,
        family,
        utensil,
    }
}

use Course::{Breakfast as B, Dessert as D, Main as M};
use Family::{Basket, Board, Bowl, Plate, Pot};
use Utensil::{Chopsticks, Hands, KnifeFork, Spoon};

pub const MEALS: [Meal; 124] = [
    meal("hamburger", ("hamburger", "hamburger", "a hamburger"), M, Board, Hands),
    meal("cheeseburger", ("cheeseburger", "cheeseburger", "a cheeseburger"), M, Board, Hands),
    meal("pizza", ("pizza", "pizza", "pizza"), M, Board, Hands),
    meal("sandwich", ("sandviç", "sandwich", "a sandwich"), M, Board, Hands),
    meal("club_sandwich", ("club sandviç", "club sandwich", "a club sandwich"), M, Board, Hands),
    meal("taco", ("taco", "tacos", "tacos"), M, Plate, Hands),
    meal("burrito", ("burrito", "burrito", "a burrito"), M, Plate, Hands),
    meal("quesadilla", ("quesadilla", "quesadilla", "a quesadilla"), M, Board, Hands),
    meal("hot_dog", ("hot dog", "hot dog", "a hot dog"), M, Basket, Hands),
    meal("wrap", ("wrap", "wrap", "a wrap"), M, Plate, Hands),
    meal("falafel", ("falafel", "falafel", "falafel"), M, Plate, Hands),
    meal("kebab", ("kebap", "kebab", "a kebab"), M, Plate, KnifeFork),
    meal("steak", ("biftek", "steak", "a steak"), M, Plate, KnifeFork),
    meal("ribs", ("kaburga", "ribs", "ribs"), M, Board, Hands),
    meal("grilled_chicken", ("ızgara tavuk", "grilled chicken", "grilled chicken"), M, Plate, KnifeFork),
    meal("fried_chicken", ("kızarmış tavuk", "fried chicken", "fried chicken"), M, Basket, Hands),
    meal("chicken_wings", ("tavuk kanat", "chicken wings", "chicken wings"), M, Basket, Hands),
    meal("kofte", ("köfte", "köfte", "köfte"), M, Plate, KnifeFork),
    meal("grilled_salmon", ("ızgara somon", "grilled salmon", "grilled salmon"), M, Plate, KnifeFork),
    meal("fish_and_chips", ("fish and chips", "fish and chips", "fish and chips"), M, Basket, Hands),
    meal("shrimp", ("karides", "shrimp", "shrimp"), M, Plate, KnifeFork),
    meal("lobster", ("ıstakoz", "lobster", "lobster"), M, Plate, KnifeFork),
    meal("spaghetti", ("spagetti", "spaghetti", "spaghetti"), M, Plate, KnifeFork),
    meal("lasagne", ("lazanya", "lasagne", "lasagne"), M, Plate, KnifeFork),
    meal("mac_and_cheese", ("makarna ve peynir", "mac and cheese", "mac and cheese"), M, Bowl, Spoon),
    meal("ravioli", ("ravioli", "ravioli", "ravioli"), M, Plate, KnifeFork),
    meal("risotto", ("risotto", "risotto", "risotto"), M, Bowl, Spoon),
    meal("gnocchi", ("gnocchi", "gnocchi", "gnocchi"), M, Plate, KnifeFork),
    meal("pilaf", ("pilav", "rice pilaf", "rice pilaf"), M, Plate, Spoon),
    meal("paella", ("paella", "paella", "paella"), M, Pot, Spoon),
    meal("curry", ("köri", "curry", "a curry"), M, Bowl, Spoon),
    meal("fried_rice", ("kızarmış pilav", "fried rice", "fried rice"), M, Bowl, Chopsticks),
    meal("noodles", ("noodle", "noodles", "noodles"), M, Bowl, Chopsticks),
    meal("pad_thai", ("pad thai", "pad thai", "pad thai"), M, Plate, Chopsticks),
    meal("ramen", ("ramen", "ramen", "ramen"), M, Bowl, Chopsticks),
    meal("sushi", ("sushi", "sushi", "sushi"), M, Board, Chopsticks),
    meal("dumplings", ("dumpling", "dumplings", "dumplings"), M, Basket, Chopsticks),
    meal("spring_rolls", ("bahar böreği", "spring rolls", "spring rolls"), M, Plate, Chopsticks),
    meal("poke_bowl", ("poke kâsesi", "poke bowl", "a poke bowl"), M, Bowl, Chopsticks),
    meal("caesar_salad", ("Sezar salata", "Caesar salad", "a Caesar salad"), M, Bowl, KnifeFork),
    meal("greek_salad", ("Yunan salatası", "Greek salad", "a Greek salad"), M, Bowl, KnifeFork),
    meal("tomato_soup", ("domates çorbası", "tomato soup", "tomato soup"), M, Bowl, Spoon),
    meal("mushroom_soup", ("mantar çorbası", "mushroom soup", "mushroom soup"), M, Bowl, Spoon),
    meal("chicken_soup", ("tavuk çorbası", "chicken soup", "chicken soup"), M, Bowl, Spoon),
    meal("guvec", ("güveç", "güveç stew", "a güveç stew"), M, Pot, Spoon),
    meal("mashed_potatoes", ("patates püresi", "mashed potatoes", "mashed potatoes"), M, Plate, KnifeFork),
    meal("baked_potato", ("fırın patates", "baked potato", "a baked potato"), M, Plate, KnifeFork),
    meal("fries", ("patates kızartması", "fries", "fries"), M, Basket, Hands),
    meal(
        "grilled_vegetables",
        ("ızgara sebze", "grilled vegetables", "grilled vegetables"),
        M,
        Plate,
        KnifeFork,
    ),
    meal("omelette", ("omlet", "omelette", "an omelette"), B, Plate, KnifeFork),
    meal("fried_eggs", ("sahanda yumurta", "fried eggs", "fried eggs"), B, Pot, KnifeFork),
    meal("eggs_benedict", ("eggs benedict", "eggs Benedict", "eggs Benedict"), B, Plate, KnifeFork),
    meal("avocado_toast", ("avokadolu tost", "avocado toast", "avocado toast"), B, Board, Hands),
    meal("french_toast", ("french toast", "French toast", "French toast"), B, Plate, KnifeFork),
    meal("pancakes", ("pankek", "pancakes", "pancakes"), B, Plate, KnifeFork),
    meal("waffle", ("waffle", "waffle", "a waffle"), B, Plate, KnifeFork),
    meal("croissant", ("kruvasan", "croissant", "a croissant"), B, Plate, Hands),
    meal("bagel", ("bagel", "bagel", "a bagel"), B, Board, Hands),
    meal("oatmeal", ("yulaf", "oatmeal", "oatmeal"), B, Bowl, Spoon),
    meal(
        "granola_yogurt",
        ("granola ve yoğurt", "granola and yogurt", "granola and yogurt"),
        B,
        Bowl,
        Spoon,
    ),
    meal("fruit_plate", ("meyve tabağı", "fruit plate", "a fruit plate"), B, Plate, KnifeFork),
    meal("cheese_plate", ("peynir tabağı", "cheese plate", "a cheese plate"), B, Board, Hands),
    meal("hummus_pita", ("humus ve pide", "hummus and pita", "hummus and pita"), M, Plate, Hands),
    meal("cheesecake", ("cheesecake", "cheesecake", "cheesecake"), D, Plate, KnifeFork),
    meal("chocolate_cake", ("çikolatalı kek", "chocolate cake", "chocolate cake"), D, Plate, KnifeFork),
    meal("apple_pie", ("elmalı turta", "apple pie", "apple pie"), D, Plate, KnifeFork),
    meal("tiramisu", ("tiramisu", "tiramisu", "tiramisu"), D, Plate, Spoon),
    meal("brownie", ("brownie", "brownie", "a brownie"), D, Plate, Hands),
    meal("donut", ("donut", "donut", "a donut"), D, Plate, Hands),
    meal("ice_cream", ("dondurma", "ice cream", "ice cream"), D, Bowl, Spoon),
    meal("biryani", ("biryani", "biryani", "biryani"), M, Pot, Spoon),
    meal("dal", ("dal", "dal", "dal"), M, Bowl, Spoon),
    meal("tandoori_chicken", ("tandır tavuk", "tandoori chicken", "tandoori chicken"), M, Plate, Hands),
    meal("samosa", ("samosa", "samosas", "samosas"), M, Plate, Hands),
    meal("dosa", ("dosa", "dosa", "a dosa"), M, Plate, Hands),
    meal("naan", ("naan", "naan", "naan"), M, Basket, Hands),
    meal("peking_duck", ("Pekin ördeği", "Peking duck", "Peking duck"), M, Plate, Chopsticks),
    meal("mapo_tofu", ("mapo tofu", "mapo tofu", "mapo tofu"), M, Bowl, Spoon),
    meal(
        "sweet_sour_chicken",
        ("tatlı ekşi tavuk", "sweet and sour chicken", "sweet and sour chicken"),
        M,
        Plate,
        Chopsticks,
    ),
    meal("hot_pot", ("hot pot", "hot pot", "hot pot"), M, Pot, Chopsticks),
    meal("bao", ("bao", "bao buns", "bao buns"), M, Basket, Hands),
    meal("congee", ("pirinç lapası", "congee", "congee"), B, Bowl, Spoon),
    meal("bibimbap", ("bibimbap", "bibimbap", "bibimbap"), M, Pot, Spoon),
    meal("kimbap", ("kimbap", "kimbap", "kimbap"), M, Board, Chopsticks),
    meal("korean_bbq", ("Kore barbeküsü", "Korean barbecue", "Korean barbecue"), M, Plate, Chopsticks),
    meal("kimchi_stew", ("kimchi güveci", "kimchi stew", "kimchi stew"), M, Pot, Spoon),
    meal("pho", ("pho", "pho", "pho"), M, Bowl, Chopsticks),
    meal("banh_mi", ("banh mi", "banh mi", "a banh mi"), M, Board, Hands),
    meal("tom_yum", ("tom yum", "tom yum", "tom yum"), M, Bowl, Spoon),
    meal("satay", ("satay", "satay", "satay"), M, Plate, Hands),
    meal("nasi_goreng", ("nasi goreng", "nasi goreng", "nasi goreng"), M, Plate, Spoon),
    meal("enchiladas", ("enchilada", "enchiladas", "enchiladas"), M, Plate, KnifeFork),
    meal("tamales", ("tamale", "tamales", "tamales"), M, Plate, KnifeFork),
    meal("empanadas", ("empanada", "empanadas", "empanadas"), M, Basket, Hands),
    meal("arepa", ("arepa", "arepa", "an arepa"), M, Plate, Hands),
    meal("ceviche", ("ceviche", "ceviche", "ceviche"), M, Bowl, Spoon),
    meal("feijoada", ("feijoada", "feijoada", "feijoada"), M, Pot, Spoon),
    meal("nachos", ("nachos", "nachos", "nachos"), M, Plate, Hands),
    meal("chili", ("chili", "chili", "chili"), M, Bowl, Spoon),
    meal("shakshuka", ("şakşuka", "shakshuka", "shakshuka"), B, Pot, Spoon),
    meal("dolma", ("dolma", "dolma", "dolma"), M, Plate, KnifeFork),
    meal("tabbouleh", ("tabule", "tabbouleh", "tabbouleh"), M, Plate, KnifeFork),
    meal("couscous", ("kuskus", "couscous", "couscous"), M, Plate, Spoon),
    meal("tagine", ("tajin", "tagine", "a tagine"), M, Pot, Spoon),
    meal("moussaka", ("musakka", "moussaka", "moussaka"), M, Plate, KnifeFork),
    meal("jollof_rice", ("jollof pilavı", "jollof rice", "jollof rice"), M, Plate, Spoon),
    meal("injera", ("injera", "injera", "injera"), M, Plate, Hands),
    meal("fufu", ("fufu", "fufu", "fufu"), M, Bowl, Hands),
    meal("schnitzel", ("şnitzel", "schnitzel", "a schnitzel"), M, Plate, KnifeFork),
    meal("goulash", ("gulaş", "goulash", "goulash"), M, Bowl, Spoon),
    meal("borscht", ("borş", "borscht", "borscht"), M, Bowl, Spoon),
    meal("pierogi", ("pierogi", "pierogi", "pierogi"), M, Plate, KnifeFork),
    meal("ratatouille", ("ratatouille", "ratatouille", "ratatouille"), M, Plate, KnifeFork),
    meal("quiche", ("kiş", "quiche", "quiche"), M, Plate, KnifeFork),
    meal("tapas", ("tapas", "tapas", "tapas"), M, Board, Hands),
    meal("fondue", ("fondü", "fondue", "fondue"), M, Pot, KnifeFork),
    meal("roast", ("fırın rosto", "roast", "a roast"), M, Plate, KnifeFork),
    meal(
        "sausage_potatoes",
        ("sosis ve patates", "sausages and potatoes", "sausages and potatoes"),
        M,
        Plate,
        KnifeFork,
    ),
    meal(
        "english_breakfast",
        ("İngiliz kahvaltısı", "full English breakfast", "a full English breakfast"),
        B,
        Plate,
        KnifeFork,
    ),
    meal("lentil_stew", ("mercimek yemeği", "lentil stew", "lentil stew"), M, Bowl, Spoon),
    meal("bean_stew", ("fasulye yemeği", "bean stew", "bean stew"), M, Bowl, Spoon),
    meal("stuffed_peppers", ("biber dolması", "stuffed peppers", "stuffed peppers"), M, Plate, KnifeFork),
    meal(
        "vegetable_tofu",
        ("sebzeli tofu", "tofu with vegetables", "tofu with vegetables"),
        M,
        Bowl,
        Chopsticks,
    ),
    meal("tuna_salad", ("ton balıklı salata", "tuna salad", "a tuna salad"), M, Plate, KnifeFork),
];

pub const WINDOWS: [(u32, u32, Course); 2] = [(5, 11, Course::Breakfast), (11, 5, Course::Main)];

pub const ASKED_ONLY: [Course; 1] = [Course::Dessert];

pub const WEIGHTS: [(Course, u64); 3] = [(Course::Breakfast, 1), (Course::Main, 1), (Course::Dessert, 1)];

pub const ROUTES: [(&str, &str); 1] = [("ice_cream", "ice_cream")];

pub const ITEM: &str = "synthesizer_food";

pub fn meal_of(id: &str) -> Option<&'static Meal> {
    MEALS.iter().find(|m| m.id == id)
}

pub fn ids() -> Vec<&'static str> {
    served().map(|m| m.id).collect()
}

pub fn routed_ids() -> Vec<&'static str> {
    ROUTES.iter().map(|(m, _)| *m).collect()
}

pub fn routed(id: &str) -> Option<&'static str> {
    ROUTES.iter().find(|(m, _)| *m == id).map(|(_, kind)| *kind)
}

pub fn served() -> impl Iterator<Item = &'static Meal> {
    MEALS.iter().filter(|m| routed(m.id).is_none())
}

pub fn item(id: &str) -> Option<&'static str> {
    meal_of(id).filter(|m| routed(m.id).is_none()).map(|_| ITEM)
}

pub fn weight(id: &str) -> u64 {
    meal_of(id).and_then(|m| WEIGHTS.iter().find(|(c, _)| *c == m.course)).map_or(0, |(_, w)| *w)
}

fn inside(hour: u32, (from, to): (u32, u32)) -> bool {
    if from <= to {
        hour >= from && hour < to
    } else {
        hour >= from || hour < to
    }
}

pub fn course_at(hour: u32) -> Course {
    WINDOWS
        .iter()
        .find(|(from, to, _)| inside(hour, (*from, *to)))
        .map_or(Course::Main, |(_, _, c)| *c)
}

pub fn fits(id: &str, hour: u32) -> bool {
    meal_of(id).is_some_and(|m| routed(m.id).is_none() && !ASKED_ONLY.contains(&m.course) && m.course == course_at(hour))
}

pub fn catalog() -> Value {
    json!({
        "courses": Course::ALL.iter().map(|c| c.as_str()).collect::<Vec<_>>(),
        "families": Family::ALL.iter().map(|f| f.as_str()).collect::<Vec<_>>(),
        "utensils": Utensil::ALL.iter().map(|u| u.as_str()).collect::<Vec<_>>(),
        "meals": MEALS.iter().map(|m| json!({
            "id": m.id,
            "tr": m.tr,
            "en": m.en,
            "en_a": m.en_a,
            "course": m.course.as_str(),
            "family": m.family.as_str(),
            "utensil": m.utensil.as_str(),
            "routed": routed(m.id),
        })).collect::<Vec<_>>(),
    })
}

pub fn export(dir: &std::path::Path) -> Result<(), String> {
    let text = serde_json::to_string_pretty(&catalog()).map_err(|e| e.to_string())?;
    std::fs::write(dir.join("meals.json"), format!("{text}\n")).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    const SPEC: &str = "Hamburger, cheeseburger, pizza, sandviç, club sandviç, taco, burrito, quesadilla, hot dog, wrap, falafel, kebap, biftek, kaburga, ızgara tavuk, kızarmış tavuk, tavuk kanat, köfte, ızgara somon, fish and chips, karides, ıstakoz, spagetti, lazanya, makarna ve peynir, ravioli, risotto, gnocchi, pilav, paella, köri, kızarmış pilav, noodle, pad thai, ramen, sushi, dumpling, bahar böreği, poke kâsesi, sezar salata, yunan salatası, domates çorbası, mantar çorbası, tavuk çorbası, güveç, patates püresi, fırın patates, patates kızartması, ızgara sebze, omlet, sahanda yumurta, eggs benedict, avokadolu tost, french toast, pankek, waffle, kruvasan, bagel, yulaf, granola ve yoğurt, meyve tabağı, peynir tabağı, humus ve pide, cheesecake, çikolatalı kek, elmalı turta, tiramisu, brownie, donut, dondurma, biryani, dal, tandır tavuk, samosa, dosa, naan, pekin ördeği, mapo tofu, tatlı ekşi tavuk, hot pot, bao, pirinç lapası, bibimbap, kimbap, kore barbeküsü, kimchi güveci, pho, banh mi, tom yum, satay, nasi goreng, enchilada, tamale, empanada, arepa, ceviche, feijoada, nachos, chili, şakşuka, dolma, tabule, kuskus, tajin, musakka, jollof pilavı, injera, fufu, şnitzel, gulaş, borş, pierogi, ratatouille, kiş, tapas, fondü, fırın rosto, sosis ve patates, İngiliz kahvaltısı, mercimek yemeği, fasulye yemeği, biber dolması, sebzeli tofu, ton balıklı salata";

    fn lower(text: &str) -> String {
        text.replace('I', "ı").replace('İ', "i").to_lowercase()
    }

    #[test]
    fn the_menu_is_the_owners_whole_list_in_its_order_each_dish_once_in_both_languages() {
        let spec: Vec<String> = SPEC.split(", ").map(lower).collect();
        let names: Vec<String> = MEALS.iter().map(|m| lower(m.tr)).collect();
        assert_eq!(names, spec);
        for (i, m) in MEALS.iter().enumerate() {
            assert!(m.id.bytes().all(|b| b.is_ascii_lowercase() || b == b'_'), "{}", m.id);
            assert!(MEALS[..i].iter().all(|o| o.id != m.id && o.en != m.en), "{}", m.id);
            assert!(!m.en.trim().is_empty() && m.en_a.ends_with(m.en), "{}", m.id);
            assert!(matches!(m.en_a.strip_suffix(m.en), Some("" | "a " | "an " | "a full ")), "{}", m.id);
            assert_eq!(meal_of(m.id), Some(m));
        }
        assert_eq!(meal_of("water"), None);
    }

    #[test]
    fn every_family_and_utensil_is_used_and_the_hand_dishes_include_the_owners_examples() {
        for f in Family::ALL {
            assert!(MEALS.iter().any(|m| m.family == f), "{}", f.as_str());
        }
        for u in Utensil::ALL {
            assert!(MEALS.iter().any(|m| m.utensil == u), "{}", u.as_str());
        }
        for id in ["hamburger", "cheeseburger", "taco", "pizza", "sandwich", "club_sandwich"] {
            assert_eq!(meal_of(id).map(|m| m.utensil), Some(Utensil::Hands), "{id}");
        }
        assert_eq!(meal_of("ramen").map(|m| m.utensil), Some(Utensil::Chopsticks));
        assert_eq!(meal_of("tomato_soup").map(|m| m.utensil), Some(Utensil::Spoon));
        assert_eq!(meal_of("steak").map(|m| m.utensil), Some(Utensil::KnifeFork));
        for id in ["fruit_plate", "cheese_plate"] {
            assert_eq!(routed(id), None, "{id}");
            assert_eq!(item(id), Some(ITEM), "{id}");
        }
    }

    #[test]
    fn mornings_pick_breakfast_the_rest_of_the_day_main_dishes_and_desserts_only_when_asked() {
        let breakfast = [
            "omelette",
            "fried_eggs",
            "eggs_benedict",
            "avocado_toast",
            "french_toast",
            "pancakes",
            "waffle",
            "croissant",
            "bagel",
            "oatmeal",
            "granola_yogurt",
            "english_breakfast",
            "shakshuka",
            "congee",
        ];
        for id in breakfast {
            assert_eq!(meal_of(id).map(|m| m.course), Some(Course::Breakfast), "{id}");
        }
        for id in ["cheesecake", "chocolate_cake", "apple_pie", "tiramisu", "brownie", "donut", "ice_cream"] {
            assert_eq!(meal_of(id).map(|m| m.course), Some(Course::Dessert), "{id}");
        }
        for hour in 0..24 {
            let fit: Vec<&str> = MEALS.iter().map(|m| m.id).filter(|id| fits(id, hour)).collect();
            assert!(!fit.is_empty(), "{hour}");
            let want = if (5..11).contains(&hour) { Course::Breakfast } else { Course::Main };
            assert_eq!(course_at(hour), want, "{hour}");
            for id in fit {
                let m = meal_of(id).unwrap();
                assert_eq!(m.course, want, "{hour} {id}");
                assert_ne!(m.course, Course::Dessert, "{hour} {id}");
            }
        }
        assert!(MEALS.iter().all(|m| weight(m.id) > 0));
        assert_eq!(weight("water"), 0);
    }

    #[test]
    fn ice_cream_goes_to_the_terrace_counter_and_every_other_dish_to_the_synthesizer() {
        assert_eq!(routed("ice_cream"), Some("ice_cream"));
        assert!(crate::life::kind("ice_cream").is_some());
        assert_eq!(served().count(), MEALS.len() - ROUTES.len());
        assert!(served().all(|m| item(m.id) == Some(ITEM)));
        assert!((0..24).all(|h| !fits("ice_cream", h)));
        assert!(!ids().contains(&"ice_cream") && routed_ids() == ["ice_cream"]);
        assert_eq!(item("ice_cream"), None);
        let (kind, variant) = crate::choices::routed("eat", "ice_cream").unwrap();
        assert_eq!((kind.name, variant), ("ice_cream", None));
        let (kind, variant) = crate::choices::routed("eat", "ramen").unwrap();
        assert_eq!((kind.name, variant), ("eat", Some("ramen")));
        assert!(crate::choices::accepted("eat").contains(&"ice_cream"));
        assert_eq!(crate::choices::accepted("eat").len(), MEALS.len());
        assert_eq!(
            crate::choices::routed_ask("eat", &json!({ "type": "eat", "meal": "dondurma" })).err(),
            Some(crate::text::Code::LiveBadInput)
        );
    }

    #[test]
    fn the_screen_reads_the_menu_from_the_exported_file() {
        let dir = tempfile::tempdir().unwrap();
        export(dir.path()).unwrap();
        let text = std::fs::read_to_string(dir.path().join("meals.json")).unwrap();
        let v: Value = serde_json::from_str(&text).unwrap();
        assert_eq!(v["meals"].as_array().unwrap().len(), MEALS.len());
        assert_eq!(v["meals"][34]["id"], "ramen");
        assert_eq!(v["meals"][34]["utensil"], "chopsticks");
        assert_eq!(v["meals"][69]["routed"], "ice_cream");
        assert_eq!(v["families"].as_array().unwrap().len(), 5);
    }
}
