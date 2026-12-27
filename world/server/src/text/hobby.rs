pub type Words = (&'static str, &'static str);

pub const MADE: [(&str, Words); 11] = [
    ("knitting", ("{work} ördüm", "I knitted {work}")),
    ("sewing", ("{work} diktim", "I sewed {work}")),
    ("jewellery", ("Boncuk ve telden {work} yaptım", "I made {work} from beads and wire")),
    ("calligraphy", ("Kaligrafiyle {work} yazdım", "I wrote {work} in calligraphy")),
    ("origami", ("Kâğıttan {work} katladım", "I folded {work} from paper")),
    ("pottery", ("Çarkta {work} yaptım", "I made {work} on the wheel")),
    ("scale_model", ("{work} yaptım", "I built {work}")),
    ("wood_carving", ("Ahşaptan {work} oydum", "I carved {work} from wood")),
    ("painting", ("Şövalede {work} boyadım", "I painted {work} at the easel")),
    ("jigsaw", ("{work} tamamladım", "I finished {work}")),
    ("block_building", ("Bloklardan {work} yaptım", "I built {work} out of blocks")),
];

pub const WORKS: [(&str, &str, Words); 55] = [
    ("knitting", "scarf", ("atkı", "scarf")),
    ("knitting", "beanie", ("bere", "beanie")),
    ("knitting", "mittens", ("çift eldiven", "pair of mittens")),
    ("knitting", "socks", ("çift çorap", "pair of socks")),
    ("sewing", "tote_bag", ("bez çanta", "tote bag")),
    ("sewing", "cushion_cover", ("minder kılıfı", "cushion cover")),
    ("sewing", "apron", ("önlük", "apron")),
    ("sewing", "pouch", ("kese", "pouch")),
    ("jewellery", "necklace", ("kolye", "necklace")),
    ("jewellery", "bracelet", ("bilezik", "bracelet")),
    ("jewellery", "ring", ("yüzük", "ring")),
    ("jewellery", "earrings", ("çift küpe", "pair of earrings")),
    ("calligraphy", "verse", ("şiir dizesi", "line of verse")),
    ("calligraphy", "quote", ("alıntı", "quotation")),
    ("calligraphy", "alphabet", ("alfabe çalışması", "alphabet sheet")),
    ("calligraphy", "monogram", ("monogram", "monogram")),
    ("origami", "crane", ("turna", "crane")),
    ("origami", "frog", ("kurbağa", "frog")),
    ("origami", "fox", ("tilki", "fox")),
    ("origami", "boat", ("kayık", "boat")),
    ("origami", "star", ("yıldız", "star")),
    ("origami", "flower", ("çiçek", "flower")),
    ("pottery", "vase", ("vazo", "vase")),
    ("pottery", "bowl", ("kâse", "bowl")),
    ("pottery", "cup", ("fincan", "cup")),
    ("pottery", "jug", ("sürahi", "jug")),
    ("pottery", "plate", ("tabak", "plate")),
    ("scale_model", "ship", ("gemi maketi", "model ship")),
    ("scale_model", "airplane", ("uçak maketi", "model airplane")),
    ("scale_model", "car", ("araba maketi", "model car")),
    ("scale_model", "castle", ("kale maketi", "model castle")),
    ("scale_model", "lighthouse", ("deniz feneri maketi", "model lighthouse")),
    ("wood_carving", "bird", ("kuş", "bird")),
    ("wood_carving", "fish", ("balık", "fish")),
    ("wood_carving", "bear", ("ayı", "bear")),
    ("wood_carving", "owl", ("baykuş", "owl")),
    ("wood_carving", "cat", ("kedi", "cat")),
    ("painting", "landscape", ("manzara resmi", "landscape")),
    ("painting", "seascape", ("deniz manzarası", "seascape")),
    ("painting", "still_life", ("natürmort", "still life")),
    ("painting", "portrait", ("portre", "portrait")),
    ("painting", "abstract", ("soyut resim", "abstract painting")),
    ("painting", "cityscape", ("şehir manzarası", "cityscape")),
    ("jigsaw", "mountains", ("dağ manzaralı yapboz", "mountain jigsaw")),
    ("jigsaw", "harbour", ("liman manzaralı yapboz", "harbour jigsaw")),
    ("jigsaw", "flowers", ("çiçekli yapboz", "flower jigsaw")),
    ("jigsaw", "space", ("uzay yapbozu", "space jigsaw")),
    ("jigsaw", "city", ("şehir yapbozu", "city jigsaw")),
    ("block_building", "house", ("ev", "house")),
    ("block_building", "tower", ("kule", "tower")),
    ("block_building", "bridge", ("köprü", "bridge")),
    ("block_building", "robot", ("robot", "robot")),
    ("block_building", "rocket", ("roket", "rocket")),
    ("origami", "butterfly", ("kelebek", "butterfly")),
    ("pottery", "teapot", ("demlik", "teapot")),
];

