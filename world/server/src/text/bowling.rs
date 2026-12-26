#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BowlText {
    Rules,
    Lane,
    Fields,
    Mechanics,
    Card,
    Standing,
    Last,
    Gutter,
    Split,
    Frame,
}

pub fn bowl_text(t: BowlText) -> (&'static str, &'static str) {
    use BowlText::*;
    match t {
        Rules => (
            "Bowling: 10 frame; her framede en fazla 2 atış. Strike (ilk atışta 10 lobut) sonraki iki atışı, spare (iki atışta 10) sonraki atışı bonus ekler; onuncu framede strike ya da spare ek atış kazandırır. Yüksek toplam kazanır.",
            "Bowling: 10 frames of up to 2 balls. A strike (all 10 with the first ball) adds the next two balls as a bonus, a spare (10 with two balls) adds the next ball; a strike or spare in the tenth frame earns extra balls. The higher total wins.",
        ),
        Lane => (
            "Pist: faul çizgisinden baş lobuta 18,29 m, 1,054 m geniş, 39 tahta. Tahtalar sağ oluktan sayılır (1 sağ kenar, 20 orta, 39 sol kenar); senin sağ elinle atarsın. Oklar 4,57 m'de 5, 10, 15, 20, 25, 30 ve 35. tahtalarda. Yağ deseni ilk 12,19 m'de (40 ft): ortada (8–31. tahtalar) yağ fazla, kenarlarda azdır; 12,19 m'den sonrası kurudur. Lobutlar: 1 önde ortada; 2 (sol) ve 3 (sağ) ikinci sırada; 4, 5, 6 üçüncü; 7, 8, 9, 10 arkada, soldan sağa; aralıkları 30,5 cm.",
            "Lane: 18.29 m from the foul line to the head pin, 1.054 m wide, 39 boards. Boards are counted from the right gutter (1 the right edge, 20 the middle, 39 the left edge); you bowl right-handed. The arrows are at 4.57 m on boards 5, 10, 15, 20, 25, 30 and 35. The oil pattern covers the first 12.19 m (40 ft): heavier in the middle (boards 8–31), lighter on the outside; beyond 12.19 m the lane is dry. Pins: 1 in front in the middle; 2 (left) and 3 (right) in the second row; 4, 5, 6 third; 7, 8, 9, 10 at the back, left to right; 30.5 cm apart.",
        ),
        Fields => (
            "Atış alanları: aim.x duruş tahtası (1–39; top bedenin yaklaşık 6 tahta sağından bırakılır); aim.y okların hizasında topun geçmesini istediğin tahta (1–39); aim.power 0–1 top hızı (5,4–8,9 m/s); aim.spin −1–1 kavis: pozitif sağ elle normal kavis (top kurulukta sola döner), büyüklük dönüş hızını (90–400 dev/dk) ve eksen dönüşünü artırır, negatif ters kavis.",
            "Shot fields: aim.x is your stance board (1–39; the ball is laid down about 6 boards right of your body); aim.y is the board you want the ball to cross at the arrows (1–39); aim.power 0–1 is the ball speed (5.4–8.9 m/s); aim.spin −1–1 is the hook: positive is the normal right-handed hook (the ball turns left on the dry part), its size raises the rev rate (90–400 rpm) and the axis rotation, negative is a backup ball.",
        ),
        Mechanics => (
            "Fizik: top 6,8 kg, 21,6 cm. Top önce kayar; yağda sürtünme düşüktür ve top az döner, kuru bölümde sürtünme artar ve dönüş topu kavise sokar; dönüş hıza eşitlenince top düz yuvarlanır. Lobutlara giriş tahtası ve açısı lobut hareketini belirler; lobutlar birbirine ve yan duvarlara çarpar, her çarpmada küçük rastgele farklar vardır. Sapma: her atışta bırakış tahtası, okların hizasındaki çizgi, hız, dönüş ve bırakış zamanlamasına rastgele sapmalar eklenir; erken bırakış hızı düşürür ve çizgiyi dağıtır, geç bırakış topu sola çeker.",
            "Physics: the ball is 6.8 kg, 21.6 cm. It slides first; in the oil friction is low and the ball turns little, on the dry part friction rises and the spin hooks the ball; once the spin matches the speed the ball rolls straight. The entry board and angle at the pins set the pin action; pins hit each other and the side walls, with small random differences on each contact. Deviation: every ball gets random deviations in the laydown board, the line at the arrows, speed, revs and release timing; an early release lowers the speed and spreads the line, a late release pulls the ball left.",
        ),
        Card => ("Skor kartı (bonus atışları gelmiş frame'lerin kesinleşen puanı): sen {mine} (frame'ler {frames}), {person} {theirs} (frame'ler {their_frames}).", "Score card (settled points of the frames whose bonus balls are in): you {mine} (frames {frames}), {person} {theirs} (frames {their_frames})."),
        Standing => ("Ayakta kalan lobutlar: {pins}.", "Pins standing: {pins}."),
        Last => ("Son atış ({who}): {down} lobut devrildi; lobutlara {board}. tahtadan {angle}° açıyla girdi{extra}.", "Last ball ({who}): {down} pins down; it entered the pins on board {board} at {angle}°{extra}."),
        Gutter => (", top oluğa düştü", ", into the gutter"),
        Split => (", split kaldı", ", a split is left"),
        Frame => ("Sıradaki atış: {frame}. frame, {ball}. atış.", "Next ball: frame {frame}, ball {ball}."),
    }
}
