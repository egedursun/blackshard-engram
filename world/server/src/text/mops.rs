pub const TITLE: (&str, &str) = ("Paspas robotu {n}", "Mop robot {n}");
pub const DOCKED: (&str, &str) = ("yuvasında şarj oluyor", "charging in its dock");
pub const GOING: (&str, &str) = ("yolda", "on its way");
pub const SCANNING: (&str, &str) = ("hologramla odayı tarıyor", "scanning the room with its hologram");
pub const MOPPING: (&str, &str) = ("yeri siliyor", "mopping the floor");
pub const YIELDING: (&str, &str) = ("yol veriyor", "giving way");
pub const FLEET: (&str, &str) = (
    "Paspas robotları: koridorlardaki yuvalarından çıkan {count} küçük paspas robotu sırayla koridorları ve diğer odaları siler; {skip} onların turlarının dışında kalır ve bekleyen ev işlerinin konusudur; {now}",
    "The mop robots: {count} small mop robots leave their docks in the corridors and clean the corridors and the other rooms in turn; {skip} stay outside their rounds and belong to the chores waiting; {now}",
);
pub const BUSY: (&str, &str) = (
    "şu an {busy} robot temizlikte ({rooms}), {idle} robot yuvasında.",
    "right now {busy} are cleaning ({rooms}) and {idle} are in their docks.",
);
pub const ALL_DOCKED: (&str, &str) = ("şu an hepsi yuvasında.", "right now all of them are in their docks.");
pub const AND: (&str, &str) = (" ve ", " and ");