pub const COLOURS: [(&str, Words); 23] = [
    ("red", ("kırmızı", "red")),
    ("orange", ("turuncu", "orange")),
    ("yellow", ("sarı", "yellow")),
    ("green", ("yeşil", "green")),
    ("teal", ("çam yeşili", "teal")),
    ("blue", ("mavi", "blue")),
    ("purple", ("mor", "purple")),
    ("pink", ("pembe", "pink")),
    ("white", ("beyaz", "white")),
    ("black", ("siyah", "black")),
    ("terracotta", ("kiremit rengi", "terracotta")),
    ("cream", ("krem rengi", "cream")),
    ("mustard", ("hardal rengi", "mustard")),
    ("navy", ("lacivert", "navy")),
    ("grey", ("gri", "grey")),
    ("plum", ("mürdüm rengi", "plum")),
    ("light", ("açık renkli", "light")),
    ("honey", ("bal rengi", "honey-coloured")),
    ("dark", ("koyu renkli", "dark")),
    ("gold", ("altın rengi", "gold")),
    ("silver", ("gümüş rengi", "silver")),
    ("copper", ("bakır rengi", "copper")),
    ("indigo", ("çivit mavisi", "indigo")),
];

pub const PLACES: [(&str, Words); 5] = [
    ("art_wall", ("hobi odasındaki duvarda asılı", "hangs on the wall in the hobby room")),
    ("pottery_shelf", ("hobi odasındaki rafta duruyor", "stands on the shelf in the hobby room")),
    (
        "model_vitrine",
        ("hobi odasındaki vitrinde duruyor", "stands in the display cabinet in the hobby room"),
    ),
    (
        "origami_table",
        ("hobi odasındaki origami sehpasında duruyor", "sits on the origami table in the hobby room"),
    ),
    (
        "textile_ladder",
        ("hobi odasındaki örgü merdiveninde asılı", "hangs on the textile ladder in the hobby room"),
    ),
];

pub const ON: [(&str, Words); 5] = [
    ("art_wall", ("duvarda", "on the wall")),
    ("pottery_shelf", ("rafta", "on the shelf")),
    ("model_vitrine", ("vitrinde", "in the display cabinet")),
    ("origami_table", ("origami sehpasında", "on the origami table")),
    ("textile_ladder", ("örgü merdiveninde", "on the textile ladder")),
];

pub const KINDS: [(&str, (&str, &str, &str)); 11] = [
    ("knitting", ("örgü", "knitted piece", "knitted pieces")),
    ("sewing", ("dikiş işi", "sewn piece", "sewn pieces")),
    ("jewellery", ("takı", "piece of jewellery", "pieces of jewellery")),
    ("calligraphy", ("kaligrafi", "calligraphy sheet", "calligraphy sheets")),
    ("origami", ("origami", "origami figure", "origami figures")),
    ("pottery", ("çömlek", "pot", "pots")),
    ("scale_model", ("maket", "scale model", "scale models")),
    ("wood_carving", ("ahşap oyma", "wood carving", "wood carvings")),
    ("painting", ("tablo", "painting", "paintings")),
    ("jigsaw", ("yapboz", "framed jigsaw", "framed jigsaws")),
    ("block_building", ("blok yapı", "block build", "block builds")),
];

pub const HINT: Words = ("Yapılan iş, hobiye göre: ", "What is made, per hobby: ");
pub const DONE: Words = ("{made}; şimdi {place}.", "{made}; it now {place}.");
pub const REPLACED: Words = (
    "Yer açmak için oradaki en eski işimi, {old}, kaldırdım.",
    "To make room I took down my oldest piece there, {old}.",
);
pub const SUMMARY: Words = ("Hobi odasında yaptığım işler: {list}.", "What I made in the hobby room: {list}.");
pub const SHELF: Words = ("Hobi odasında {on} yaptığım işler: {list}.", "My own work {on} in the hobby room: {list}.");
pub const AND: Words = (" ve ", " and ");
pub const GROUPS: Words = ("; ", "; ");
