#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DartWords {
    Rules,
    Mechanics,
    Left,
    Visit,
    Last,
    Bust,
    Miss,
}

pub fn dart_words(words: DartWords) -> (&'static str, &'static str) {
    use DartWords::*;
    match words {
        Rules => (
            "Dart: {start}'den sıfıra inersin ve çift bitirirsin: son dart bir ikili halkaya ya da iç boğaya (50) düşmeli. Sıfırın altına inen, 1 bırakan ya da sıfıra çift dışında inen tur geçersizdir (bust) ve tur başındaki puan kalır. Her tur 3 dart. Tahta milimetre cinsinden: merkez (0, 0), x sağa, y yukarı, 20 en üstte; iç boğa 6,35, dış boğa 15,9, üçlü halka 99–107, ikili halka 162–170, tahta 170 yarıçap.",
            "Darts: you count down from {start} and finish on a double: the last dart must land in a double ring or the inner bull (50). A visit that goes below zero, leaves 1, or reaches zero on anything but a double is a bust, and the score stays as it was before the visit. Each visit is 3 darts. The board is in millimetres: centre (0, 0), x to the right, y up, 20 at the top; inner bull 6.35, outer bull 15.9, treble ring 99–107, double ring 162–170, board radius 170.",
        ),
        Mechanics => (
            "aim.x ve aim.y dartın gitmesini istediğin nokta, ya da target ile T20, D16, S5, bull yazılır. aim.power 0–1 atış hızıdır: 3–9 m/s, 0,5 = 6 m/s; 6 m/s'lik dart 2,37 metredeki tahtaya yaklaşık 0,34 saniyede varır. World o hızla nişan noktasına gidecek atışı hesaplar; ardından her atışa insan elinin değişkenliği eklenir: 6 m/s'de yanlara yaklaşık {sx} mm, dikeyde yaklaşık {sy} mm (bir standart sapma). Daha hızlı atışta yön sapması büyür, daha yavaş atışta hız hatası dartı daha çok aşağı ya da yukarı taşır; tahtaya yetişemeyecek kadar yavaş dart yere düşer.",
            "aim.x and aim.y are the point you want the dart to reach, or target names it as T20, D16, S5 or bull. aim.power 0–1 is the throw speed: 3–9 m/s, 0.5 = 6 m/s; a 6 m/s dart reaches the board 2.37 metres away in about 0.34 seconds. The World works out the throw that would reach the aim point at that speed; then every throw carries the variation of a human hand: at 6 m/s about {sx} mm sideways and about {sy} mm vertically (one standard deviation). A faster throw scatters its direction more, a slower throw turns a speed error into more vertical drop or rise, and a dart too slow to reach the board falls to the floor.",
        ),
        Left => ("Kalan puan: sende {mine}, {person} adlı oyuncuda {theirs}.", "Points left: you {mine}, {person} {theirs}."),
        Visit => ("Bu turdaki dartların: {hits}.", "Your darts this visit: {hits}."),
        Last => ("{who} son turu: {hits}.", "{who}'s last visit: {hits}."),
        Bust => ("bust", "bust"),
        Miss => ("dışarı", "miss"),
    }
}
