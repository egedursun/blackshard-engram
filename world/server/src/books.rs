use std::sync::OnceLock;

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

use crate::life::Seeded;
use crate::rules::books as rules;
use crate::text::books::{book_words, BookWords};
use crate::text::fill;

pub const SOURCE: &str = include_str!("../../assets/books.json");

type Sql<T> = rusqlite::Result<T>;

#[derive(Clone, Debug, Deserialize, PartialEq, Eq)]
pub struct Named {
    pub tr: String,
    pub en: String,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Eq)]
pub struct Listed {
    pub title: Named,
    pub author: String,
    #[serde(default)]
    pub acc: Option<String>,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Eq)]
pub struct Genre {
    pub id: String,
    pub name: Named,
    pub books: Vec<Listed>,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Eq)]
pub struct Catalog {
    pub genres: Vec<Genre>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Book {
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title_en: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub author: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub genre: Option<String>,
}

impl Book {
    pub fn en(&self) -> &str {
        self.title_en.as_deref().unwrap_or(&self.title)
    }

    pub fn key(&self) -> String {
        key(&self.title)
    }

    fn is(&self, title: &str) -> bool {
        let k = key(title);
        key(&self.title) == k || key(self.en()) == k
    }
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Asked {
    pub title: Option<String>,
    pub author: Option<String>,
    pub genre: Option<&'static str>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Reading {
    #[serde(flatten)]
    pub book: Book,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub from: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub to: Option<u8>,
}

impl Reading {
    pub fn of(book: Book) -> Reading {
        Reading { book, from: None, to: None }
    }

    pub fn stored(&self) -> String {
        serde_json::to_string(self).unwrap_or_default()
    }

    pub fn parse(text: &str) -> Option<Reading> {
        serde_json::from_str(text).ok()
    }

