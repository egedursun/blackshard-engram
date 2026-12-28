use serde_json::{json, Value};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Menu {
    Snack,
    Fruit,
}

impl Menu {
    pub fn as_str(self) -> &'static str {
        match self {
            Menu::Snack => "snack",
            Menu::Fruit => "fruit",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Source {
    Fridge,
    Pantry,
    Bowl,
    Basket,
}

impl Source {
    pub const ALL: [Source; 4] = [Source::Fridge, Source::Pantry, Source::Bowl, Source::Basket];

    pub fn item(self) -> &'static str {
        match self {
            Source::Fridge => "fridge",
            Source::Pantry => PANTRY,
            Source::Bowl | Source::Basket => "kitchen_island",
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Source::Fridge => "fridge",
            Source::Pantry => "pantry",
            Source::Bowl => "bowl",
            Source::Basket => "basket",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Pack {
    Pouch,
    Box,
    Bowl,
    Wrapper,
    Cup,
    Treat,
    Whole,
    Peel,
    Bunch,
    Half,
    Slice,
}

impl Pack {
    pub const ALL: [Pack; 11] = [
        Pack::Pouch,
        Pack::Box,
        Pack::Bowl,
        Pack::Wrapper,
        Pack::Cup,
        Pack::Treat,
        Pack::Whole,
        Pack::Peel,
        Pack::Bunch,
        Pack::Half,
        Pack::Slice,
    ];

    pub fn as_str(self) -> &'static str {
        match self {
            Pack::Pouch => "pouch",
            Pack::Box => "box",
            Pack::Bowl => "bowl",
            Pack::Wrapper => "wrapper",
            Pack::Cup => "cup",
            Pack::Treat => "treat",
            Pack::Whole => "whole",
            Pack::Peel => "peel",
            Pack::Bunch => "bunch",
            Pack::Half => "half",
            Pack::Slice => "slice",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Eat {
    Pick,
    Bite,
    Spoon,
}

impl Eat {
    pub const ALL: [Eat; 3] = [Eat::Pick, Eat::Bite, Eat::Spoon];

    pub fn as_str(self) -> &'static str {
        match self {
            Eat::Pick => "pick",
            Eat::Bite => "bite",
            Eat::Spoon => "spoon",
        }
    }
}

pub const PANTRY: &str = "pantry";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Snack {
    pub id: &'static str,
    pub tr: &'static str,
    pub acc: &'static str,
    pub en: &'static str,
    pub en_a: &'static str,
    pub menu: Menu,
    pub source: Source,
    pub pack: Pack,
    pub eat: Eat,
    pub shape: &'static str,
    pub colour: &'static str,
    pub accent: &'static str,
}

const fn snack(
    id: &'static str,
    (tr, acc): (&'static str, &'static str),
    (en, en_a): (&'static str, &'static str),
    (menu, source): (Menu, Source),
    (pack, eat): (Pack, Eat),
    shape: &'static str,
    (colour, accent): (&'static str, &'static str),
) -> Snack {
    Snack {
        id,
        tr,
        acc,
        en,
        en_a,
        menu,
        source,
        pack,
        eat,
        shape,
        colour,
        accent,
    }
}

pub const SNACKS: [Snack; 89] = [
    snack(
        "potato_chips",
        ("patates cipsi", "patates cipsini"),
        ("potato chips", "potato chips"),
        (Menu::Snack, Source::Pantry),
        (Pack::Pouch, Eat::Pick),
        "chip",
        ("#f2c14e", "#d64933"),
    ),
    snack(
        "tortilla_chips",
        ("tortilla cipsi", "tortilla cipsini"),
        ("tortilla chips", "tortilla chips"),
        (Menu::Snack, Source::Pantry),
        (Pack::Pouch, Eat::Pick),
        "triangle",
        ("#e8a93b", "#2f7d4f"),
    ),
    snack(
        "popcorn",
        ("patlamış mısır", "patlamış mısırı"),
        ("popcorn", "popcorn"),
        (Menu::Snack, Source::Pantry),
        (Pack::Pouch, Eat::Pick),
        "puff",
        ("#fff1cc", "#c8102e"),
    ),
    snack(
        "crackers",
        ("kraker", "krakeri"),
        ("crackers", "crackers"),
        (Menu::Snack, Source::Pantry),
        (Pack::Box, Eat::Pick),
        "square",
        ("#e0b066", "#3d6fb6"),
    ),
    snack(
        "pretzels",
        ("pretzel", "pretzeli"),
        ("pretzels", "pretzels"),
        (Menu::Snack, Source::Pantry),
        (Pack::Pouch, Eat::Pick),
        "knot",
        ("#8b4a1c", "#1f4e79"),
    ),
    snack(
        "rice_cakes",
        ("pirinç patlağı", "pirinç patlağını"),
        ("rice cake", "a rice cake"),
        (Menu::Snack, Source::Pantry),
        (Pack::Treat, Eat::Bite),
        "rice_cake",
        ("#efe2c0", "#d8c79a"),
    ),
    snack(
        "peanuts",
        ("fıstık", "fıstığı"),
        ("peanuts", "peanuts"),
        (Menu::Snack, Source::Pantry),
        (Pack::Pouch, Eat::Pick),
        "peanut",
        ("#c98f4f", "#8c2f39"),
    ),
    snack(
        "almonds",
        ("badem", "bademi"),
        ("almonds", "almonds"),
        (Menu::Snack, Source::Pantry),
        (Pack::Pouch, Eat::Pick),
        "almond",
        ("#a8693a", "#6a994e"),
    ),
    snack(
        "walnuts",
        ("ceviz", "cevizi"),
        ("walnuts", "walnuts"),
        (Menu::Snack, Source::Pantry),
        (Pack::Pouch, Eat::Pick),
        "walnut",
        ("#b48a5a", "#5e4b3c"),
    ),
    snack(
        "cashews",
        ("kaju", "kajuyu"),
        ("cashews", "cashews"),
        (Menu::Snack, Source::Pantry),
        (Pack::Pouch, Eat::Pick),
        "cashew",
        ("#ecd3a4", "#e07a1f"),
    ),
    snack(
        "pistachios",
        ("antep fıstığı", "antep fıstığını"),
        ("pistachios", "pistachios"),
        (Menu::Snack, Source::Pantry),
        (Pack::Pouch, Eat::Pick),
        "pistachio",
        ("#b9c76b", "#3a7d44"),
    ),
    snack(
        "hazelnuts",
        ("fındık", "fındığı"),
        ("hazelnuts", "hazelnuts"),
        (Menu::Snack, Source::Pantry),
        (Pack::Pouch, Eat::Pick),
        "hazelnut",
        ("#8a5a2b", "#c46a1b"),
    ),
    snack(
        "mixed_nuts",
        ("karışık kuruyemiş", "karışık kuruyemişi"),
        ("mixed nuts", "mixed nuts"),
        (Menu::Snack, Source::Pantry),
        (Pack::Pouch, Eat::Pick),
        "mixed",
        ("#b07a45", "#5b3a29"),
    ),
    snack(
        "sunflower_seeds",
        ("ay çekirdeği", "ay çekirdeğini"),
        ("sunflower seeds", "sunflower seeds"),
        (Menu::Snack, Source::Pantry),
        (Pack::Pouch, Eat::Pick),
        "seed",
        ("#3b3b3b", "#f4c430"),
    ),
    snack(
        "pumpkin_seeds",
        ("kabak çekirdeği", "kabak çekirdeğini"),
        ("pumpkin seeds", "pumpkin seeds"),
        (Menu::Snack, Source::Pantry),
        (Pack::Pouch, Eat::Pick),
        "seed",
        ("#7f9a4a", "#e67e22"),
    ),
    snack(
        "roasted_chickpeas",
        ("kavrulmuş nohut", "kavrulmuş nohudu"),
        ("roasted chickpeas", "roasted chickpeas"),
        (Menu::Snack, Source::Pantry),
        (Pack::Pouch, Eat::Pick),
        "pea",
        ("#d4a053", "#b23a48"),
    ),
    snack(
        "edamame",
        ("edamame", "edamameyi"),
        ("edamame", "edamame"),
        (Menu::Snack, Source::Fridge),
        (Pack::Bowl, Eat::Pick),
        "pod",
        ("#6aa84f", "#a7c957"),
    ),
    snack(
        "olives",
        ("zeytin", "zeytini"),
        ("olives", "olives"),
        (Menu::Snack, Source::Fridge),
        (Pack::Bowl, Eat::Pick),
        "olive",
        ("#4b5320", "#2b2d1a"),
    ),
    snack(
        "pickles",
        ("turşu", "turşuyu"),
        ("pickles", "pickles"),
        (Menu::Snack, Source::Fridge),
        (Pack::Bowl, Eat::Pick),
        "pickle",
        ("#6b8e23", "#a3b65a"),
    ),
    snack(
        "cheese_cubes",
        ("peynir küpleri", "peynir küplerini"),
        ("cheese cubes", "cheese cubes"),
        (Menu::Snack, Source::Fridge),
        (Pack::Bowl, Eat::Pick),
        "cube",
        ("#f6d55c", "#e9b949"),
    ),
    snack(
        "string_cheese",
        ("çubuk peynir", "çubuk peyniri"),
        ("string cheese", "string cheese"),
        (Menu::Snack, Source::Fridge),
        (Pack::Wrapper, Eat::Bite),
        "string",
        ("#f5ecd7", "#e63946"),
    ),
    snack(
        "beef_jerky",
        ("kurutulmuş et", "kurutulmuş eti"),
        ("beef jerky", "beef jerky"),
        (Menu::Snack, Source::Pantry),
        (Pack::Pouch, Eat::Pick),
        "strip",
        ("#6b2d1a", "#2d2d2d"),
    ),
    snack(
        "seaweed_snacks",
        ("deniz yosunu", "deniz yosununu"),
        ("seaweed snacks", "seaweed snacks"),
        (Menu::Snack, Source::Pantry),
        (Pack::Box, Eat::Pick),
        "sheet",
        ("#1f3d2b", "#c0392b"),
    ),
    snack(
        "carrot_sticks",
        ("havuç çubukları", "havuç çubuklarını"),
        ("carrot sticks", "carrot sticks"),
        (Menu::Snack, Source::Fridge),
        (Pack::Bowl, Eat::Pick),
        "carrot",
        ("#f28c28", "#e76f00"),
    ),
    snack(
        "cucumber_slices",
        ("salatalık dilimleri", "salatalık dilimlerini"),
        ("cucumber slices", "cucumber slices"),
        (Menu::Snack, Source::Fridge),
        (Pack::Bowl, Eat::Pick),
        "cucumber",
        ("#cfe8a9", "#3f7d20"),
    ),
    snack(
        "celery_peanut_butter",
        ("kereviz ve fıstık ezmesi", "kereviz ve fıstık ezmesini"),
        ("celery with peanut butter", "celery with peanut butter"),
        (Menu::Snack, Source::Fridge),
        (Pack::Bowl, Eat::Pick),
        "celery",
        ("#9bc53d", "#c68642"),
    ),
    snack(
        "onion_rings",
        ("soğan halkası", "soğan halkasını"),
        ("onion rings", "onion rings"),
        (Menu::Snack, Source::Pantry),
        (Pack::Pouch, Eat::Pick),
        "ring",
        ("#e0a75e", "#7d3c98"),
    ),
    snack(
        "mozzarella_sticks",
        ("mozzarella çubukları", "mozzarella çubuklarını"),
        ("mozzarella sticks", "mozzarella sticks"),
        (Menu::Snack, Source::Fridge),
        (Pack::Bowl, Eat::Pick),
        "mozzarella",
        ("#d9963a", "#fff8e7"),
    ),
    snack(
        "boiled_egg",
        ("haşlanmış yumurta", "haşlanmış yumurtayı"),
        ("boiled egg", "a boiled egg"),
        (Menu::Snack, Source::Fridge),
        (Pack::Treat, Eat::Bite),
        "egg",
        ("#fbfaf2", "#f6b40e"),
    ),
    snack(
        "chocolate",
        ("çikolata", "çikolatayı"),
        ("chocolate", "chocolate"),
        (Menu::Snack, Source::Pantry),
        (Pack::Wrapper, Eat::Bite),
        "tablet",
        ("#6b3e26", "#7b1e3a"),
    ),
    snack(
        "dark_chocolate",
        ("bitter çikolata", "bitter çikolatayı"),
        ("dark chocolate", "dark chocolate"),
        (Menu::Snack, Source::Pantry),
        (Pack::Wrapper, Eat::Bite),
        "tablet",
        ("#3b2116", "#1d2b53"),
    ),
    snack(
        "chocolate_bar",
        ("çikolatalı bar", "çikolatalı barı"),
        ("chocolate bar", "a chocolate bar"),
        (Menu::Snack, Source::Pantry),
        (Pack::Wrapper, Eat::Bite),
        "bar",
        ("#5a3420", "#e85d04"),
    ),
    snack(
        "wafer",
        ("gofret", "gofreti"),
        ("wafer", "a wafer"),
        (Menu::Snack, Source::Pantry),
        (Pack::Wrapper, Eat::Bite),
        "wafer",
        ("#e3b778", "#2a9d8f"),
    ),
    snack(
        "biscuits",
        ("bisküvi", "bisküviyi"),
        ("biscuits", "biscuits"),
        (Menu::Snack, Source::Pantry),
        (Pack::Box, Eat::Pick),
        "biscuit",
        ("#d9a35b", "#264653"),
    ),
    snack(
        "chocolate_chip_cookie",
        ("çikolata parçalı kurabiye", "çikolata parçalı kurabiyeyi"),
        ("chocolate chip cookie", "a chocolate chip cookie"),
        (Menu::Snack, Source::Pantry),
        (Pack::Treat, Eat::Bite),
        "cookie",
        ("#c98a4b", "#3b2116"),
    ),
    snack(
        "oat_cookie",
        ("yulaflı kurabiye", "yulaflı kurabiyeyi"),
        ("oat cookie", "an oat cookie"),
        (Menu::Snack, Source::Pantry),
        (Pack::Treat, Eat::Bite),
        "cookie",
        ("#b98a5a", "#ecdcb0"),
    ),
    snack(
        "gingerbread",
        ("zencefilli kurabiye", "zencefilli kurabiyeyi"),
        ("gingerbread cookie", "a gingerbread cookie"),
        (Menu::Snack, Source::Pantry),
        (Pack::Treat, Eat::Bite),
        "gingerbread",
        ("#9c5a2b", "#fbf7ef"),
    ),
    snack(
        "macarons",
        ("makaron", "makaronu"),
        ("macarons", "macarons"),
        (Menu::Snack, Source::Pantry),
        (Pack::Box, Eat::Pick),
        "macaron",
        ("#f4a6c1", "#2b2d42"),
    ),
    snack(
        "muffin",
        ("muffin", "muffini"),
        ("muffin", "a muffin"),
        (Menu::Snack, Source::Pantry),
        (Pack::Treat, Eat::Bite),
        "muffin",
        ("#a0612e", "#f0e1c6"),
    ),
    snack(
        "cupcake",
        ("cupcake", "cupcake'i"),
        ("cupcake", "a cupcake"),
        (Menu::Snack, Source::Pantry),
        (Pack::Treat, Eat::Bite),
        "cupcake",
        ("#f7b2c4", "#8d5524"),
    ),
    snack(
        "churros",
        ("churros", "churros'u"),
        ("churros", "churros"),
        (Menu::Snack, Source::Pantry),
        (Pack::Treat, Eat::Bite),
        "churro",
        ("#c98a3b", "#f5f0e6"),
    ),
    snack(
        "mochi",
        ("mochi", "mochi'yi"),
        ("mochi", "mochi"),
        (Menu::Snack, Source::Fridge),
        (Pack::Treat, Eat::Bite),
        "mochi",
        ("#f7d6e0", "#fbf7f9"),
    ),
    snack(
        "marshmallows",
        ("marshmallow", "marshmallow'u"),
        ("marshmallows", "marshmallows"),
        (Menu::Snack, Source::Pantry),
        (Pack::Pouch, Eat::Pick),
        "marshmallow",
        ("#fff5f8", "#f28482"),
    ),
    snack(
        "gummy_bears",
        ("jelibon", "jelibonu"),
        ("gummy bears", "gummy bears"),
        (Menu::Snack, Source::Pantry),
        (Pack::Pouch, Eat::Pick),
        "bear",
        ("#e63946", "#ffd166"),
    ),
    snack(
        "lollipop",
        ("lolipop", "lolipopu"),
        ("lollipop", "a lollipop"),
        (Menu::Snack, Source::Pantry),
        (Pack::Treat, Eat::Bite),
        "lollipop",
        ("#e5383b", "#fbf7ef"),
    ),
    snack(
        "caramels",
        ("karamel", "karameli"),
        ("caramels", "caramels"),
        (Menu::Snack, Source::Pantry),
        (Pack::Pouch, Eat::Pick),
        "caramel",
        ("#c68642", "#f4e3c1"),
    ),
    snack(
        "hard_candy",
        ("sert şeker", "sert şekeri"),
        ("hard candy", "hard candy"),
        (Menu::Snack, Source::Pantry),
        (Pack::Box, Eat::Pick),
        "candy",
        ("#d62828", "#f1faee"),
    ),
    snack(
        "turkish_delight",
        ("lokum", "lokumu"),
        ("Turkish delight", "Turkish delight"),
        (Menu::Snack, Source::Pantry),
        (Pack::Box, Eat::Pick),
        "delight",
        ("#e75480", "#8a1538"),
    ),
    snack(
        "cotton_candy",
        ("pamuk şeker", "pamuk şekeri"),
        ("cotton candy", "cotton candy"),
        (Menu::Snack, Source::Pantry),
        (Pack::Treat, Eat::Bite),
        "cotton",
        ("#ffb3d9", "#fbf7ef"),
    ),
    snack(
        "pudding",
        ("puding", "pudingi"),
        ("pudding", "pudding"),
        (Menu::Snack, Source::Fridge),
        (Pack::Cup, Eat::Spoon),
        "pudding",
        ("#6f4e37", "#f1e3d3"),
    ),
    snack(
        "jelly",
        ("jöle", "jöleyi"),
        ("jelly", "jelly"),
        (Menu::Snack, Source::Fridge),
        (Pack::Cup, Eat::Spoon),
        "jelly",
        ("#d7263d", "#f7f7f2"),
    ),
    snack(
        "yogurt",
        ("yoğurt", "yoğurdu"),
        ("yogurt", "yogurt"),
        (Menu::Snack, Source::Fridge),
        (Pack::Cup, Eat::Spoon),
        "yogurt",
        ("#fbfaf5", "#4a90d9"),
    ),
    snack(
        "frozen_yogurt",
        ("donmuş yoğurt", "donmuş yoğurdu"),
        ("frozen yogurt", "frozen yogurt"),
        (Menu::Snack, Source::Fridge),
        (Pack::Cup, Eat::Spoon),
        "froyo",
        ("#f7c6d9", "#7fc8a9"),
    ),
    snack(
        "ice_pop",
        ("buzlu çubuk", "buzlu çubuğu"),
        ("ice pop", "an ice pop"),
        (Menu::Snack, Source::Fridge),
        (Pack::Wrapper, Eat::Bite),
        "ice_pop",
        ("#ff6b6b", "#00a6ed"),
    ),
    snack(
        "granola_bar",
        ("granola bar", "granola barı"),
        ("granola bar", "a granola bar"),
        (Menu::Snack, Source::Pantry),
        (Pack::Wrapper, Eat::Bite),
        "granola",
        ("#c8a165", "#588157"),
    ),
    snack(
        "protein_bar",
        ("protein bar", "protein barı"),
        ("protein bar", "a protein bar"),
        (Menu::Snack, Source::Pantry),
        (Pack::Wrapper, Eat::Bite),
        "bar",
        ("#7b5236", "#1b1b1e"),
    ),
    snack(
        "energy_balls",
        ("enerji topu", "enerji topunu"),
        ("energy balls", "energy balls"),
        (Menu::Snack, Source::Pantry),
        (Pack::Box, Eat::Pick),
        "energy",
        ("#7f5539", "#d6ccc2"),
    ),
    snack(
        "raisins",
        ("kuru üzüm", "kuru üzümü"),
        ("raisins", "raisins"),
        (Menu::Snack, Source::Pantry),
        (Pack::Box, Eat::Pick),
        "raisin",
        ("#4a2c2a", "#c1121f"),
    ),
    snack(
        "dried_apricots",
        ("kuru kayısı", "kuru kayısıyı"),
        ("dried apricots", "dried apricots"),
        (Menu::Snack, Source::Pantry),
        (Pack::Pouch, Eat::Pick),
        "apricot_dried",
        ("#f4a259", "#2a9d8f"),
    ),
    snack(
        "dates",
        ("hurma", "hurmayı"),
        ("dates", "dates"),
        (Menu::Snack, Source::Pantry),
        (Pack::Box, Eat::Pick),
        "date",
        ("#5c3317", "#d4a373"),
    ),
    snack(
        "dried_figs",
        ("kuru incir", "kuru inciri"),
        ("dried figs", "dried figs"),
        (Menu::Snack, Source::Pantry),
        (Pack::Pouch, Eat::Pick),
        "fig_dried",
        ("#8b5e3c", "#6a4c93"),
    ),
    snack(
        "banana_chips",
        ("muz cipsi", "muz cipsini"),
        ("banana chips", "banana chips"),
        (Menu::Snack, Source::Pantry),
        (Pack::Pouch, Eat::Pick),
        "crisp",
        ("#f1d58a", "#ffbe0b"),
    ),
    snack(
        "apple_chips",
        ("elma cipsi", "elma cipsini"),
        ("apple chips", "apple chips"),
        (Menu::Snack, Source::Pantry),
        (Pack::Pouch, Eat::Pick),
        "crisp",
        ("#f3e0b5", "#d62828"),
    ),
    snack(
        "apple",
        ("elma", "elmayı"),
        ("apple", "an apple"),
        (Menu::Fruit, Source::Bowl),
        (Pack::Whole, Eat::Bite),
        "apple",
        ("#c1272d", "#4f7942"),
    ),
    snack(
        "banana",
        ("muz", "muzu"),
        ("banana", "a banana"),
        (Menu::Fruit, Source::Bowl),
        (Pack::Peel, Eat::Bite),
        "banana",
        ("#f6d846", "#fdf3cf"),
    ),
    snack(
        "orange",
        ("portakal", "portakalı"),
        ("orange", "an orange"),
        (Menu::Fruit, Source::Bowl),
        (Pack::Peel, Eat::Pick),
        "orange",
        ("#f28c28", "#ffb347"),
    ),
    snack(
        "mandarin",
        ("mandalina", "mandalinayı"),
        ("mandarin", "a mandarin"),
        (Menu::Fruit, Source::Bowl),
        (Pack::Peel, Eat::Pick),
        "mandarin",
        ("#f77f00", "#ffb703"),
    ),
    snack(
        "grapes",
        ("üzüm", "üzümü"),
        ("grapes", "grapes"),
        (Menu::Fruit, Source::Bowl),
        (Pack::Bunch, Eat::Pick),
        "grape",
        ("#7b2d8b", "#4f7942"),
    ),
    snack(
        "strawberries",
        ("çilek", "çileği"),
        ("strawberries", "strawberries"),
        (Menu::Fruit, Source::Bowl),
        (Pack::Bunch, Eat::Pick),
        "strawberry",
        ("#d62828", "#2d6a4f"),
    ),
    snack(
        "blueberries",
        ("yaban mersini", "yaban mersinini"),
        ("blueberries", "blueberries"),
        (Menu::Fruit, Source::Bowl),
        (Pack::Bunch, Eat::Pick),
        "blueberry",
        ("#3a4a8c", "#2d6a4f"),
    ),
    snack(
        "raspberries",
        ("ahududu", "ahududuyu"),
        ("raspberries", "raspberries"),
        (Menu::Fruit, Source::Bowl),
        (Pack::Bunch, Eat::Pick),
        "raspberry",
        ("#c9184a", "#2d6a4f"),
    ),
    snack(
        "cherries",
        ("kiraz", "kirazı"),
        ("cherries", "cherries"),
        (Menu::Fruit, Source::Bowl),
        (Pack::Bunch, Eat::Pick),
        "cherry",
        ("#9d0208", "#4f7942"),
    ),
    snack(
        "peach",
        ("şeftali", "şeftaliyi"),
        ("peach", "a peach"),
        (Menu::Fruit, Source::Bowl),
        (Pack::Whole, Eat::Bite),
        "peach",
        ("#f8a978", "#e76f51"),
    ),
    snack(
        "apricot",
        ("kayısı", "kayısıyı"),
        ("apricot", "an apricot"),
        (Menu::Fruit, Source::Bowl),
        (Pack::Whole, Eat::Bite),
        "apricot",
        ("#f6a04d", "#e76f51"),
    ),
    snack(
        "plum",
        ("erik", "eriği"),
        ("plum", "a plum"),
        (Menu::Fruit, Source::Bowl),
        (Pack::Whole, Eat::Bite),
        "plum",
        ("#5a189a", "#9d4edd"),
    ),
    snack(
        "pear",
        ("armut", "armudu"),
        ("pear", "a pear"),
        (Menu::Fruit, Source::Bowl),
        (Pack::Whole, Eat::Bite),
        "pear",
        ("#c5d86d", "#8a9a5b"),
    ),
    snack(
        "kiwi",
        ("kivi", "kiviyi"),
        ("kiwi", "a kiwi"),
        (Menu::Fruit, Source::Bowl),
        (Pack::Half, Eat::Spoon),
        "kiwi",
        ("#8fbc3b", "#8b6f47"),
    ),
    snack(
        "pineapple",
        ("ananas", "ananası"),
        ("pineapple", "pineapple"),
        (Menu::Fruit, Source::Bowl),
        (Pack::Slice, Eat::Bite),
        "pineapple",
        ("#f9d84a", "#c8961e"),
    ),
    snack(
        "mango",
        ("mango", "mangoyu"),
        ("mango", "a mango"),
        (Menu::Fruit, Source::Bowl),
        (Pack::Slice, Eat::Bite),
        "mango",
        ("#ffb400", "#6a994e"),
    ),
    snack(
        "watermelon",
        ("karpuz", "karpuzu"),
        ("watermelon", "watermelon"),
        (Menu::Fruit, Source::Bowl),
        (Pack::Slice, Eat::Bite),
        "watermelon",
        ("#ef476f", "#2d6a4f"),
    ),
    snack(
        "melon",
        ("kavun", "kavunu"),
        ("melon", "melon"),
        (Menu::Fruit, Source::Bowl),
        (Pack::Slice, Eat::Bite),
        "melon",
        ("#f6c177", "#c9b458"),
    ),
    snack(
        "pomegranate",
        ("nar", "narı"),
        ("pomegranate", "a pomegranate"),
        (Menu::Fruit, Source::Bowl),
        (Pack::Half, Eat::Spoon),
        "pomegranate",
        ("#9d0208", "#c1121f"),
    ),
    snack(
        "fig",
        ("incir", "inciri"),
        ("fig", "a fig"),
        (Menu::Fruit, Source::Bowl),
        (Pack::Whole, Eat::Bite),
        "fig",
        ("#5e3a6e", "#d4776b"),
    ),
    snack(
        "papaya",
        ("papaya", "papayayı"),
        ("papaya", "a papaya"),
        (Menu::Fruit, Source::Bowl),
        (Pack::Half, Eat::Spoon),
        "papaya",
        ("#ff8c42", "#7fa34a"),
    ),
    snack(
        "passion_fruit",
        ("çarkıfelek meyvesi", "çarkıfelek meyvesini"),
        ("passion fruit", "a passion fruit"),
        (Menu::Fruit, Source::Bowl),
        (Pack::Half, Eat::Spoon),
        "passion",
        ("#f9c74f", "#5a189a"),
    ),
    snack(
        "dragon_fruit",
        ("ejder meyvesi", "ejder meyvesini"),
        ("dragon fruit", "a dragon fruit"),
        (Menu::Fruit, Source::Bowl),
        (Pack::Half, Eat::Spoon),
        "dragon",
        ("#f7f3ef", "#e0218a"),
    ),
    snack(
        "lychee",
        ("liçi", "liçiyi"),
        ("lychees", "lychees"),
        (Menu::Fruit, Source::Bowl),
        (Pack::Bunch, Eat::Pick),
        "lychee",
        ("#f8f4ec", "#c0392b"),
    ),
    snack(
        "grapefruit",
        ("greyfurt", "greyfurtu"),
        ("grapefruit", "a grapefruit"),
        (Menu::Fruit, Source::Bowl),
        (Pack::Half, Eat::Spoon),
        "grapefruit",
        ("#f4845f", "#f9c74f"),
    ),
    snack(
        "coconut",
        ("hindistan cevizi", "hindistan cevizini"),
        ("coconut", "coconut"),
        (Menu::Fruit, Source::Bowl),
        (Pack::Slice, Eat::Bite),
        "coconut",
        ("#fbfaf3", "#5c4033"),
    ),
];

pub const SHAPES: [&str; 84] = [
    "chip",
    "triangle",
    "puff",
    "square",
    "knot",
    "rice_cake",
    "peanut",
    "almond",
    "walnut",
    "cashew",
    "pistachio",
    "hazelnut",
    "mixed",
    "seed",
    "pea",
    "pod",
    "olive",
    "pickle",
    "cube",
    "string",
    "strip",
    "sheet",
    "carrot",
    "cucumber",
    "celery",
    "ring",
    "mozzarella",
    "egg",
    "tablet",
    "bar",
    "wafer",
    "biscuit",
    "cookie",
    "gingerbread",
    "macaron",
    "muffin",
    "cupcake",
    "churro",
    "mochi",
    "marshmallow",
    "bear",
    "lollipop",
    "caramel",
    "candy",
    "delight",
    "cotton",
    "pudding",
    "jelly",
    "yogurt",
    "froyo",
    "ice_pop",
    "granola",
    "energy",
    "raisin",
    "apricot_dried",
    "date",
    "fig_dried",
    "crisp",
    "apple",
    "banana",
    "orange",
    "mandarin",
    "grape",
    "strawberry",
    "blueberry",
    "raspberry",
    "cherry",
    "peach",
    "apricot",
    "plum",
    "pear",
    "kiwi",
    "pineapple",
    "mango",
    "watermelon",
    "melon",
    "pomegranate",
    "fig",
    "papaya",
    "passion",
    "dragon",
    "lychee",
    "grapefruit",
    "coconut",
];

pub const PRODUCE: [Snack; 7] = [
    snack(
        "greenhouse_tomato",
        ("seradan topladığım domates", "seradan topladığım domatesi"),
        ("tomato from the greenhouse", "a tomato from the greenhouse"),
        (Menu::Snack, Source::Basket),
        (Pack::Whole, Eat::Bite),
        "apple",
        ("#d8432f", "#3f7d3a"),
    ),
    snack(
        "greenhouse_strawberry",
        ("seradan topladığım çilek", "seradan topladığım çileği"),
        ("strawberry from the greenhouse", "a strawberry from the greenhouse"),
        (Menu::Snack, Source::Basket),
        (Pack::Bunch, Eat::Pick),
        "strawberry",
        ("#d62828", "#2d6a4f"),
    ),
    snack(
        "greenhouse_pepper",
        ("seradan topladığım biber", "seradan topladığım biberi"),
        ("pepper from the greenhouse", "a pepper from the greenhouse"),
        (Menu::Snack, Source::Basket),
        (Pack::Whole, Eat::Bite),
        "carrot",
        ("#c8321f", "#2f6b2f"),
    ),
    snack(
        "greenhouse_lettuce",
        ("seradan topladığım marul", "seradan topladığım marulu"),
        ("lettuce from the greenhouse", "lettuce from the greenhouse"),
        (Menu::Snack, Source::Basket),
        (Pack::Bunch, Eat::Pick),
        "strip",
        ("#7fb04a", "#4d7a2a"),
    ),
    snack(
        "greenhouse_mint",
        ("seradan topladığım nane", "seradan topladığım naneyi"),
        ("mint from the greenhouse", "mint from the greenhouse"),
        (Menu::Snack, Source::Basket),
        (Pack::Bunch, Eat::Pick),
        "strip",
        ("#3f9a5a", "#2a6b3c"),
    ),
    snack(
        "greenhouse_basil",
        ("seradan topladığım fesleğen", "seradan topladığım fesleğeni"),
        ("basil from the greenhouse", "basil from the greenhouse"),
        (Menu::Snack, Source::Basket),
        (Pack::Bunch, Eat::Pick),
        "strip",
        ("#2f8a3e", "#1f5e2a"),
    ),
    snack(
        "greenhouse_lemon",
        ("seradan topladığım limon", "seradan topladığım limonu"),
        ("lemon from the greenhouse", "a lemon from the greenhouse"),
        (Menu::Snack, Source::Basket),
        (Pack::Whole, Eat::Bite),
        "orange",
        ("#f2d23c", "#4f7a2a"),
    ),
];

pub fn all() -> impl Iterator<Item = &'static Snack> {
    SNACKS.iter().chain(PRODUCE.iter())
}

pub fn snack_of(id: &str) -> Option<&'static Snack> {
    all().find(|s| s.id == id)
}

pub fn on_menu(menu: Menu, id: &str) -> Option<&'static Snack> {
    snack_of(id).filter(|s| s.menu == menu)
}

pub fn ids(menu: Menu) -> Vec<&'static str> {
    all().filter(|s| s.menu == menu).map(|s| s.id).collect()
}

pub fn catalog() -> Value {
    json!({
        "sources": Source::ALL.iter().map(|s| json!({ "id": s.as_str(), "item": s.item() })).collect::<Vec<_>>(),
        "packs": Pack::ALL.iter().map(|p| p.as_str()).collect::<Vec<_>>(),
        "eats": Eat::ALL.iter().map(|e| e.as_str()).collect::<Vec<_>>(),
        "shapes": SHAPES.to_vec(),
        "snacks": all().map(|s| json!({
            "id": s.id,
            "tr": s.tr,
            "en": s.en,
            "en_a": s.en_a,
            "menu": s.menu.as_str(),
            "source": s.source.as_str(),
            "item": s.source.item(),
            "pack": s.pack.as_str(),
            "eat": s.eat.as_str(),
            "shape": s.shape,
            "colour": s.colour,
            "accent": s.accent,
        })).collect::<Vec<_>>(),
    })
}

pub fn export(dir: &std::path::Path) -> Result<(), String> {
    let text = serde_json::to_string_pretty(&catalog()).map_err(|e| e.to_string())?;
    std::fs::write(dir.join("snacks.json"), format!("{text}\n")).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    const SPEC: &str = "Patates cipsi, tortilla cipsi, patlamış mısır, kraker, pretzel, pirinç patlağı, fıstık, badem, ceviz, kaju, antep fıstığı, fındık, karışık kuruyemiş, ay çekirdeği, kabak çekirdeği, kavrulmuş nohut, edamame, zeytin, turşu, peynir küpleri, çubuk peynir, kurutulmuş et, deniz yosunu, havuç çubukları, salatalık dilimleri, kereviz ve fıstık ezmesi, soğan halkası, mozzarella çubukları, haşlanmış yumurta, çikolata, bitter çikolata, çikolatalı bar, gofret, bisküvi, çikolata parçalı kurabiye, yulaflı kurabiye, zencefilli kurabiye, makaron, muffin, cupcake, churros, mochi, marshmallow, jelibon, lolipop, karamel, sert şeker, lokum, pamuk şeker, puding, jöle, yoğurt, donmuş yoğurt, buzlu çubuk, granola bar, protein bar, enerji topu, kuru üzüm, kuru kayısı, hurma, kuru incir, muz cipsi, elma cipsi, elma, muz, portakal, mandalina, üzüm, çilek, yaban mersini, ahududu, kiraz, şeftali, kayısı, erik, armut, kivi, ananas, mango, karpuz, kavun, nar, incir, papaya, çarkıfelek meyvesi, ejder meyvesi, liçi, greyfurt, hindistan cevizi";

    const FRESH: usize = 26;

    const SPOKEN: [(&str, char, bool); 4] = [
        ("cupcake", 'e', false),
        ("churros", 'o', false),
        ("mochi", 'i', true),
        ("marshmallow", 'o', false),
    ];

    const SOFT: [(char, char); 4] = [('k', 'ğ'), ('t', 'd'), ('ç', 'c'), ('p', 'b')];

    fn vowel(c: char) -> bool {
        "aeıioöuü".contains(c)
    }

    fn fourfold(last: char) -> char {
        match last {
            'a' | 'ı' => 'ı',
            'e' | 'i' => 'i',
            'o' | 'u' => 'u',
            _ => 'ü',
        }
    }

    fn accusative_fits(tr: &str, acc: &str) -> Result<(), String> {
        let spoken = SPOKEN.iter().find(|(w, _, _)| *w == tr);
        let last = spoken.map(|(_, v, _)| *v).or_else(|| tr.chars().rev().find(|c| vowel(*c))).ok_or("no vowel")?;
        let want = fourfold(last);
        let end = tr.chars().last().ok_or("empty")?;
        let mut stems = vec![tr.to_string()];
        if let Some((_, soft)) = SOFT.iter().find(|(hard, _)| *hard == end) {
            stems.push(format!("{}{soft}", &tr[..tr.len() - end.len_utf8()]));
        }
        if spoken.is_some() {
            stems = vec![format!("{tr}'")];
        }
        let rest = stems
            .iter()
            .find_map(|s| acc.strip_prefix(s.as_str()))
            .ok_or(format!("{acc} does not grow from {tr}"))?;
        let ends_open = spoken.map(|(_, _, open)| *open).unwrap_or(vowel(end));
        let fits: Vec<String> = if ends_open {
            vec![format!("y{want}"), format!("n{want}")]
        } else {
            vec![want.to_string()]
        };
        if !fits.iter().any(|f| f == rest) {
            return Err(format!("{acc}: ending {rest} breaks the harmony after {last}"));
        }
        if rest.starts_with('n') && !tr.contains(' ') {
            return Err(format!("{acc}: the n buffer belongs to a compound"));
        }
        Ok(())
    }

    #[test]
    fn the_catalog_holds_every_snack_and_fruit_of_the_spec_in_order_each_once() {
        let spec: Vec<String> = SPEC.split(", ").map(|s| s.to_lowercase()).collect();
        let names: Vec<String> = SNACKS.iter().map(|s| s.tr.to_string()).collect();
        assert_eq!(names, spec);
        for (i, s) in SNACKS.iter().enumerate() {
            assert!(s.id.bytes().all(|b| b.is_ascii_lowercase() || b == b'_'), "{}", s.id);
            assert!(SNACKS[..i].iter().all(|o| o.id != s.id && o.en != s.en), "{}", s.id);
            assert_eq!(snack_of(s.id), Some(s));
            assert!(SHAPES.contains(&s.shape), "{}", s.shape);
            assert!(!s.en.trim().is_empty() && s.en_a.ends_with(s.en), "{}", s.id);
            for hex in [s.colour, s.accent] {
                let h = hex.strip_prefix('#').unwrap_or("");
                assert!(h.len() == 6 && h.bytes().all(|b| b.is_ascii_hexdigit()), "{hex}");
            }
        }
        assert_eq!(snack_of("water"), None);
        assert_eq!(ids(Menu::Fruit).len(), FRESH);
        assert_eq!(ids(Menu::Snack).len() + FRESH, SNACKS.len() + PRODUCE.len());
    }

    #[test]
    fn fresh_fruit_comes_from_the_bowl_cold_things_from_the_fridge_and_dry_things_from_the_pantry() {
        for s in SNACKS {
            assert_eq!(s.menu == Menu::Fruit, s.source == Source::Bowl, "{}", s.id);
        }
        let from = |id: &str| snack_of(id).map(|s| s.source.item());
        for id in [
            "yogurt",
            "pudding",
            "cheese_cubes",
            "olives",
            "pickles",
            "ice_pop",
            "frozen_yogurt",
            "string_cheese",
        ] {
            assert_eq!(from(id), Some("fridge"), "{id}");
        }
        for id in ["potato_chips", "almonds", "chocolate_chip_cookie", "hard_candy", "turkish_delight", "raisins"] {
            assert_eq!(from(id), Some(PANTRY), "{id}");
        }
        assert_eq!(from("apple"), Some("kitchen_island"));
        assert_eq!(on_menu(Menu::Fruit, "apple").map(|s| s.id), Some("apple"));
        assert_eq!(on_menu(Menu::Snack, "apple"), None);
        assert_eq!(on_menu(Menu::Fruit, "dried_figs"), None);
    }

    #[test]
    fn each_family_eats_the_way_it_opens() {
        for s in SNACKS {
            let fits = match s.pack {
                Pack::Pouch | Pack::Box | Pack::Bowl | Pack::Bunch => s.eat == Eat::Pick,
                Pack::Wrapper | Pack::Treat | Pack::Whole | Pack::Slice => s.eat == Eat::Bite,
                Pack::Cup | Pack::Half => s.eat == Eat::Spoon,
                Pack::Peel => s.eat != Eat::Spoon,
            };
            assert!(fits, "{}", s.id);
        }
        for p in Pack::ALL {
            assert!(SNACKS.iter().any(|s| s.pack == p), "{}", p.as_str());
        }
    }

    #[test]
    fn every_accusative_follows_the_vowel_harmony_and_its_buffer() {
        let bad: Vec<String> = SNACKS.iter().filter_map(|s| accusative_fits(s.tr, s.acc).err()).collect();
        assert!(bad.is_empty(), "{bad:#?}");
        for (tr, acc) in [
            ("fıstık", "fıstığu"),
            ("elma", "elmaı"),
            ("kiraz", "kirazi"),
            ("muz", "muzyu"),
            ("lokum", "lokumnu"),
        ] {
            assert!(accusative_fits(tr, acc).is_err(), "{acc}");
        }
    }

    #[test]
    fn the_screen_reads_the_catalog_from_the_exported_file() {
        let dir = tempfile::tempdir().unwrap();
        export(dir.path()).unwrap();
        let text = std::fs::read_to_string(dir.path().join("snacks.json")).unwrap();
        let v: Value = serde_json::from_str(&text).unwrap();
        assert_eq!(v["snacks"].as_array().unwrap().len(), SNACKS.len() + PRODUCE.len());
        assert_eq!(v["snacks"][47]["id"], "turkish_delight");
        assert_eq!(v["snacks"][47]["item"], PANTRY);
        assert_eq!(v["sources"].as_array().unwrap().len(), 4);
    }
}
