#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PoolText {
    Rules,
    Mechanics,
    Fields,
    Pockets,
    Balls,
    Groups,
    Open,
    HandAnywhere,
    HandKitchen,
    Call,
    Last,
    LastNone,
    Foul,
    Scratch,
    NoContact,
    WrongBall,
    NoRail,
    Solids,
    Stripes,
    Potted,
    Break,
}

pub fn pool_text(t: PoolText) -> (&'static str, &'static str) {
    use PoolText::*;
    match t {
        Rules => (
            "Bilardo (8 top, WPA kuralları): masa 2,24 × 1,12 metre, 4 köşe ve 2 yan cep. Açıştan sonra masa açıktır; açış dışındaki ilk kurallı sokuşta sokulan topun grubu (düz 1–7 ya da çizgili 9–15) senindir. Kurallı olarak kendi grubundan (açık masada herhangi bir gruptan) top soktuğun sürece sıra sende kalır. Faul: beyazı sokmak, hiçbir topa değmemek, önce rakip gruba ya da grubun bitmeden 8'e vurmak, temastan sonra hiçbir topun bandı bulmaması ve hiçbir topun girmemesi. Fauldan sonra rakip beyazı masada istediği yere koyar; açışta beyaz girerse yalnızca baş çizgisinin gerisine koyar. Açışta 8 girerse 8 ayak noktasına geri konur. Grubunu bitirdikten sonra 8'i seçtiğin cebe sokan kazanır; 8'i erken, başka cebe ya da beyazla birlikte sokan kaybeder.",
            "Pool (8-ball, WPA rules): the table is 2.24 × 1.12 metres with 4 corner and 2 side pockets. The table is open after the break; the first legal pot after the break gives you that ball's group (solids 1–7 or stripes 9–15). You keep the turn while you legally pot a ball of your group (any group while the table is open). Fouls: potting the cue ball, hitting no ball, first hitting the other group or the 8 before your group is cleared, and no ball reaching a cushion after contact while nothing is potted. After a foul the opponent places the cue ball anywhere on the table; after a scratch on the break, only behind the head string. An 8 potted on the break is spotted again on the foot spot. After clearing your group, potting the 8 in the pocket you called wins; potting the 8 early, in another pocket or together with the cue ball loses.",
        ),
        Mechanics => (
            "Fizik: top 57,15 mm, 0,17 kg. Vuruştan sonra top önce kayar, sürtünme onu doğal yuvarlanmaya getirir; ortadan vurulan top yuvarlanmaya başlangıç hızının 5/7'siyle geçer. Üstten vuruş (top > 0) temastan sonra beyazı ileri, alttan vuruş (top < 0) geri çeker. Yan falso (spin) beyazı vuruş yönünün tersine en çok 2° saptırır (squirt), bant dönüşünü uzatır ya da kısaltır ve nesne topa ters yönde fırlatma (throw) etkisi verir. Toplar arası temas sürtünmesi kesme vuruşlarında nesne topu kesme yönünden yaklaşık 1–4° saptırır; etki yavaş vuruşta büyür. Bant çarpması hızla birlikte biraz daha çok enerji kaybettirir. Cepler gerçek ağızlıdır (köşe 114 mm, yan 127 mm); top çeneye çarpıp dönebilir. Sapma: her vuruşun yönüne rastgele bir sapma eklenir; güç 0,6'yı geçince ve falso büyüdükçe sapma artar. Güce ve falsoya da küçük rastgele sapmalar eklenir.",
            "Physics: ball 57.15 mm, 0.17 kg. After the strike the ball first slides; friction brings it to natural roll, and a centre-struck ball starts rolling at 5/7 of its start speed. Follow (top > 0) carries the cue ball forward after contact, draw (top < 0) pulls it back. Side spin deflects the cue ball up to 2° away from the side struck (squirt), lengthens or shortens the cushion rebound, and throws the object ball the opposite way. Ball-to-ball friction throws the object ball about 1–4° off the cut line on cut shots; the effect grows at slow speed. Cushion impacts lose a little more energy at higher speed. The pockets have real mouths (corner 114 mm, side 127 mm); a ball can hit a jaw and rattle out. Deviation: every shot's direction gets a random deviation, which grows once power passes 0.6 and as the spin offset grows. Power and spin also get small random deviations.",
        ),
        Fields => (
            "Atış alanları: aim.x vuruş yönü derece (0 = +x, saat yönünün tersine artar); aim.power 0–1 beyazın hızı (0,4–7,5 m/s, düşük güçte ince ayar); aim.spin −1–1 yan falso (sağ pozitif, en çok yarıçapın yarısı); aim.top −1–1 dikey falso (üst pozitif); elinde top varken aim.cue {x, y} beyazın konacağı yer (metre); 8'e vururken aim.pocket cep numarası.",
            "Shot fields: aim.x is the cue direction in degrees (0 = +x, increasing anticlockwise); aim.power 0–1 is the cue ball speed (0.4–7.5 m/s, finer at low power); aim.spin −1–1 is side spin (right positive, at most half the radius); aim.top −1–1 is vertical spin (top positive); with ball in hand aim.cue {x, y} is where the cue ball goes (metres); when you shoot at the 8, aim.pocket is the pocket number.",
        ),
        Pockets => ("Cepler (numara: x, y metre): {pockets}.", "Pockets (number: x, y in metres): {pockets}."),
        Balls => ("Masadaki toplar (numara: x, y metre): {balls}.", "Balls on the table (number: x, y in metres): {balls}."),
        Groups => ("Grubun: {mine}; {person} adlı oyuncunun grubu: {theirs}.", "Your group: {mine}; {person}'s group: {theirs}."),
        Open => ("Masa açık: gruplar henüz belli değil.", "The table is open: the groups are not set yet."),
        HandAnywhere => ("Elinde top: beyazı masada boş bir yere koyabilirsin (aim.cue).", "Ball in hand: the cue ball goes anywhere free on the table (aim.cue)."),
        HandKitchen => ("Elinde top, baş çizgisinin gerisinde: x en çok {x} metre (aim.cue).", "Ball in hand behind the head string: x at most {x} metres (aim.cue)."),
        Call => ("Grubun bitti: sıradaki atış 8'e ve cebi aim.pocket ile seçilir.", "Your group is cleared: the next shot is at the 8, with its pocket chosen in aim.pocket."),
        Last => ("Son vuruş ({who}): ilk değilen top {first}, sokulanlar {potted}.", "Last shot ({who}): first ball hit {first}, potted {potted}."),
        LastNone => ("Henüz vuruş yok; açış sırası {who}.", "No shot yet; the break is {who}'s."),
        Foul => ("Faul: {foul}.", "Foul: {foul}."),
        Scratch => ("beyaz top cebe girdi", "the cue ball went in"),
        NoContact => ("beyaz hiçbir topa değmedi", "the cue ball hit nothing"),
        WrongBall => ("önce yanlış topa vuruldu", "the wrong ball was hit first"),
        NoRail => ("temastan sonra hiçbir top banda gitmedi", "no ball reached a cushion after contact"),
        Solids => ("düz (1–7)", "solids (1–7)"),
        Stripes => ("çizgili (9–15)", "stripes (9–15)"),
        Potted => ("sokuldu", "potted"),
        Break => ("açış", "the break"),
    }
}