    pub fn point(&self) -> Option<u8> {
        self.to.or(self.from)
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Shelved {
    pub book: Book,
    pub point: u8,
    pub started_at: i64,
    pub read_at: i64,
}

pub fn parse(text: &str) -> Result<Catalog, String> {
    serde_json::from_str::<Catalog>(text).map_err(|e| e.to_string())
}

pub fn catalog() -> &'static Catalog {
    static CATALOG: OnceLock<Catalog> = OnceLock::new();
    CATALOG.get_or_init(|| parse(SOURCE).expect("assets/books.json parses"))
}

pub fn genre_ids() -> Vec<&'static str> {
    catalog().genres.iter().map(|g| g.id.as_str()).collect()
}

pub fn genre_id(id: &str) -> Option<&'static str> {
    catalog().genres.iter().map(|g| g.id.as_str()).find(|g| *g == id)
}

fn lower(text: &str) -> String {
    text.replace('İ', "i").replace('I', "ı").to_lowercase()
}

pub fn clean(text: &str, most: usize) -> Option<String> {
    let flat = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let bare = flat.trim_matches(|c: char| rules::QUOTES.contains(&c) || c.is_whitespace());
    (!bare.is_empty() && bare.chars().count() <= most).then(|| bare.to_string())
}

pub fn key(title: &str) -> String {
    lower(&clean(title, usize::MAX).unwrap_or_default())
}

fn listed(g: &Genre, b: &Listed) -> Book {
    Book {
        title: b.title.tr.clone(),
        title_en: Some(b.title.en.clone()),
        author: Some(b.author.clone()),
        genre: Some(g.id.clone()),
    }
}

pub fn known(title: &str) -> Option<Book> {
    let k = key(title);
    catalog()
        .genres
        .iter()
        .flat_map(|g| g.books.iter().map(move |b| (g, b)))
        .find(|(_, b)| key(&b.title.tr) == k || key(&b.title.en) == k)
        .map(|(g, b)| listed(g, b))
}

pub fn pick(genre: Option<&str>, shelf: &[Shelved], rng: &mut Seeded) -> Option<Book> {
    let all: Vec<Book> = catalog()
        .genres
        .iter()
        .filter(|g| genre.is_none_or(|id| g.id == id))
        .flat_map(|g| g.books.iter().map(move |b| listed(g, b)))
        .collect();
    let unread: Vec<&Book> = all.iter().filter(|b| !shelf.iter().any(|s| s.book.is(&b.title))).collect();
    let from: Vec<&Book> = if unread.is_empty() { all.iter().collect() } else { unread };
    (!from.is_empty()).then(|| from[rng.below(from.len())].clone())
}

pub fn open(shelf: &[Shelved]) -> Vec<&Shelved> {
    let mut list: Vec<&Shelved> = shelf.iter().filter(|s| s.point < rules::DONE).collect();
    list.sort_by(|a, b| b.read_at.cmp(&a.read_at).then_with(|| a.book.title.cmp(&b.book.title)));
    list
}

pub fn resolve(asked: Option<&Asked>, shelf: &[Shelved], rng: &mut Seeded) -> Option<Book> {
    let genre = asked.and_then(|a| a.genre);
    if let Some(title) = asked.and_then(|a| a.title.as_deref()) {
        if let Some(b) = known(title) {
            return Some(b);
        }
        if let Some(s) = shelf.iter().find(|s| s.book.is(title)) {
            let mut b = s.book.clone();
            b.author = b.author.or_else(|| asked.and_then(|a| a.author.clone()));
            b.genre = b.genre.or_else(|| genre.map(str::to_string));
            return Some(b);
        }
        return Some(Book {
            title: title.to_string(),
            title_en: None,
            author: asked.and_then(|a| a.author.clone()),
            genre: genre.map(str::to_string),
        });
    }
    if let Some(s) = open(shelf).into_iter().find(|s| genre.is_none_or(|g| s.book.genre.as_deref() == Some(g))) {
        return Some(s.book.clone());
    }
    pick(genre, shelf, rng)
}

pub fn next(point: u8) -> u8 {
    rules::POINTS.iter().copied().find(|p| *p > point).unwrap_or(rules::DONE)
}

pub fn begin(shelf: &mut Vec<Shelved>, book: &Book, now: i64) -> Shelved {
    match shelf.iter_mut().find(|s| s.book.is(&book.title)) {
        Some(s) => {
            if s.point >= rules::DONE {
                s.point = 0;
                s.started_at = now;
            }
            s.book = book.clone();
            s.read_at = now;
            s.clone()
        }
        None => {
            let s = Shelved {
                book: book.clone(),
                point: 0,
                started_at: now,
                read_at: now,
            };
            shelf.push(s.clone());
            s
        }
    }
}

pub fn advance(shelf: &mut [Shelved], book: &Book, now: i64) -> Option<Shelved> {
    let s = shelf.iter_mut().find(|s| s.book.is(&book.title))?;
    s.point = next(s.point);
    s.read_at = now;
    Some(s.clone())
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Case {
    Acc,
    Gen,
}

fn spoken_number(n: u64) -> &'static str {
    let ones = (n % 10) as usize;
    let tens = (n / 10 % 10) as usize;
    if ones != 0 {
        rules::ONES[ones]
    } else if tens != 0 {
        rules::TENS[tens]
    } else if !n.is_multiple_of(1000) {
        rules::HUNDRED
    } else if !n.is_multiple_of(1_000_000) {
        rules::THOUSAND
    } else if n == 0 {
        rules::ONES[0]
    } else {
        rules::MILLION
    }
}

fn is_vowel(c: char) -> bool {
    rules::BACK_FLAT.contains(&c) || rules::FRONT_FLAT.contains(&c) || rules::BACK_ROUND.contains(&c) || rules::FRONT_ROUND.contains(&c)
}

fn sound(title: &str) -> (String, bool) {
    let bare: String = title.trim_end_matches(|c: char| !c.is_alphanumeric()).to_string();
    let tail: String = bare
        .chars()
        .rev()
        .take_while(|c| c.is_ascii_digit())
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect();
    if !tail.is_empty() {
        let n: u64 = tail
            .chars()
            .rev()
            .take(7)
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .collect::<String>()
            .parse()
            .unwrap_or(0);
        return (spoken_number(n).to_string(), false);
    }
    let word = lower(bare.rsplit(|c: char| !c.is_alphanumeric()).next().unwrap_or(""));
    let mut chars: Vec<char> = word.chars().collect();
    let soft = chars.len() > 1 && chars.last() == Some(&rules::SOFT_Y) && !is_vowel(chars[chars.len() - 2]);
    if soft {
        chars.pop();
        chars.push('i');
    }
    let owned = !soft && bare.split_whitespace().count() > 1 && chars.last().is_some_and(|c| rules::HIGH.contains(c));
    (chars.into_iter().collect(), owned)
}

pub fn suffixed(title: &str, case: Case) -> String {
    if case == Case::Acc {
        let k = key(title);
        let listed = catalog()
            .genres
            .iter()
            .flat_map(|g| g.books.iter())
            .find(|b| key(&b.title.tr) == k)
            .and_then(|b| b.acc.clone());
        if let Some(acc) = listed {
            return acc;
        }
    }
    let (s, owned) = sound(title);
    let last = s.chars().rev().find(|c| is_vowel(*c)).unwrap_or('i');
    let ends_open = s.chars().last().is_some_and(is_vowel);
    let v = if rules::BACK_FLAT.contains(&last) {
        'ı'
    } else if rules::BACK_ROUND.contains(&last) {
        'u'
    } else if rules::FRONT_ROUND.contains(&last) {
        'ü'
    } else {
        'i'
    };
    let ending = match (case, ends_open) {
        (Case::Acc, false) => format!("{v}"),
        (Case::Acc, true) if owned => format!("n{v}"),
        (Case::Acc, true) => format!("y{v}"),
        (Case::Gen, false) => format!("{v}n"),
        (Case::Gen, true) => format!("n{v}n"),
    };
    format!("{title}'{ending}")
}

fn words_at(point: u8) -> BookWords {
    match point {
        0..=19 => BookWords::Started,
        20..=39 => BookWords::Early,
        40..=59 => BookWords::Nearing,
        60..=79 => BookWords::Past,
        80..=99 => BookWords::Late,
        _ => BookWords::Finished,
    }
}

pub fn fact(book: &Book, point: u8) -> (String, String) {
    let (tr, en) = book_words(words_at(point));
    let acc = suffixed(&book.title, Case::Acc);
    let gen = suffixed(&book.title, Case::Gen);
    (fill(tr, &[("acc", &acc), ("gen", &gen)]), fill(en, &[("title", book.en())]))
}

pub fn told_lines(r: &Reading, done: bool) -> Vec<(String, String)> {
    match (done, r.from, r.to) {
        (true, Some(from), Some(to)) => {
            let mut out = Vec::new();
            if from == 0 {
                out.push(fact(&r.book, 0));
            }
            out.push(fact(&r.book, to));
            out
        }
        (false, Some(from), _) => vec![fact(&r.book, from)],
        _ => Vec::new(),
    }
}

fn item(s: &Shelved) -> (String, String) {
    let point = s.point.to_string();
    match s.book.author.as_deref() {
        Some(author) => {
            let (tr, en) = book_words(BookWords::ItemBy);
            (
                fill(tr, &[("title", &s.book.title), ("author", author), ("point", &point)]),
                fill(en, &[("title", s.book.en()), ("author", author), ("point", &point)]),
            )
        }
        None => {
            let (tr, en) = book_words(BookWords::Item);
            (
                fill(tr, &[("title", &s.book.title), ("point", &point)]),
                fill(en, &[("title", s.book.en()), ("point", &point)]),
            )
        }
    }
}

pub fn reading_line(shelf: &[Shelved]) -> Option<(String, String)> {
    let list: Vec<(String, String)> = open(shelf).into_iter().take(rules::LISTED_MAX).map(item).collect();
    if list.is_empty() {
        return None;
    }
    let (tr, en) = book_words(BookWords::Reading);
    let tr_list = list.iter().map(|(t, _)| t.as_str()).collect::<Vec<_>>().join(", ");
    let en_list = list.iter().map(|(_, e)| e.as_str()).collect::<Vec<_>>().join(", ");
    Some((fill(tr, &[("books", &tr_list)]), fill(en, &[("books", &en_list)])))
}

pub fn load(conn: &Connection, world: i64) -> Sql<Vec<Shelved>> {
    let mut stmt =
        conn.prepare("SELECT title, title_en, author, genre, point, started_at, read_at FROM books WHERE world_id = ?1 ORDER BY read_at, book_key")?;
    let rows = stmt.query_map([world], |r| {
        Ok(Shelved {
            book: Book {
                title: r.get(0)?,
                title_en: r.get(1)?,
                author: r.get(2)?,
                genre: r.get(3)?,
            },
            point: r.get::<_, i64>(4)?.clamp(0, i64::from(rules::DONE)) as u8,
            started_at: r.get(5)?,
            read_at: r.get(6)?,
        })
    })?;
    rows.collect()
}

pub fn save(conn: &Connection, world: i64, s: &Shelved) -> Sql<()> {
    conn.execute(
        "INSERT INTO books (world_id, book_key, title, title_en, author, genre, point, started_at, read_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
         ON CONFLICT(world_id, book_key) DO UPDATE SET title = excluded.title, title_en = excluded.title_en, author = excluded.author, genre = excluded.genre, point = excluded.point, started_at = excluded.started_at, read_at = excluded.read_at",
        params![
            world,
            s.book.key(),
            s.book.title,
            s.book.title_en,
            s.book.author,
            s.book.genre,
            i64::from(s.point),
            s.started_at,
            s.read_at
        ],
    )
    .map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;

    const SPEC: [&str; 23] = [
        "roman",
        "polisiye",
        "gerilim",
        "korku",
        "bilim_kurgu",
        "fantastik",
        "romantik",
        "macera",
        "tarihi_roman",
        "klasikler",
        "siir",
        "cizgi_roman",
        "manga",
        "biyografi",
        "tarih",
        "felsefe",
        "psikoloji",
        "bilim",
        "kisisel_gelisim",
        "is_dunyasi",
        "sanat",
        "gezi",
        "yemek_kitabi",
    ];

    fn crime() -> Book {
        known("Suç ve Ceza").expect("in the list")
    }

    fn free(title: &str) -> Book {
        Book {
            title: title.into(),
            ..Book::default()
        }
    }

    #[test]
    fn the_list_has_the_twenty_three_genres_of_the_spec_each_with_a_few_named_books_turkish_and_world_classics_among_them() {
        assert_eq!(genre_ids(), SPEC.to_vec());
        let mut titles = Vec::new();
        for g in &catalog().genres {
            assert!(!g.name.tr.is_empty() && !g.name.en.is_empty(), "{}", g.id);
            assert!((3..=5).contains(&g.books.len()), "{}", g.id);
            for b in &g.books {
                assert!(!b.title.tr.is_empty() && !b.title.en.is_empty() && !b.author.is_empty());
                assert!(b.title.tr.chars().count() <= rules::TITLE_CHARS && b.author.chars().count() <= rules::AUTHOR_CHARS);
                titles.push(key(&b.title.tr));
            }
        }
        let n = titles.len();
        titles.sort();
        titles.dedup();
        assert_eq!(titles.len(), n);
        for (title, author) in [
            ("Tutunamayanlar", "Oğuz Atay"),
            ("Kürk Mantolu Madonna", "Sabahattin Ali"),
            ("İnce Memed", "Yaşar Kemal"),
            ("Suç ve Ceza", "Fyodor Dostoyevski"),
            ("Sefiller", "Victor Hugo"),
        ] {
            assert_eq!(known(title).and_then(|b| b.author), Some(author.to_string()), "{title}");
        }
        let en = known("crime and punishment").expect("by its English name");
        assert_eq!((en.title.as_str(), en.genre.as_deref()), ("Suç ve Ceza", Some("klasikler")));
    }

    #[test]
    fn turkish_endings_follow_the_last_vowel_and_a_vowel_ending_takes_the_buffer_letter() {
        for (title, acc, gen) in [
            ("Suç ve Ceza", "Suç ve Ceza'yı", "Suç ve Ceza'nın"),
            ("Tutunamayanlar", "Tutunamayanlar'ı", "Tutunamayanlar'ın"),
            ("Sefiller", "Sefiller'i", "Sefiller'in"),
            ("Kozmos", "Kozmos'u", "Kozmos'un"),
            (
                "Saatleri Ayarlama Enstitüsü",
                "Saatleri Ayarlama Enstitüsü'nü",
                "Saatleri Ayarlama Enstitüsü'nün",
            ),
            ("Define Adası", "Define Adası'nı", "Define Adası'nın"),
            ("Benim Adım Kırmızı", "Benim Adım Kırmızı'yı", "Benim Adım Kırmızı'nın"),
            ("Aşk-ı Memnu", "Aşk-ı Memnu'yu", "Aşk-ı Memnu'nun"),
            ("Simyacı", "Simyacı'yı", "Simyacı'nın"),
            ("Drakula", "Drakula'yı", "Drakula'nın"),
            ("Atatürk", "Atatürk'ü", "Atatürk'ün"),
            ("Çalıkuşu", "Çalıkuşu'nu", "Çalıkuşu'nun"),
            ("Duygusal Zekâ", "Duygusal Zekâ'yı", "Duygusal Zekâ'nın"),
            ("1984", "1984'ü", "1984'ün"),
            ("Fahrenheit 451", "Fahrenheit 451'i", "Fahrenheit 451'in"),
            ("2001", "2001'i", "2001'in"),
            ("Catch-22", "Catch-22'yi", "Catch-22'nin"),
            ("The Great Gatsby", "The Great Gatsby'yi", "The Great Gatsby'nin"),
            ("Ölüm Defteri", "Ölüm Defteri'ni", "Ölüm Defteri'nin"),
            ("Ulysses!", "Ulysses!'i", "Ulysses!'in"),
        ] {
            assert_eq!(suffixed(title, Case::Acc), acc, "{title}");
            assert_eq!(suffixed(title, Case::Gen), gen, "{title}");
        }
    }

    #[test]
    fn each_reading_moves_a_book_one_point_and_five_finish_it() {
        let mut shelf = Vec::new();
        let book = crime();
        let first = begin(&mut shelf, &book, 10);
        assert_eq!((first.point, first.started_at), (0, 10));
        let mut seen = vec![first.point];
        for k in 0..5 {
            begin(&mut shelf, &book, 20 + k);
            seen.push(advance(&mut shelf, &book, 30 + k).expect("on the shelf").point);
        }
        assert_eq!(seen, rules::POINTS.to_vec());
        assert_eq!(advance(&mut shelf, &book, 99).map(|s| s.point), Some(rules::DONE));
        assert!(open(&shelf).is_empty());
        let again = begin(&mut shelf, &book, 200);
        assert_eq!((again.point, again.started_at, shelf.len()), (0, 200, 1));
        assert_eq!(advance(&mut [], &book, 1), None);
    }

    #[test]
    fn several_books_keep_their_own_points() {
        let mut shelf = Vec::new();
        let a = crime();
        let b = free("Bir Kitap");
        begin(&mut shelf, &a, 1);
        advance(&mut shelf, &a, 2);
        advance(&mut shelf, &a, 3);
        begin(&mut shelf, &b, 4);
        advance(&mut shelf, &b, 5);
        let points: Vec<(String, u8)> = open(&shelf).iter().map(|s| (s.book.title.clone(), s.point)).collect();
        assert_eq!(points, vec![("Bir Kitap".to_string(), 20), ("Suç ve Ceza".to_string(), 40)]);
    }

    #[test]
    fn an_asked_book_is_taken_as_given_a_listed_one_is_completed_and_none_continues_or_picks_a_well_known_one() {
        let mut rng = Seeded::new(7, 1);
        let asked = |title: Option<&str>, author: Option<&str>, genre: Option<&'static str>| Asked {
            title: title.map(str::to_string),
            author: author.map(str::to_string),
            genre,
        };
        let own = resolve(Some(&asked(Some("Benim Romanım"), Some("Bir Yazar"), Some("roman"))), &[], &mut rng).unwrap();
        assert_eq!(
            own,
            Book {
                title: "Benim Romanım".into(),
                title_en: None,
                author: Some("Bir Yazar".into()),
                genre: Some("roman".into()),
            }
        );
        assert_eq!(resolve(Some(&asked(Some("suç ve ceza"), None, None)), &[], &mut rng), Some(crime()));
        let picked = resolve(None, &[], &mut rng).expect("a pick");
        assert!(known(&picked.title).is_some());
        let manga = resolve(Some(&asked(None, None, Some("manga"))), &[], &mut rng).unwrap();
        assert_eq!(manga.genre.as_deref(), Some("manga"));
        let mut shelf = Vec::new();
        begin(&mut shelf, &own, 5);
        begin(&mut shelf, &crime(), 9);
        assert_eq!(resolve(None, &shelf, &mut rng), Some(crime()));
        assert_eq!(resolve(Some(&asked(None, None, Some("roman"))), &shelf, &mut rng), Some(own.clone()));
        let found = resolve(Some(&asked(Some("BENİM ROMANIM"), None, None)), &shelf, &mut rng).unwrap();
        assert_eq!(found, own);
        let mut done = Vec::new();
        let g = catalog().genres.iter().find(|g| g.id == "sanat").unwrap();
        for b in &g.books[1..] {
            let book = listed(g, b);
            begin(&mut done, &book, 1);
            for _ in 0..5 {
                advance(&mut done, &book, 2);
            }
        }
        for seed in 0..20 {
            let mut rng = Seeded::new(seed, 3);
            let b = resolve(Some(&asked(None, None, Some("sanat"))), &done, &mut rng).unwrap();
            assert_eq!(b.title, g.books[0].title.tr, "an unread book of the genre comes first");
        }
        let same = |seed| pick(None, &[], &mut Seeded::new(seed, 4)).map(|b| b.title);
        assert_eq!(same(11), same(11));
        assert!((0..40).map(same).collect::<std::collections::HashSet<_>>().len() > 10);
    }

