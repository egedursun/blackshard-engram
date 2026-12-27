#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ArcheryWords {
    Rules,
    Mechanics,
    Wind,
    WindParts,
    Calm,
    Points,
    Set,
    ShootOff,
    Last,
    LastPush,
    FromFront,
    FromBehind,
    FromLeft,
    FromRight,
    TowardLeft,
    TowardRight,
    Headwind,
    Tailwind,
}

pub fn archery_words(words: ArcheryWords) -> (&'static str, &'static str) {
    use ArcheryWords::*;
    match words {
        Rules => (
            "Okçuluk, set sistemi: 50 metrede 122 cm'lik hedef. Her sette ikiniz de 3 ok atarsınız, oklar sırayla atılır. Seti kazanan 2 set puanı, berabere sette ikiniz de 1 puan alır; 6 set puanına ilk ulaşan kazanır. 5–5'te tek oklu atış (shoot-off) yapılır, merkeze daha yakın ok kazanır. Bir sonraki seti set puanı geride olan başlatır. Hedef santimetre cinsinden: merkez (0, 0), x sağa, y yukarı; halkalar 6,1 cm genişliğinde, 10 halkası 6,1 cm yarıçapında, X 3,05 cm içinde; çizgiye değen ok yüksek halkadan sayılır.",
            "Archery, set system: a 122 cm face at 50 metres. In each set you both shoot 3 arrows, taking turns arrow by arrow. The set winner gets 2 set points and a tied set gives you 1 each; the first to 6 set points wins. At 5–5 there is a one-arrow shoot-off and the arrow closer to the centre wins. The archer behind on set points starts the next set. The face is in centimetres: centre (0, 0), x to the right, y up; rings are 6.1 cm wide, the 10 is within 6.1 cm, the X within 3.05 cm, and an arrow touching a line scores the higher ring.",
        ),
        Mechanics => (
            "aim.x ve aim.y nişangâhın hedefte tutulduğu nokta; nişangâh, durgun havada tam çekişle (aim.power 1,0) atılan ok nişan noktasına düşecek biçimde ayarlıdır. aim.power çekiştir: 1,0 ankraj, daha kısa çekiş daha yavaş bir ok demektir ve her 0,01 eksik çekiş oku yaklaşık {low} cm aşağı düşürür. Ok yaklaşık {flight} saniye uçar; yan rüzgâr oku saniyede metre başına yaklaşık {drift} cm yana taşır; karşıdan esen rüzgâr her 1 m/s için oku yaklaşık {head} cm alçaltır, arkadan esen rüzgâr aynı ölçüde yükseltir. Her oka insan tutuşunun, bırakışının ve çekişinin değişkenliği eklenir: 50 metrede yanlara ve dikeyde yaklaşık {spread} cm (bir standart sapma).",
            "aim.x and aim.y are where the sight is held on the face; the sight is set so that a full draw (aim.power 1.0) in still air lands on the aim point. aim.power is the draw: 1.0 is the anchor, a shorter draw means a slower arrow, and each 0.01 of draw short lands the arrow about {low} cm lower. The arrow flies for about {flight} seconds; a crosswind carries it about {drift} cm sideways per metre per second, and each 1 m/s of headwind lands it about {head} cm lower, a tailwind about as much higher. Every arrow also carries the variation of a human hold, release and draw: at 50 metres about {spread} cm sideways and vertically (one standard deviation).",
        ),
        Wind => (
            "Bu setin rüzgârı: ortalama {speed} m/s, {dir} ({deg}°), ±%{gust} esintili ({low}–{high} m/s), yönü ±{wobble}° salınır; şu an {now} m/s.",
            "This set's wind: {speed} m/s on average, {dir} ({deg}°), gusting ±{gust}% ({low}–{high} m/s) and swinging ±{wobble}°; right now {now} m/s.",
        ),
        WindParts => (
            "Ortalamada rüzgâr bileşenleri: menzile dik {cross} m/s ({side}; + değer +x yönüne) ve menzil boyunca {along} m/s ({along_dir}; + değer karşıdan); şu an {cross_now} ve {along_now} m/s.",
            "Wind components at the mean: {cross} m/s across the range ({side}; + is toward +x) and {along} m/s along it ({along_dir}; + is a headwind); right now {cross_now} and {along_now} m/s.",
        ),
        Calm => ("Bu sette rüzgâr yok.", "There is no wind this set."),
        Points => (
            "Set puanı: sende {mine}, {person} adlı oyuncuda {theirs}. Toplam: sende {mine_total}, {person} adlı oyuncuda {their_total}.",
            "Set points: you {mine}, {person} {theirs}. Totals: you {mine_total}, {person} {their_total}.",
        ),
        Set => ("{n}. set: senin okların {mine}; {person} adlı oyuncunun okları {theirs}.", "Set {n}: your arrows {mine}; {person}'s arrows {theirs}."),
        ShootOff => (
            "Shoot-off: ikiniz de tek ok atarsınız, merkeze yakın olan kazanır. Senin okun {mine}; {person} adlı oyuncunun oku {theirs}.",
            "Shoot-off: one arrow each, closest to the centre wins. Your arrow {mine}; {person}'s arrow {theirs}.",
        ),
        Last => ("{who} son oku: {arrow}.", "{who}'s last arrow: {arrow}."),
        LastPush => (
            "O okta nişangâh ({aim_x}, {aim_y}) noktasındaydı; rüzgâr oku ({push_x}, {push_y}) cm taşıdı.",
            "On that arrow the sight was on ({aim_x}, {aim_y}) and the wind moved it ({push_x}, {push_y}) cm.",
        ),
        FromFront => ("hedef tarafından esiyor", "blowing from the target"),
        FromBehind => ("arkandan esiyor", "blowing from behind you"),
        FromLeft => ("soldan esiyor, oku sağa iter", "blowing from the left, pushing arrows right"),
        FromRight => ("sağdan esiyor, oku sola iter", "blowing from the right, pushing arrows left"),
        TowardLeft => ("sola doğru", "toward the left"),
        TowardRight => ("sağa doğru", "toward the right"),
        Headwind => ("karşıdan esen", "a headwind"),
        Tailwind => ("arkadan esen", "a tailwind"),
    }
}
