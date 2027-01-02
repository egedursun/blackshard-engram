//! Beer pong's words for the engram's turn facts (minigames/pong/view.rs): the rules, the rack's frame, how a throw
//! works, the cups on both sides, where the turn stands and how each throw came down. Facts only.

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PongWords {
    Rules,
    Frame,
    Mechanics,
    Theirs,
    Mine,
    Diagram,
    Drank,
    Drunk,
    Hand,
    HandTop,
    TurnFirst,
    TurnSecond,
    BallsBack,
    RebuttalYou,
    RebuttalThem,
    Overtime,
    TheirTurn,
    LastMine,
    LastTheirs,
    Cup,
    Rim,
    Next,
    Out,
    Table,
    Long,
    Wide,
    Reracked,
    ThenBack,
    ThenRebuttal,
    ThenOvertime,
    EndLeft,
}

pub fn pong_words(words: PongWords) -> (&'static str, &'static str) {
    use PongWords::*;
    match words {
        Rules => (
            "Beer pong, bire bir: 2,44 metrelik masanın iki ucunda onar bardak, ucu atan tarafa bakan bir üçgen (4-3-2-1). Her tur 2 atış; bir bardağa düşen top o bardağı masadan alır ve bardağın sahibi onu içer. Bir turda iki top da girerse \"toplar geri\": aynı taraf iki atış daha yapar. Bir tarafın 3 bardağı kalınca bunlar bir kez küçük bir üçgene yeniden dizilir. Son bardağı düşürülen taraf son şans atışı yapar: ıskalayana kadar atar; karşı tarafın kalan bardaklarının hepsini düşürürse oyun uzatmaya gider, ikiniz de 3'er bardakla. Masaya sekip bardağa giren top sayılmaz. Son şans atışı ıskalanınca son bardağı düşüren taraf kazanır.",
            "Beer pong, one on one: ten cups at each end of a 2.44 metre table, a triangle (4-3-2-1) pointing at the side that throws at it. Each turn is 2 throws; a ball that lands in a cup takes that cup off the table and the cup's side drinks it. If both balls go in in one turn it is \"balls back\": the same side throws two more. When a side has 3 cups left they are re-racked once into a small triangle. The side whose last cup goes gets a rebuttal: it throws until it misses, and if it clears all the other side's cups the game goes to overtime with 3 cups each. A ball that bounces on the table does not count. When the rebuttal misses, the side that hit the last cup wins.",
        ),
        Frame => (
            "Attığın bardaklar milimetre cinsinden, bardak ağızlarının düzleminde ve attığın yerden bakıldığı gibi verilir: x sağına doğru, y masanın uzak ucundan sana doğru (arka sıra y {back}, uç bardak y {point}); her bardağın ağzı {mouth} mm. Masa {table} mm uzunluğunda; sen kendi ucunun {release} mm gerisinden atarsın.",
            "The cups you throw at are in millimetres, on the plane of their rims, as seen from where you throw: x across to your right, y in from the far end of the table toward you (the back row at y {back}, the point cup at y {point}); each cup's mouth is {mouth} mm across. The table is {table} mm long, and you throw from {release} mm behind your own end.",
        ),
        Mechanics => (
            "aim.x ve aim.y topun inmesini istediğin nokta, ya da target ile bir bardağın numarası yazılır (\"5\"). aim.power 0–1 atış hızıdır: {min}–{max} m/s, 0,5 = {natural} m/s; bu yaklaşık {flight} saniyelik, elinin yaklaşık {apex} m üstüne çıkan bir kavistir. World nişan noktasına o hızla gidecek kavisi hesaplar; ardından her atışa insan elinin değişkenliği eklenir (ne kadar olduğu aşağıda, seviyenle birlikte); hız 0,5'ten uzaklaştıkça büyür, fazla yavaş atış kısa düşer. Merkezine {clean} mm'den yakın inen top bardağa girer; ağız kenarına inen top girebilir, yandaki bardağa düşebilir ya da dışarı seker.",
            "aim.x and aim.y are where you want the ball to come down, or target names a cup by its number (\"5\"). aim.power 0–1 is the throw's speed: {min}–{max} m/s, 0.5 = {natural} m/s, a lob of about {flight} seconds that peaks about {apex} m over your hand. The World works out the arc that reaches the aim point at that speed; then every throw carries the variation of a human hand (how much is below, with your level), more the further the speed is from 0.5, and too slow a throw falls short. A ball that comes down within {clean} mm of a cup's centre drops in; one on the rim may go in, drop into the next cup or bounce out.",
        ),
        Theirs => (
            "{person} adlı oyuncunun bardakları (sen bunlara atarsın): {n} tane: {cups}.",
            "{person}'s cups (the ones you throw at): {n} left: {cups}.",
        ),
        Mine => ("Senin bardakların: {n} tane ({cups}).", "Your cups: {n} left ({cups})."),
        Diagram => ("Attığın yerden bakınca, arka sıra üstte:\n{diagram}", "Seen from where you throw, back row on top:\n{diagram}"),
        Drank => (
            "Bu oyunda {n} bardak içtin; {person} {theirs} bardağını kaybetti.",
            "You have drunk {n} cups this game; {person} has lost {theirs}.",
        ),
        Hand => (
            "Beer pong seviyen {level} (bundan önce bitirdiğin {games} oyun): 0,5 güçte atışın yanlara yaklaşık {sx} mm, masa boyunca yaklaşık {sy} mm sapar (bir standart sapma). Oynadıkça elin oturur: bir sonraki seviye {next} oyunda.",
            "Your beer pong level is {level} ({games} games of it finished before this one): at power 0.5 your throw varies by about {sx} mm sideways and {sy} mm along the table (one standard deviation). It steadies as you play: the next level comes at {next} games.",
        ),
        HandTop => (
            "Beer pong seviyen {level} (bundan önce bitirdiğin {games} oyun): 0,5 güçte atışın yanlara yaklaşık {sx} mm, masa boyunca yaklaşık {sy} mm sapar (bir standart sapma).",
            "Your beer pong level is {level} ({games} games of it finished before this one): at power 0.5 your throw varies by about {sx} mm sideways and {sy} mm along the table (one standard deviation).",
        ),
        Drunk => (
            "Sarhoşluk düzeyin {level}/3: elinin değişkenliği %{pct} daha geniş.",
            "Your drunk level is {level} of 3: your hand's variation is {pct}% wider.",
        ),
        TurnFirst => ("Atış sırası sende: turun 1. atışı (2 atıştan).", "It is your turn: throw 1 of 2."),
        TurnSecond => (
            "Atış sırası sende: turun 2. atışı (ilk topun: {first}).",
            "It is your turn: throw 2 of 2 (your first ball: {first})."
        ),
        BallsBack => (
            "Toplar geri: iki topun da girdi, iki atış daha yaparsın.",
            "Balls back: both your balls went in, so you throw two more.",
        ),
        RebuttalYou => (
            "Son şans atışı: {person} son bardağını düşürdü; ıskalayana kadar atarsın. Kalan bardaklarının hepsini düşürürsen oyun 3'er bardakla uzatmaya gider.",
            "Rebuttal: {person} hit your last cup, so you throw until you miss. Clear all their cups and the game goes to overtime with 3 cups each.",
        ),
        RebuttalThem => (
            "Son şans atışı: {person} adlı oyuncunun son bardağını düşürdün; şimdi o, ıskalayana kadar atar.",
            "Rebuttal: you hit {person}'s last cup, and now they throw until they miss.",
        ),
        Overtime => ("Uzatma {n}: ikiniz de 3'er bardakla.", "Overtime {n}: 3 cups each."),
        TheirTurn => ("Atış sırası {person} adlı oyuncuda.", "It is {person}'s turn to throw."),
        LastMine => (
            "Son atışın: ({aim_x}, {aim_y}) noktasına {power} güçle attın, top ({x}, {y}) noktasına indi: {landing}.",
            "Your last throw: aimed at ({aim_x}, {aim_y}) with power {power}, it came down at ({x}, {y}): {landing}.",
        ),
        LastTheirs => (
            "{person} adlı oyuncunun son atışı ({x}, {y}) noktasına indi: {landing}.",
            "{person}'s last throw came down at ({x}, {y}): {landing}.",
        ),
        Cup => ("{cup} numaralı bardağa girdi", "in cup {cup}"),
        Rim => ("{cup} numaralı bardağın kenarına değip girdi", "off the rim of cup {cup} and in"),
        Next => ("{rim} numaralı bardağın kenarından {cup} numaralı bardağa düştü", "off the rim of cup {rim} into cup {cup}"),
        Out => ("{rim} numaralı bardağın kenarından dışarı sekti", "off the rim of cup {rim} and out"),
        Table => ("masaya indi, bardağa girmedi", "down on the table, in no cup"),
        Long => ("uzun gitti, masanın ucunu geçti", "long, past the end of the table"),
        Wide => ("açık gitti, masanın yanından düştü", "wide, off the side of the table"),
        Reracked => ("; kalan bardaklar küçük bir üçgene dizildi", "; the cups left were re-racked into a small triangle"),
        ThenBack => ("; toplar geri", "; balls back"),
        ThenRebuttal => ("; son bardaktı, son şans atışı başladı", "; it was the last cup, and the rebuttal started"),
        ThenOvertime => ("; son şans atışı bardakları bitirdi, uzatma başladı", "; the rebuttal cleared the cups, and overtime started"),
        EndLeft => ("kazananın {n} bardağı kaldı", "the winner had {n} cups left"),
    }
}