    #[test]
    fn every_point_has_its_first_person_fact_in_both_languages() {
        let b = crime();
        let tr: Vec<String> = rules::POINTS.iter().map(|p| fact(&b, *p).0).collect();
        let en: Vec<String> = rules::POINTS.iter().map(|p| fact(&b, *p).1).collect();
        assert_eq!(
            tr,
            vec![
                "Suç ve Ceza'yı okumaya başladım.",
                "Suç ve Ceza'nın başlarındayım (yaklaşık %20).",
                "Suç ve Ceza'nın ortalarına yaklaştım (yaklaşık %40).",
                "Suç ve Ceza'nın ortasını geçtim (yaklaşık %60).",
                "Suç ve Ceza'nın sonlarına geldim (yaklaşık %80).",
                "Suç ve Ceza'yı bitirdim.",
            ]
        );
        assert_eq!(
            en,
            vec![
                "I started reading Crime and Punishment.",
                "I am near the beginning of Crime and Punishment (about 20%).",
                "I am getting near the middle of Crime and Punishment (about 40%).",
                "I am past the middle of Crime and Punishment (about 60%).",
                "I am near the end of Crime and Punishment (about 80%).",
                "I finished Crime and Punishment.",
            ]
        );
        let first = Reading {
            book: b.clone(),
            from: Some(0),
            to: Some(20),
        };
        assert_eq!(
            told_lines(&first, true).iter().map(|l| l.0.as_str()).collect::<Vec<_>>(),
            vec![tr[0].as_str(), tr[1].as_str()]
        );
        let later = Reading {
            from: Some(60),
            to: Some(80),
            ..first.clone()
        };
        assert_eq!(told_lines(&later, true), vec![fact(&b, 80)]);
        let cut = Reading {
            from: Some(40),
            to: None,
            ..first.clone()
        };
        assert_eq!(told_lines(&cut, false), vec![fact(&b, 40)]);
        assert!(told_lines(&Reading::of(b.clone()), false).is_empty());
        assert_eq!(Reading::parse(&later.stored()), Some(later));
    }

    #[test]
    fn titles_are_trimmed_unquoted_and_bounded() {
        assert_eq!(clean("  «Suç   ve Ceza»  ", 50), Some("Suç ve Ceza".to_string()));
        assert_eq!(clean("\"\"", 50), None);
        assert_eq!(clean(&"a".repeat(rules::TITLE_CHARS + 1), rules::TITLE_CHARS), None);
        assert_eq!(key("İnce  Memed"), key("ince memed"));
    }

    #[test]
    fn the_shelf_is_kept_per_world_in_the_database() {
        let conn = Connection::open_in_memory().expect("db");
        db::migrate(&conn, None, db::MIGRATIONS).expect("migrate");
        conn.execute_batch(
            "INSERT INTO connections (id, name, base_url, mcp_token_hash, created_at) VALUES (1, 'c', 'http://x', 'h', 1);
             INSERT INTO worlds (id, connection_id, created_at) VALUES (1, 1, 1);
             INSERT INTO worlds (id, connection_id, created_at) VALUES (2, 1, 1);",
        )
        .expect("seed");
        let mut shelf = Vec::new();
        let a = begin(&mut shelf, &crime(), 5);
        save(&conn, 1, &a).unwrap();
        let a = advance(&mut shelf, &crime(), 6).unwrap();
        save(&conn, 1, &a).unwrap();
        let b = begin(&mut shelf, &free("Benim Romanım"), 7);
        save(&conn, 1, &b).unwrap();
        assert_eq!(load(&conn, 1).unwrap(), shelf);
        assert!(load(&conn, 2).unwrap().is_empty());
        crate::store::delete_world(&conn, 1).unwrap();
        assert!(load(&conn, 1).unwrap().is_empty());
    }
}
