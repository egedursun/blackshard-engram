use std::collections::{BTreeMap, HashSet};

use super::label::Flaw;
use super::schema::{Kind, Problem};
use super::units::{split, Cell, Channel, Form, Piece};
use super::*;
use crate::i18n::{t_in, Lang};

fn ids(list: &[&str]) -> Vec<String> {
    list.iter().map(|s| s.to_string()).collect()
}

#[test]
fn a_blank_line_ends_a_paragraph_but_a_single_line_break_does_not() {
    let pieces = split("İlk satır\nikinci satır\n\n\r\n  Yeni paragraf  \r\n\n\n");
    assert_eq!(pieces, vec![Piece { text: "İlk satır\nikinci satır".into(), code: false }, Piece { text: "Yeni paragraf".into(), code: false }]);
    assert!(split("").is_empty() && split("\n \n\t\n").is_empty());
    assert_eq!(split("Tek mesaj").len(), 1, "a message without a blank line is one paragraph");
}

#[test]
fn a_fenced_or_indented_block_is_one_code_paragraph_even_with_blank_lines_inside() {
    let text = "Şunu yazdım:\n\n```rust\nfn main() {\n\n    println!(\"a\");\n}\n```\n\n    let x = 1;\n    let y = 2;\n\nSonra devam ettim.";
    let pieces = split(text);
    assert_eq!(pieces.len(), 4);
    assert_eq!(pieces.iter().map(|p| p.code).collect::<Vec<_>>(), [false, true, true, false]);
    assert!(pieces[1].text.contains("fn main() {\n\n    println!"), "the blank line inside the fence does not split it");
    assert!(pieces[2].text.starts_with("    let x"), "an indented block keeps its indentation");
}

#[test]
fn a_paragraph_is_known_by_the_sha_256_of_its_text() {
    let a = units::hash("Merhaba");
    assert_eq!(a.len(), 64);
    assert!(a.chars().all(|c| c.is_ascii_hexdigit()));
    assert_eq!(a, units::hash("Merhaba"));
    assert_ne!(a, units::hash("Merhaba."));
}

#[test]
fn every_one_of_the_twenty_six_forms_has_a_stable_key() {
    let mut forms = vec![Form::Own, Form::Public];
    for channel in [Channel::Chat, Channel::Long] {
        forms.extend(Cell::all().map(|c| Form::Cell(channel, c)));
    }
    assert_eq!(forms.len(), 26);
    let keys: HashSet<String> = forms.iter().map(|f| f.key()).collect();
    assert_eq!(keys.len(), 26);
    for form in &forms {
        assert_eq!(Form::parse(&form.key()), Some(*form));
    }
    assert_eq!(Form::Cell(Channel::Chat, Cell::DEFAULT).key(), "chat:esit-uzak");
    assert_eq!(Form::parse("chat:self"), None, "Kendisi and Genel kitle exist only in long writing");
    assert_eq!(Form::parse("long:esit-bilinmez"), None);
    assert_eq!(Form::parse("x"), None);
    assert_eq!(Cell::of(Some("ust"), None), Cell::DEFAULT, "a missing axis makes the whole cell Eşit–Uzak");
    assert_eq!(Cell::of(None, Some("yakin")), Cell::DEFAULT);
    assert_eq!(Cell::of(Some("kral"), Some("yakin")), Cell::DEFAULT);
    assert_eq!(Cell::of(Some("partner"), Some("hasim")), Cell { rol: "partner", yakinlik: "hasim" });
}

#[test]
fn a_turn_takes_long_writing_only_for_a_piece_and_the_piece_category_picks_the_target() {
    let cell = Cell { rol: "alt", yakinlik: "yakin" };
    assert_eq!(form_for(cell, None), Form::Cell(Channel::Chat, cell));
    assert_eq!(form_for(cell, Some(None)), Form::Cell(Channel::Long, cell));
    assert_eq!(form_for(cell, Some(Some("mektup"))), Form::Cell(Channel::Long, cell));
    assert_eq!(form_for(cell, Some(Some("mesaj"))), Form::Cell(Channel::Long, cell));
    assert_eq!(form_for(cell, Some(Some("not"))), Form::Own);
    for public in ["sosyal", "gorus", "eser", "belge"] {
        assert_eq!(form_for(cell, Some(Some(public))), Form::Public);
    }
}

#[test]
fn the_schema_matches_the_owners_file() {
    let index = schema::index();
    let questions = &index.schema.questions;
    assert_eq!(questions.len(), 139);
    let count = |k: Kind| questions.iter().filter(|q| q.kind == k).count();
    assert_eq!((count(Kind::Binary), count(Kind::Multi), count(Kind::Single)), (102, 29, 8));
    let options: Vec<&str> = questions.iter().flat_map(|q| q.options.iter().map(|o| o.id.as_str())).collect();
    assert_eq!(options.len(), 196);
    assert_eq!(options.iter().collect::<HashSet<_>>().len(), 196, "every option id is used once");
    assert_eq!(index.schema.rules.len(), 14);
    assert_eq!(index.schema.version, 2, "the owner's file");
    for q in questions {
        assert!(q.options.iter().all(|o| o.id.starts_with(&format!("{}.", q.id)) && !o.id.ends_with(".0")), "{}", q.id);
        if q.kind == Kind::Binary {
            assert_eq!(q.options.len(), 1, "{}", q.id);
        }
        for o in &q.options {
            for target in &o.closes {
                assert!(index.known(target), "{} closes unknown {target}", o.id);
                let back = questions.iter().flat_map(|x| &x.options).find(|x| &x.id == target).unwrap();
                assert!(back.closes.contains(&o.id), "{} closes {target} but not back", o.id);
            }
            for lang in Lang::ALL {
                let key = format!("ai.style.option.{}", o.id);
                assert_ne!(t_in(lang, &key), key, "{} has a block sentence in {}", o.id, lang.code());
                assert!(!o.name.get(lang).is_empty() && !q.name.get(lang).is_empty());
            }
        }
    }
}

fn reused(index: &schema::Index) -> Vec<String> {
    let questions: HashSet<&str> = index.schema.questions.iter().map(|q| q.id.as_str()).collect();
    let mut out: Vec<String> = index.schema.retired.questions.iter().filter(|id| questions.contains(id.as_str())).cloned().collect();
    out.extend(index.schema.retired.options.iter().filter(|id| index.known(id)).cloned());
    out
}

#[test]
fn a_removed_id_is_never_used_again() {
    let index = schema::index();
    let retired = &index.schema.retired;
    assert_eq!(retired.questions, ids(&["ANA-11", "CNT-05", "FNC-09", "FNC-13", "FNC-16", "FNC-19", "FNC-22", "LOG-09", "LOG-11", "TND-03"]));
    assert_eq!(retired.options, ids(&["ANA-11.1", "CNT-05.1", "FNC-09.1", "FNC-13.1", "FNC-16.1", "FNC-19.1", "FNC-22.1", "LOG-09.1", "LOG-11.1", "RDB-03.2", "TND-03.1", "VIS-01.1"]));
    assert!(reused(index).is_empty());
    let broken = schema::parse(&schema::SOURCE.replacen("\"ENI-01.1\"", "\"VIS-01.1\"", 1).replacen("\"ENI-01\"", "\"TND-03\"", 1));
    assert_eq!(reused(&broken), ids(&["TND-03", "VIS-01.1"]), "the check catches a retired id put back");
    let key = format!("ai.style.option.{}", "VIS-01.1");
    assert_eq!(t_in(Lang::Tr, &key), key, "a retired option has no block sentence");
}

#[test]
fn a_label_set_is_checked_against_the_ids_kapatir_and_single_choice() {
    let index = schema::index();
    assert_eq!(index.check(&ids(&[" TNM-03.1", "ENI-01.1", "ENI-01.1", "ENI-01.0"])), Ok(ids(&["ENI-01.1", "TNM-03.1"])), "Yok is dropped, repeats are merged and the order is the schema's");
    assert_eq!(index.check(&ids(&["ENI-99.1"])), Err(Problem::Unknown("ENI-99.1".into())));
    assert_eq!(index.check(&ids(&["VIS-01.1"])), Err(Problem::Unknown("VIS-01.1".into())), "a retired id is unknown");
    assert!(matches!(index.check(&ids(&["TNM-03.1", "TNM-03.3"])), Err(Problem::Closes(..))), "Kapatır inside one multiple choice question");
    assert!(matches!(index.check(&ids(&["SNI-01.1", "TNM-04.3"])), Err(Problem::Closes(..))), "Kapatır across questions");
    let single = index.schema.questions.iter().find(|q| q.kind == Kind::Single && q.options.len() >= 2 && q.options.iter().all(|o| o.closes.is_empty())).or_else(|| index.schema.questions.iter().find(|q| q.kind == Kind::Single && q.options.len() >= 2)).unwrap();
    let two = ids(&[&single.options[0].id, &single.options[1].id]);
    assert!(matches!(index.check(&two), Err(Problem::Single(_)) | Err(Problem::Closes(..))), "a single choice question takes at most one option");
    let free = index.schema.questions.iter().find(|q| q.kind == Kind::Single && q.options.len() >= 2 && !q.options[0].closes.contains(&q.options[1].id));
    if let Some(q) = free {
        assert_eq!(index.check(&ids(&[&q.options[0].id, &q.options[1].id])), Err(Problem::Single(q.id.clone())));
    }
    assert_eq!(index.check(&[]), Ok(Vec::new()));
}

#[test]
fn the_model_answer_is_read_per_paragraph() {
    let read = label::read("İşte cevap:\n```json\n{\"1\": [\"ENI-01.1\"], \"2\": [], \"3\": \"ENI-01.1\", \"4\": [\"X-1.1\"], \"5\": [1]}\n```", 6);
    assert_eq!(read[0], Ok(ids(&["ENI-01.1"])));
    assert_eq!(read[1], Ok(Vec::new()));
    assert_eq!(read[2], Err(Flaw::NotList));
    assert_eq!(read[3], Err(Flaw::Schema(Problem::Unknown("X-1.1".into()))));
    assert_eq!(read[4], Err(Flaw::NotList));
    assert_eq!(read[5], Err(Flaw::Missing));
    assert_eq!(label::read("etiket yok", 2), vec![Err(Flaw::NotJson), Err(Flaw::NotJson)]);
    assert_eq!(label::read("} {", 1), vec![Err(Flaw::NotJson)]);
    assert_eq!(label::read("[1]", 1), vec![Err(Flaw::NotJson)]);
}

#[test]
fn every_flaw_is_explained_to_the_model_in_its_language() {
    let flaws: BTreeMap<usize, Flaw> = [
        (1, Flaw::NotJson),
        (2, Flaw::Missing),
        (3, Flaw::NotList),
        (4, Flaw::Schema(Problem::Unknown("A-1.1".into()))),
        (5, Flaw::Schema(Problem::Closes("A-1.1".into(), "B-1.1".into()))),
        (6, Flaw::Schema(Problem::Single("C-1".into()))),
    ]
    .into_iter()
    .collect();
    for lang in Lang::ALL {
        let note = label::retry_note(lang, &flaws);
        assert!(!note.contains('{'), "{note}");
        assert!(note.contains("A-1.1") && note.contains("B-1.1") && note.contains("C-1") && note.contains("- 6:"));
    }
}

#[test]
fn diger_pieces_get_a_channel_and_a_target_and_nothing_else() {
    let read = label::read_kinds("{\"1\": {\"channel\": \"chat\", \"target\": \"recipient\"}, \"2\": {\"channel\": \"chat\", \"target\": \"self\"}, \"3\": {\"channel\": \"x\", \"target\": \"self\"}, \"4\": {\"channel\": \"long\", \"target\": \"herkes\"}, \"5\": {\"channel\": \"long\", \"target\": \"public\"}}", 6);
    assert_eq!(read, vec![Some((Channel::Chat, "recipient")), Some((Channel::Long, "self")), None, None, Some((Channel::Long, "public")), None]);
    assert_eq!(label::read_kinds("yok", 1), vec![None]);
    for lang in Lang::ALL {
        let task = label::kind_task(lang, &[("Başlık".into(), "Blog".into(), "Gövde metni".into())]);
        assert!(task.contains("Gövde metni") && task.contains("Blog") && !task.contains("{items}"));
    }
}

fn seeded(seed: u64) -> rand::rngs::StdRng {
    <rand::rngs::StdRng as rand::SeedableRng>::seed_from_u64(seed)
}

fn rates(list: &[(&str, f64)]) -> std::collections::HashMap<String, f64> {
    list.iter().map(|(id, rate)| (id.to_string(), *rate)).collect()
}

#[test]
fn every_option_is_drawn_about_as_often_as_its_rate() {
    let given = rates(&[("ENI-01.1", 0.3), ("VIS-01.2", 0.8), ("TNM-05.1", 0.2), ("TNM-05.2", 0.5), ("RDB-01.3", 0.1)]);
    let mut rng = seeded(7);
    let rolls = 4000;
    let mut seen: std::collections::HashMap<String, usize> = std::collections::HashMap::new();
    let mut no_tone = 0;
    for _ in 0..rolls {
        let drawn = block::draw(&given, &mut rng).kept;
        if !drawn.iter().any(|id| id.starts_with("TNM-05.")) {
            no_tone += 1;
        }
        for id in drawn {
            *seen.entry(id).or_insert(0) += 1;
        }
    }
    for (id, rate) in &given {
        let freq = seen.get(id).copied().unwrap_or(0) as f64 / rolls as f64;
        assert!((freq - rate).abs() < 0.03, "{id}: drawn {freq}, rate {rate}");
    }
    let none = no_tone as f64 / rolls as f64;
    assert!((none - 0.3).abs() < 0.03, "a single-choice question draws nothing with the probability left over: {none}");
    assert_eq!(block::draw(&given, &mut seeded(42)), block::draw(&given, &mut seeded(42)), "the same seed draws the same block");
}

#[test]
fn a_drawn_block_keeps_one_option_per_single_choice_question_honours_kapatir_and_never_holds_a_yok() {
    let index = schema::index();
    let everything: std::collections::HashMap<String, f64> = index.schema.questions.iter().flat_map(|q| q.listed.iter().map(|o| (o.id.clone(), 0.6))).collect();
    assert!(everything.contains_key("ENI-01.0"));
    let mut rng = seeded(11);
    for _ in 0..300 {
        let drawn = block::draw(&everything, &mut rng).kept;
        assert!(!drawn.is_empty());
        assert!(drawn.iter().all(|id| !schema::none(id)), "{drawn:?}");
        assert_eq!(index.check(&drawn), Ok(drawn.clone()), "every block passes the labelling rules");
        for q in &index.schema.questions {
            if q.kind != Kind::Multi {
                assert!(q.options.iter().filter(|o| drawn.contains(&o.id)).count() <= 1, "{}", q.id);
            }
        }
        for a in &drawn {
            for b in &drawn {
                assert!(!index.shuts(a, b), "{a} closes {b}");
            }
        }
    }
    let both = rates(&[("TNM-03.1", 1.0), ("TNM-03.3", 1.0)]);
    let mut warm = 0;
    for _ in 0..400 {
        let drawn = block::draw(&both, &mut rng).kept;
        assert_eq!(drawn.len(), 1, "an option closed by one already kept is dropped");
        if drawn[0] == "TNM-03.1" {
            warm += 1;
        }
    }
    assert!((150..250).contains(&warm), "the drawn options are kept in random order: {warm}");
    assert!(index.shuts("TNM-03.3", "TNM-03.1") && index.shuts("TNM-03.1", "TNM-03.3") && !index.shuts("ENI-01.1", "TNM-03.1"));
}

#[test]
fn a_drawn_line_is_the_owners_sentence_with_a_capital_first_letter() {
    assert_eq!(block::capital(Lang::Tr, "isimler ağır basar."), "İsimler ağır basar.");
    assert_eq!(block::capital(Lang::Tr, "ılık bir ton."), "Ilık bir ton.");
    assert_eq!(block::capital(Lang::Tr, "çok yalın."), "Çok yalın.");
    assert_eq!(block::capital(Lang::En, "in short."), "In short.");
    assert_eq!(block::capital(Lang::En, "the tone is warm."), "The tone is warm.");
    assert_eq!(block::capital(Lang::Tr, ""), "");
}

#[test]
fn a_seeded_roll_renders_the_exact_block_in_both_languages() {
    let given = rates(&[("TNM-03.1", 1.0), ("ENI-01.1", 1.0), ("VIS-01.2", 0.0)]);
    let drawn = block::draw(&given, &mut seeded(3)).kept;
    assert_eq!(drawn, ids(&["ENI-01.1", "TNM-03.1"]), "schema order");
    let render = |lang: Lang, example: &str| {
        let lines: Vec<String> = drawn.iter().map(|id| block::capital(lang, &t_in(lang, &format!("ai.style.option.{id}")))).collect();
        block::render(lang, &lines, Some(example))
    };
    assert_eq!(render(Lang::Tr, "Merhaba."), "\n\nÜslubun:\n- Varsayımsal bir durum kurulur.\n- Ton sıcaktır.\n\nKişinin daha önce yazdığı bir paragraf (yalnızca üslubu göstermek için; içeriğini, adlarını ya da cümlelerini kullanma):\nMerhaba.");
    assert_eq!(render(Lang::En, "Hi."), "\n\nYour style:\n- A hypothetical situation is posed.\n- The tone is warm.\n\nA paragraph the person wrote before (only to show the style; do not use its content, names or sentences):\nHi.");
    for lang in Lang::ALL {
        assert!(!render(lang, "x").contains('%'), "no percentages in the block");
    }
}

#[test]
fn a_binary_option_rolled_out_is_missed_and_only_binary_options_ever_are() {
    let given = rates(&[("ENI-01.1", 0.3), ("VIS-01.2", 0.6), ("PNC-09.1", 1.0), ("TNM-03.1", 0.4), ("TNM-05.2", 0.5)]);
    let binary = ["ENI-01.1", "VIS-01.2", "PNC-09.1"];
    let mut rng = seeded(21);
    let rolls = 4000;
    let mut missed: std::collections::HashMap<String, usize> = std::collections::HashMap::new();
    for _ in 0..rolls {
        let drawn = block::draw(&given, &mut rng);
        assert!(drawn.missed.iter().all(|id| binary.contains(&id.as_str())), "only Var/Yok options get a negative: {drawn:?}");
        assert!(drawn.missed.iter().all(|id| !drawn.kept.contains(id)), "never both: {drawn:?}");
        for id in binary {
            assert!(drawn.kept.iter().any(|k| k == id) != drawn.missed.iter().any(|m| m == id), "{id} is either in or out: {drawn:?}");
        }
        let order: Vec<usize> = drawn.missed.iter().map(|id| binary.iter().position(|b| b == id).unwrap()).collect();
        assert!(order.windows(2).all(|w| w[0] < w[1]), "schema order");
        for id in drawn.missed {
            *missed.entry(id).or_insert(0) += 1;
        }
    }
    for (id, rate) in [("ENI-01.1", 0.3), ("VIS-01.2", 0.6)] {
        let freq = missed.get(id).copied().unwrap_or(0) as f64 / rolls as f64;
        assert!((freq - (1.0 - rate)).abs() < 0.03, "{id}: missed {freq}");
    }
    assert_eq!(missed.get("PNC-09.1"), None, "a rate of 1 is never rolled out");
    assert_eq!(block::draw(&rates(&[("VIS-01.1", 0.0)]), &mut rng), block::Draw::default(), "an option outside the schema is neither drawn nor negated");
}

#[test]
fn a_seeded_roll_with_negatives_renders_the_exact_block_in_both_languages() {
    let given = rates(&[("TNM-03.1", 0.0), ("ENI-01.1", 1.0), ("PNC-09.1", 0.0), ("VIS-01.2", 0.0)]);
    let drawn = block::draw(&given, &mut seeded(9));
    assert_eq!(drawn, block::Draw { kept: ids(&["ENI-01.1"]), missed: ids(&["VIS-01.2", "PNC-09.1"]) }, "a multiple-choice option rolled out leaves no trace");
    let fixture = |lang: Lang| {
        move |id: &str| match (lang, id) {
            (Lang::Tr, "VIS-01.2") => Some("paragrafın ardından ayırıcı çizgi gelmez.".to_string()),
            (Lang::Tr, "PNC-09.1") => Some("noktalı virgül kullanılmaz.".to_string()),
            (Lang::En, "VIS-01.2") => Some("no horizontal rule follows the paragraph.".to_string()),
            (Lang::En, "PNC-09.1") => Some("no semicolons are used.".to_string()),
            _ => None,
        }
    };
    let tr = block::render(Lang::Tr, &block::compose(Lang::Tr, &drawn, fixture(Lang::Tr)), Some("Merhaba."));
    assert_eq!(tr, "\n\nÜslubun:\n- Varsayımsal bir durum kurulur.\n- Paragrafın ardından ayırıcı çizgi gelmez.\n- Noktalı virgül kullanılmaz.\n\nKişinin daha önce yazdığı bir paragraf (yalnızca üslubu göstermek için; içeriğini, adlarını ya da cümlelerini kullanma):\nMerhaba.");
    let en = block::render(Lang::En, &block::compose(Lang::En, &drawn, fixture(Lang::En)), Some("Hi."));
    assert_eq!(en, "\n\nYour style:\n- A hypothetical situation is posed.\n- No horizontal rule follows the paragraph.\n- No semicolons are used.\n\nA paragraph the person wrote before (only to show the style; do not use its content, names or sentences):\nHi.");
    let without = block::compose(Lang::Tr, &drawn, |_| None);
    assert_eq!(without, vec!["Varsayımsal bir durum kurulur.".to_string()], "an option with no negative sentence adds no line");
    assert_eq!(block::negative(Lang::Tr, "TNM-03.1"), None, "a multiple-choice option has no negative sentence");
}

#[test]
fn every_yes_no_option_and_no_other_has_a_negative_sentence_in_both_languages() {
    let index = schema::index();
    let mut binary = 0;
    for q in &index.schema.questions {
        for o in &q.listed {
            for lang in Lang::ALL {
                let found = block::negative(lang, &o.id);
                let expected = q.kind == Kind::Binary && !schema::none(&o.id);
                assert_eq!(found.is_some(), expected, "{} in {}", o.id, lang.code());
                assert!(found.is_none_or(|text| !text.trim().is_empty() && text.ends_with('.')), "{}", o.id);
            }
            binary += usize::from(q.kind == Kind::Binary && !schema::none(&o.id));
        }
    }
    assert_eq!(binary, 102);
    assert_eq!(block::negative(Lang::Tr, "PNC-09.1").as_deref(), Some("Noktalı virgül kullanılmaz."));
    assert_eq!(block::negative(Lang::En, "PNC-09.1").as_deref(), Some("No semicolons are used."));
    assert_eq!(block::negative(Lang::Tr, "VIS-01.1"), None, "a retired option has none");
}

#[test]
fn the_block_names_no_cell_and_carries_the_example_note() {
    for lang in Lang::ALL {
        assert_eq!(block::render(lang, &[], None), "", "no lines and no example: no block");
        let only = block::render(lang, &["L1".into()], None);
        assert!(only.starts_with("\n\n") && only.contains("L1"));
        let full = block::render(lang, &["L1".into(), "L2".into()], Some("Örnek metin"));
        assert_eq!(full, format!("\n\n{}\n- L1\n- L2\n\n{}\nÖrnek metin", t_in(lang, "ai.style.block.header"), t_in(lang, "ai.style.block.example")));
        assert!(!full.contains('«') && !full.contains('<'), "nothing but the owner's texts");
        for word in ["Hasım", "hasim", "Alt", "partner", "esit-uzak", "Eşit", "Kendisi", "Genel kitle", "Partner"] {
            assert!(!full.contains(word), "{word} in {full}");
        }
    }
    assert_eq!(block::render(Lang::Tr, &["Ton sıcaktır.".into()], Some("Merhaba.")), "\n\nÜslubun:\n- Ton sıcaktır.\n\nKişinin daha önce yazdığı bir paragraf (yalnızca üslubu göstermek için; içeriğini, adlarını ya da cümlelerini kullanma):\nMerhaba.");
    assert_eq!(block::render(Lang::En, &[], Some("Hi.")), "\n\nYour style:\n\nA paragraph the person wrote before (only to show the style; do not use its content, names or sentences):\nHi.");
}

#[test]
fn an_example_shows_only_when_every_line_of_it_is_in_a_visible_chunk() {
    let chunks = vec!["[10:02] Ben: Tamam,   geliyorum.\n[10:03] Cem: İyi.".to_string(), "Başka bir parça".into()];
    assert!(block::shows(&chunks, "Tamam, geliyorum."));
    assert!(!block::shows(&chunks, "Tamam, geliyorum.\nYarın görüşürüz."));
    assert!(!block::shows(&[], "x"));
    assert!(block::shows(&[], ""), "nothing to show is trivially shown");
}

#[test]
fn the_labelling_prompt_holds_every_rule_and_question_in_the_app_language_and_never_changes_between_calls() {
    for lang in Lang::ALL {
        let system = label::system(lang);
        assert_eq!(system, label::system(lang), "a stable prefix");
        assert!(!system.contains("{title}") && !system.contains("{questions}") && !system.contains("{rules}"));
        let index = schema::index();
        assert!(index.schema.rules.iter().all(|r| system.contains(r.get(lang))));
        assert!(index.schema.questions.iter().all(|q| system.contains(&format!("`{}`", q.id)) && system.contains(&format!("`{}.0`", q.id))));
        assert!(system.contains("TNM-03.3") && system.contains(index.schema.types[&Kind::Multi].get(lang)));
        assert!(!system.contains("ton sıcaktır"), "block sentences never reach the labelling model");
    }
    assert!(label::system(Lang::Tr).contains("## Şema") && label::system(Lang::En).contains("## Schema"));
}

#[test]
fn the_labelling_task_numbers_the_paragraphs_and_marks_the_context() {
    let unit = |text: &str, before: &str| units::Unit { record_key: "memory:x".into(), ord: 0, hash: units::hash(text), text: text.into(), before: before.into(), after: String::new(), form: Some(Form::Own) };
    let a = unit("Birinci paragraf", "");
    let b = unit("İkinci paragraf", "Önceki paragraf");
    for lang in Lang::ALL {
        let task = label::task(lang, &[&a, &b]);
        assert!(task.contains("Birinci paragraf") && task.contains("İkinci paragraf") && task.contains("Önceki paragraf"));
        assert!(task.contains("\"1\": [\"…\"], \"2\": [\"…\"]"));
        assert!(task.contains(&t_in(lang, "ai.style.label.no_context")));
        assert!(!task.contains("{count}") && !task.contains("{items}"), "{task}");
    }
}

#[test]
fn the_hidden_note_ends_with_the_style_block_after_the_crumbs() {
    let note = crate::chat::hidden_note("KIRINTILAR\n\n", "\nIC-DURUM", "\n\nUSLUP");
    let crumbs = note.find("KIRINTILAR").unwrap();
    let inner = note.find("IC-DURUM").unwrap();
    let style = note.find("USLUP").unwrap();
    assert!(crumbs < inner && inner < style && note.ends_with("USLUP"), "{note}");
    assert!(note.contains(&crate::chat::turn_reminder().chars().take(12).collect::<String>()));
}

#[test]
fn the_association_note_says_its_crumbs_are_for_content_not_style() {
    assert!(t_in(Lang::Tr, "ai.chat.association").contains("Bu kırıntılarda başkalarının sözleri ve senin sonradan yazdıkların da olabilir; içerik içindir, üslubun için değil."));
    assert!(t_in(Lang::En, "ai.chat.association").contains("These fragments may include other people's words and things you wrote later; they are for content, not for your style."));
}

#[test]
fn engrave_chooses_rol_and_yakinlik_from_the_relationship_not_the_style() {
    assert!(t_in(Lang::Tr, "ai.engrave.sort.task").contains("Rolü ve yakınlığı ilişki bilgisinden seç (İlişki alanı, kart, aktarılanlar), mesajların üslubundan değil."));
    assert!(t_in(Lang::En, "ai.engrave.sort.task").contains("Choose the role and closeness from what is known about the relationship (the Relation field, the card, what has been told), not from the style of the messages."));
}

mod integration {
    use std::sync::Arc;

    use rusqlite::{params, Connection};

    use super::*;
    use crate::agent::{set_session_speaker, speaker_key, Caller};
    use crate::user_data::UserData;

    pub fn person(conn: &Connection, name: &str, rol: Option<&str>, yakinlik: Option<&str>) -> String {
        let input = crate::people::PersonInput { name: name.into(), rol: rol.map(str::to_string), yakinlik: yakinlik.map(str::to_string), ..Default::default() };
        crate::people::create(conn, &input, "manual", 1).unwrap()
    }

    pub fn writing(conn: &Connection, category: &str, body: &str, source_kind: Option<&str>) -> String {
        let input = crate::writing::WritingInput { category: category.into(), title: None, platform: None, written_on: None, body: body.into(), source_name: None, source_kind: source_kind.map(str::to_string), source_format: None, links: Vec::new() };
        let clean = crate::writing::clean(input, None).unwrap();
        let id = crate::commands::common::new_id();
        crate::writing::insert(conn, &id, &clean, 1).unwrap();
        id
    }

    pub fn memory(conn: &Connection, text: &str) -> String {
        let id = crate::commands::common::new_id();
        let when = crate::memory::resolve("2015", Some("1980-01-01")).unwrap();
        crate::memory::set_manual_text(conn, crate::memory::Book::Memories, &id, &when, text, 3, 1).unwrap();
        id
    }

    pub fn experience(conn: &Connection, speakers: &[(&str, Option<&str>, bool)], lines: &[(&str, &str)]) -> String {
        let id = crate::commands::common::new_id();
        conn.execute("INSERT INTO experiences (id, occurred_on, source, status, word_count, created_at, updated_at) VALUES (?1, '2020-01-02', 'text', 'ready', 10, 1, 1)", params![id]).unwrap();
        for (speaker, person, own) in speakers {
            conn.execute("INSERT INTO experience_speakers (experience_id, speaker, person_id, is_self) VALUES (?1, ?2, ?3, ?4)", params![id, speaker, person, *own as i64]).unwrap();
        }
        for (seq, (speaker, text)) in lines.iter().enumerate() {
            conn.execute("INSERT INTO experience_segments (experience_id, seq, speaker, text) VALUES (?1, ?2, ?3, ?4)", params![id, seq as i64, speaker, text]).unwrap();
        }
        id
    }

    pub fn forms(conn: &Connection) -> BTreeMap<String, Vec<(i64, Option<String>, String)>> {
        let mut out: BTreeMap<String, Vec<(i64, Option<String>, String)>> = BTreeMap::new();
        for unit in units::collect(conn).unwrap() {
            out.entry(unit.record_key.clone()).or_default().push((unit.ord, unit.form.map(Form::key), unit.text));
        }
        out
    }

    pub fn label_all(conn: &Connection, options: &[&str]) {
        for unit in store::sync(conn, 5).unwrap() {
            store::label(conn, &unit, Some(&ids(options)), "test/model", 5).unwrap();
        }
        store::rebuild(conn).unwrap();
    }

    fn data() -> crate::testing::TempData {
        crate::testing::temp_data("style")
    }

    #[test]
    fn every_type_lands_in_its_form_and_nothing_after_the_snapshot_is_read() {
        let data = data();
        let conn = data.conn().unwrap();
        crate::db::set_manual_text(&conn, "C01-001", "Cevabım.\n\nİkinci paragraf.", 3, 1).unwrap();
        let memory = memory(&conn, "Bir anı.");
        let note = writing(&conn, "not", "Kendime not.", None);
        let essay = writing(&conn, "gorus", "Bir görüş.\n\n```\nkod\n```\n\n    girintili kod\n\nSon söz.", None);
        let program = writing(&conn, "belge", "fn main() {}", Some("code"));
        let message = writing(&conn, "mesaj", "Selam!", None);
        let letter = writing(&conn, "mektup", "Sevgili dostum,\n\nNasılsın?", None);
        let other = writing(&conn, "diger", "Bir şey.", None);
        let mom = person(&conn, "Fatma", Some("ust"), Some("yakin"));
        let boss = person(&conn, "Kemal", Some("ust"), Some("uzak"));
        let friend = person(&conn, "Cem", Some("esit"), None);
        conn.execute("INSERT INTO post_writings (id, category, body, source, actor, created_at, updated_at) VALUES (?1, 'not', 'Sonradan yazılan not.', 'chat', 'clone', 1, 1)", params![crate::commands::common::new_id()]).unwrap();
        conn.execute("INSERT INTO post_memories (id, date_spec, date_from, date_to, body, source, actor, created_at, updated_at) VALUES (?1, '2026', '2026-01-01', '2026-12-31', 'Sonra anı.', 'chat', 'clone', 1, 1)", params![crate::commands::common::new_id()]).unwrap();
        conn.execute("INSERT INTO anecdotes (id, date_spec, date_from, date_to, raw_text, created_at, updated_at) VALUES (?1, '2015', '2015-01-01', '2015-12-31', 'Başkasının anlattığı.', 1, 1)", params![crate::commands::common::new_id()]).unwrap();
        let talk = experience(&conn, &[("S1", None, true), ("S2", Some(&mom), false)], &[("S2", "Nasılsın?"), ("S1", "İyiyim."), ("S1", "Sen?"), ("S2", "Ben de."), ("S1", "Güzel.")]);
        let mixed = experience(&conn, &[("S1", None, true), ("S2", Some(&mom), false), ("S3", Some(&boss), false)], &[("S1", "Herkese merhaba.")]);
        let alone = experience(&conn, &[("S1", None, true)], &[("S1", "Kendi kendime.")]);

        let found = forms(&conn);
        let form = |key: &str| found[key].iter().map(|(_, f, _)| f.clone()).collect::<Vec<_>>();
        let own = Some("long:self".to_string());
        assert_eq!(form("answer:C01-001"), vec![own.clone(), own.clone()]);
        assert_eq!(form(&format!("memory:{memory}")), vec![own.clone()]);
        assert_eq!(form(&format!("writing:{note}")), vec![own.clone()]);
        assert_eq!(found[&format!("writing:{essay}")].iter().map(|(o, f, t)| (*o, f.clone(), t.clone())).collect::<Vec<_>>(), vec![(0, Some("long:public".into()), "Bir görüş.".into()), (3, Some("long:public".into()), "Son söz.".into())], "code paragraphs stay out of public writing");
        assert!(!found.contains_key(&format!("writing:{program}")), "a code file is not prose");
        assert_eq!(form(&format!("writing:{message}")), vec![Some("chat:esit-uzak".into())], "a message without recipients is Eşit–Uzak");
        assert_eq!(form(&format!("writing:{letter}")), vec![Some("long:esit-uzak".into()); 2]);
        assert_eq!(form(&format!("writing:{other}")), vec![None], "Diğer waits for Engrave");
        let turns = &found[&format!("experience:{talk}")];
        assert_eq!(turns.iter().map(|(o, f, t)| (*o, f.clone(), t.clone())).collect::<Vec<_>>(), vec![(1, Some("chat:ust-yakin".into()), "İyiyim.\nSen?".into()), (3, Some("chat:ust-yakin".into()), "Güzel.".into())], "consecutive own lines are one turn and the other person decides the cell");
        assert_eq!(form(&format!("experience:{mixed}")), vec![None], "people in different cells: no form");
        assert_eq!(form(&format!("experience:{alone}")), vec![Some("chat:esit-uzak".into())]);
        assert_eq!(found.len(), 10, "nothing from post tables or anecdotes");

        crate::writing::set_recipients(&conn, &message, std::slice::from_ref(&mom)).unwrap();
        crate::writing::set_recipients(&conn, &letter, &[mom.clone(), boss.clone()]).unwrap();
        crate::writing::set_style(&conn, &other, Some("chat"), Some("recipient"), "owner").unwrap();
        crate::writing::set_recipients(&conn, &other, &[friend.clone(), "f".repeat(32)]).unwrap();
        let found = forms(&conn);
        let form = |key: &str| found[key].iter().map(|(_, f, _)| f.clone()).collect::<Vec<_>>();
        assert_eq!(form(&format!("writing:{message}")), vec![Some("chat:ust-yakin".into())]);
        assert_eq!(form(&format!("writing:{letter}")), vec![None; 2], "recipients in different cells: no form");
        assert_eq!(form(&format!("writing:{other}")), vec![Some("chat:esit-uzak".into())], "a friend without closeness is Eşit–Uzak");
        assert_eq!(crate::writing::recipients(&conn, &other).unwrap().iter().map(|p| p.id.clone()).collect::<Vec<_>>(), vec![friend.clone()], "an unknown person is dropped");
        crate::writing::set_style(&conn, &other, Some("chat"), Some("self"), "owner").unwrap();
        assert_eq!(forms(&conn)[&format!("writing:{other}")][0].1.as_deref(), Some("long:self"), "Kendisi is long writing only");
        let row = crate::writing::get(&conn, &other).unwrap().unwrap();
        assert_eq!((row.style_channel.as_deref(), row.style_target.as_deref(), row.style_by.as_deref()), (Some("long"), Some("self"), Some("owner")));
        crate::writing::set_style(&conn, &other, None, Some("public"), "owner").unwrap();
        assert_eq!(forms(&conn)[&format!("writing:{other}")][0].1.as_deref(), Some("long:public"));
        crate::writing::set_style(&conn, &other, None, None, "owner").unwrap();
        assert_eq!(crate::writing::get(&conn, &other).unwrap().unwrap().style_by, None, "clearing hands the choice back to Engrave");
        assert!(crate::writing::set_style(&conn, &other, Some("mektup"), None, "owner").is_err());
        assert!(crate::writing::set_style(&conn, &"0".repeat(32), Some("chat"), None, "owner").is_err());
        assert!(crate::writing::set_recipients(&conn, &"0".repeat(32), &[]).is_err());
        crate::people::delete(&conn, &mom).unwrap();
        assert!(crate::writing::recipients(&conn, &message).unwrap().is_empty(), "a deleted person leaves the recipients");
    }

    #[test]
    fn the_owners_record_after_the_snapshot_moves_a_person_and_the_speakers_own_record_moves_only_their_turns() {
        let data = data();
        let conn = data.conn().unwrap();
        let ayse = person(&conn, "Ayşe Kaya", Some("esit"), Some("yakin"));
        let session = crate::chat::store::create_session(&conn, "Sohbet", 1).unwrap().id;
        assert_eq!(cell_of(&conn, &Caller::Chat(session.clone())).unwrap(), Cell::DEFAULT, "an anonymous speaker is Eşit–Uzak");
        set_session_speaker(&conn, &session, Some("Ayşe"), false, 2).unwrap();
        assert_eq!(cell_of(&conn, &Caller::Chat(session.clone())).unwrap(), Cell { rol: "esit", yakinlik: "yakin" });
        let origin = |speaker: Option<&str>| crate::post::Origin { session: None, message_seq: None, speaker: speaker.map(str::to_string), speaker_key: speaker.map(speaker_key), source: "chat", actor: "clone".into() };
        crate::post::save_person(&conn, &origin(None), &crate::post::PersonInput { person_id: Some(ayse.clone()), rol: Some("partner".into()), ..Default::default() }, 3).unwrap();
        assert_eq!(cell_of(&conn, &Caller::Chat(session.clone())).unwrap(), Cell { rol: "partner", yakinlik: "yakin" }, "the owner's later record wins over the engram");
        let mut people = units::People::new(&conn);
        assert_eq!(people.cell(Some(&ayse)).unwrap(), Cell { rol: "partner", yakinlik: "yakin" }, "labelled paragraphs follow the owner's view too");
        crate::post::save_person(&conn, &origin(Some("Ayşe")), &crate::post::PersonInput { person_id: Some(ayse.clone()), yakinlik: Some("hasim".into()), ..Default::default() }, 4).unwrap();
        assert_eq!(cell_of(&conn, &Caller::Chat(session.clone())).unwrap(), Cell { rol: "partner", yakinlik: "hasim" }, "the speaker's own later record wins in their turns");
        assert_eq!(units::People::new(&conn).cell(Some(&ayse)).unwrap(), Cell { rol: "partner", yakinlik: "yakin" }, "but never moves the owner's paragraphs");
        assert_eq!(units::People::new(&conn).cell(Some(&"9".repeat(32))).unwrap(), Cell::DEFAULT, "a missing person is Eşit–Uzak");
    }

    #[test]
    fn only_new_or_changed_paragraphs_wait_for_labels_and_a_deleted_record_takes_its_labels_along() {
        let data = data();
        let conn = data.conn().unwrap();
        let first = memory(&conn, "Bir.\n\nİki.\n\nÜç.");
        let pending = store::sync(&conn, 1).unwrap();
        assert_eq!(pending.len(), 3);
        assert_eq!(store::progress(&conn, 1).unwrap(), store::Progress { labelled: 0, total: 3, skipped: 0, pending: 3, calls: 1, needed: 3, sampled: 0, forms: 1 });
        store::label(&conn, &pending[0], Some(&ids(&["ENI-01.1"])), "m", 2).unwrap();
        store::label(&conn, &pending[1], None, "m", 2).unwrap();
        assert_eq!(store::progress(&conn, 2).unwrap(), store::Progress { labelled: 1, total: 3, skipped: 1, pending: 1, calls: 1, needed: 2, sampled: 0, forms: 1 }, "a skipped paragraph is not asked again");
        crate::memory::set_edit(&conn, crate::memory::Book::Memories, &first, "Bir.\n\nİki değişti.\n\nÜç.\n\nDört.", 3).unwrap();
        let again: Vec<String> = store::sync(&conn, 3).unwrap().into_iter().map(|u| u.text).collect();
        assert_eq!(again, ids(&["İki değişti.", "Üç.", "Dört."]), "the changed paragraph loses its skip and the new one waits");
        let copy = memory(&conn, "Bir.");
        let after = store::sync(&conn, 4).unwrap();
        assert!(after.iter().all(|u| u.record_key != format!("memory:{copy}")), "the same text elsewhere reuses its label");
        let labels: i64 = conn.query_row("SELECT count(*) FROM style_labels WHERE options IS NOT NULL", [], |r| r.get(0)).unwrap();
        assert_eq!(labels, 2);
        crate::memory::delete(&conn, crate::memory::Book::Memories, &first).unwrap();
        store::ensure(&conn, 5).unwrap();
        let left: Vec<String> = conn.prepare("SELECT record_key FROM style_labels").unwrap().query_map([], |r| r.get(0)).unwrap().map(Result::unwrap).collect();
        assert_eq!(left, vec![format!("memory:{copy}")], "a deleted record drops its labels");
    }

    #[test]
    fn a_new_schema_version_relabels_every_paragraph_but_keeps_the_old_rates_until_then() {
        let data = data();
        let conn = data.conn().unwrap();
        memory(&conn, "A.\n\nB.\n\nC.");
        label_all(&conn, &["ENI-01.1"]);
        conn.execute("UPDATE style_labels SET schema_version = schema_version - 1, options = '[\"ENI-01.1\",\"VIS-01.1\",\"FNC-09.1\"]'", []).unwrap();
        store::rebuild(&conn).unwrap();
        assert_eq!(store::profile(&conn, "long:self").unwrap(), vec![("ENI-01.1".into(), 3, 3)], "options the current schema no longer has are never counted");
        assert_eq!(block::lines(&conn, Form::Own, Lang::Tr, &mut seeded(2)).unwrap().unwrap(), vec!["Varsayımsal bir durum kurulur.".to_string()]);
        crate::db::set_setting(&conn, "style.state", "{}").unwrap();
        let progress = store::progress(&conn, 9).unwrap();
        assert_eq!((progress.labelled, progress.pending, progress.calls), (0, 3, 1), "labels of an older schema are asked again");
        assert_eq!(store::profile(&conn, "long:self").unwrap(), vec![("ENI-01.1".into(), 3, 3)], "and still count until they are");
        let pending = store::sync(&conn, 10).unwrap();
        assert_eq!(pending.len(), 3);
        store::label(&conn, &pending[0], Some(&[]), "m", 11).unwrap();
        store::rebuild(&conn).unwrap();
        assert_eq!(store::profile(&conn, "long:self").unwrap(), vec![("ENI-01.1".into(), 2, 3)]);
    }

    #[test]
    fn the_profile_counts_k_and_n_per_form_and_only_habits_reach_the_block() {
        let data = data();
        let conn = data.conn().unwrap();
        memory(&conn, "A.\n\nB.\n\nC.\n\nD.");
        let pending = store::sync(&conn, 1).unwrap();
        let sets: [&[&str]; 4] = [&["ENI-01.1", "TNM-03.1"], &["ENI-01.1", "TNM-03.1"], &["ENI-01.1", "TNM-03.1", "VIS-01.2"], &["ENI-01.1", "VIS-01.2"]];
        for (unit, set) in pending.iter().zip(sets) {
            store::label(&conn, unit, Some(&ids(set)), "m", 2).unwrap();
        }
        conn.execute("UPDATE style_labels SET options = '[\"ENI-01.1\",\"ENI-01.1\",\"RETIRED.9\"]' WHERE ord = 3", []).unwrap();
        store::rebuild(&conn).unwrap();
        let rows: Vec<(String, i64, i64, f64)> = conn.prepare("SELECT option, k, n, rate FROM style_profiles WHERE form = 'long:self' ORDER BY option").unwrap().query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))).unwrap().map(Result::unwrap).collect();
        assert_eq!(rows, vec![("ENI-01.1".into(), 4, 4, 1.0), ("TNM-03.1".into(), 3, 4, 0.75), ("VIS-01.2".into(), 1, 4, 0.25)], "a repeat counts once and an unknown id not at all");
        let always = "Varsayımsal bir durum kurulur.".to_string();
        let warm = "Ton sıcaktır.".to_string();
        let mut with_warm = 0;
        for seed in 0..200 {
            let lines = block::lines(&conn, Form::Own, Lang::Tr, &mut super::seeded(seed)).unwrap().unwrap();
            assert!(lines == vec![always.clone()] || lines == vec![always.clone(), warm.clone()], "k < 3 stays out, a rate of 1 always comes in and the schema order holds: {lines:?}");
            with_warm += usize::from(lines.len() == 2);
        }
        assert!((125..175).contains(&with_warm), "3 of 4 paragraphs: {with_warm} of 200");
        assert_eq!(block::lines(&conn, Form::Public, Lang::Tr, &mut super::seeded(1)).unwrap(), None, "a form under 3 paragraphs has no block at all");
        let overview = overview(&conn, 3).unwrap();
        assert_eq!(overview.own, FormCount { paragraphs: 4, sends: true, units: 4, needed: 4, sampled: false });
        assert_eq!(overview.public, FormCount { paragraphs: 0, sends: false, units: 0, needed: 0, sampled: false });
    }

    #[test]
    fn a_rare_habit_still_comes_in_now_and_then() {
        let data = data();
        let conn = data.conn().unwrap();
        let text = (0..41).map(|i| format!("Paragraf {i}.")).collect::<Vec<_>>().join("\n\n");
        memory(&conn, &text);
        let pending = store::sync(&conn, 1).unwrap();
        for (i, unit) in pending.iter().enumerate() {
            let set: &[&str] = if i < 3 { &["ENI-01.1"] } else { &[] };
            store::label(&conn, unit, Some(&ids(set)), "m", 2).unwrap();
        }
        store::rebuild(&conn).unwrap();
        let mut rng = super::seeded(5);
        let rolls = 3000;
        let positive = "A hypothetical situation is posed.".to_string();
        let negative = block::negative(Lang::En, "ENI-01.1").unwrap();
        let mut shown = 0;
        for _ in 0..rolls {
            let lines = block::lines(&conn, Form::Own, Lang::En, &mut rng).unwrap().unwrap();
            assert!(lines == vec![positive.clone()] || lines == vec![negative.clone()], "a yes/no habit is either in or written as its negative: {lines:?}");
            shown += usize::from(lines[0] == positive);
        }
        let freq = shown as f64 / rolls as f64;
        assert!((freq - 3.0 / 41.0).abs() < 0.02, "3 of 41 paragraphs: {freq}");
        let empty = block::lines(&conn, Form::Own, Lang::En, &mut super::seeded(0)).unwrap();
        assert!(empty.is_some(), "a form with enough paragraphs keeps its block even when no line is drawn");
    }

    #[test]
    fn rol_yakinlik_and_recipients_move_the_counts_at_once_without_engrave() {
        let data = data();
        let conn = data.conn().unwrap();
        let cem = person(&conn, "Cem", None, None);
        let mesaj = writing(&conn, "mesaj", "Bir.\n\nİki.\n\nÜç.", None);
        label_all(&conn, &["ENI-01.1"]);
        let cell = |o: &Overview, rol: &str, yakinlik: &str| o.cells.iter().find(|c| c.rol == rol && c.yakinlik == yakinlik).cloned().unwrap();
        let before = overview(&conn, 2).unwrap();
        assert_eq!(before.cells.len(), 12);
        assert_eq!(cell(&before, "esit", "uzak").chat, FormCount { paragraphs: 3, sends: true, units: 3, needed: 3, sampled: false });
        assert_eq!(cell(&before, "esit", "uzak").people, 1, "a person with empty axes counts as Eşit–Uzak");
        crate::writing::set_recipients(&conn, &mesaj, std::slice::from_ref(&cem)).unwrap();
        let input = crate::people::PersonInput { name: "Cem".into(), rol: Some("alt".into()), yakinlik: Some("yakin".into()), ..Default::default() };
        crate::people::update(&conn, &cem, &input, 3).unwrap();
        let after = overview(&conn, 3).unwrap();
        assert_eq!(cell(&after, "esit", "uzak").chat.paragraphs, 0);
        assert_eq!(cell(&after, "alt", "yakin").chat, FormCount { paragraphs: 3, sends: true, units: 3, needed: 3, sampled: false });
        assert_eq!((cell(&after, "alt", "yakin").people, cell(&after, "esit", "uzak").people), (1, 0));
        assert_eq!(cell(&after, "alt", "yakin").long, FormCount { paragraphs: 0, sends: false, units: 0, needed: 0, sampled: false });
        let rate: i64 = conn.query_row("SELECT k FROM style_profiles WHERE form = 'chat:alt-yakin' AND option = 'ENI-01.1'", [], |r| r.get(0)).unwrap();
        assert_eq!(rate, 3, "the profile moved with the person, the labels stayed");
        let serialized = serde_json::to_value(&after).unwrap();
        assert!(serialized.get("self").is_some() && serialized.get("public").is_some() && serialized["cells"][0]["chat"]["sends"].is_boolean());
    }

    fn example_setup(data: &UserData) -> (String, String) {
        let conn = data.conn().unwrap();
        let open = memory(&conn, "Açık bir.\n\nAçık iki.");
        let shut = memory(&conn, "Gizli bir.\n\nGizli iki.");
        label_all(&conn, &["ENI-01.1"]);
        (format!("memory:{open}"), format!("memory:{shut}"))
    }

    #[test]
    fn the_example_comes_only_from_what_the_caller_could_find_and_is_read_fresh() {
        let data = data();
        let (open, shut) = example_setup(&data);
        let rt = tokio::runtime::Builder::new_current_thread().build().unwrap();
        let candidates = || block::candidates(&data.conn().unwrap(), Form::Own, &mut rand::rng()).unwrap();
        assert_eq!(candidates().len(), 4);
        let all = rt.block_on(block::Sight::All.pick(&data, candidates())).unwrap();
        assert!(all.starts_with("Açık") || all.starts_with("Gizli"));
        assert_eq!(rt.block_on(block::Sight::Nothing.pick(&data, candidates())), None, "no search: no example");
        let only_open: BTreeMap<String, Vec<String>> = [(open.clone(), vec!["Açık bir.\n\nAçık iki.".to_string()])].into_iter().collect();
        for _ in 0..8 {
            let picked = rt.block_on(block::Sight::Fixed(only_open.clone()).pick(&data, candidates())).unwrap();
            assert!(picked.starts_with("Açık"), "{picked}");
        }
        let half: BTreeMap<String, Vec<String>> = [(shut.clone(), vec!["Gizli bir.".to_string()])].into_iter().collect();
        for _ in 0..8 {
            assert_eq!(rt.block_on(block::Sight::Fixed(half.clone()).pick(&data, candidates())).as_deref(), Some("Gizli bir."), "a paragraph outside the visible chunks never shows");
        }
        let conn = data.conn().unwrap();
        let id = open.strip_prefix("memory:").unwrap();
        crate::memory::set_edit(&conn, crate::memory::Book::Memories, id, "Düzeltildi.\n\nAçık iki.", 9).unwrap();
        let stale: Vec<(String, String)> = store::examples(&conn, &Form::Own.key()).unwrap().into_iter().filter(|(k, _)| *k == open).collect();
        assert_eq!(stale.len(), 2, "the label table still has the old paragraph until the next sync");
        for _ in 0..8 {
            assert_eq!(rt.block_on(block::Sight::All.pick(&data, stale.clone())).as_deref(), Some("Açık iki."), "an edited paragraph is never shown from memory");
        }
        assert_eq!(rt.block_on(block::Sight::All.pick(&data, Vec::new())), None);
    }

    #[test]
    fn a_turn_gets_one_block_from_the_speakers_form_and_nothing_under_three_paragraphs() {
        let data = data();
        let conn = data.conn().unwrap();
        let cem = person(&conn, "Cem", Some("alt"), Some("yakin"));
        let mesaj = writing(&conn, "mesaj", "Mesaj bir.\n\nMesaj iki.\n\nMesaj üç.", None);
        crate::writing::set_recipients(&conn, &mesaj, std::slice::from_ref(&cem)).unwrap();
        memory(&conn, "Anı bir.\n\nAnı iki.");
        label_all(&conn, &["ENI-01.1"]);
        let session = crate::chat::store::create_session(&conn, "Sohbet", 1).unwrap().id;
        drop(conn);
        let search = crate::search::Service::default();
        let arc: Arc<UserData> = data.arc();
        let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
        let anonymous = rt.block_on(for_caller(&search, &arc, &Caller::Chat(session.clone()), None));
        assert_eq!(anonymous, "", "the anonymous speaker's Eşit–Uzak form is empty and no other form stands in");
        set_session_speaker(&data.conn().unwrap(), &session, Some("Cem"), false, 2).unwrap();
        let block = crate::i18n::within(Lang::Tr, || rt.block_on(for_caller(&search, &arc, &Caller::Chat(session.clone()), None)));
        assert!(block.contains("\n- Varsayımsal bir durum kurulur.\n") && block.contains(":\nMesaj ") && !block.contains('%'), "{block}");
        assert_eq!(block.matches("Üslubun:").count(), 1);
        let own = rt.block_on(for_caller(&search, &arc, &Caller::Chat(session.clone()), Some(Some("not"))));
        assert_eq!(own, "", "Kendisi has only 2 paragraphs here");
        let message = crate::chat::store::insert_message(&data.conn().unwrap(), crate::chat::store::NewMessage { session_id: &session, role: "user", content: &serde_json::json!({ "text": "x", "artifact": { "id": "a".repeat(32) } }), status: "done", parent_session: None, model: None, provider: None, now: 3 }).unwrap();
        assert_eq!(focus(&data.conn().unwrap(), &session, message.seq + 1).unwrap(), Some(None), "a turn on an open piece is long writing");
        assert_eq!(focus(&data.conn().unwrap(), &session, message.seq).unwrap(), None);
    }

    #[test]
    fn the_style_tables_travel_in_the_engram_and_never_reach_a_search_index() {
        let data = data();
        let conn = data.conn().unwrap();
        memory(&conn, "A.\n\nB.\n\nC.");
        label_all(&conn, &["ENI-01.1"]);
        let copy = data.root().join("copy.db");
        conn.execute("VACUUM INTO ?1", params![copy.to_string_lossy()]).unwrap();
        let snap = Connection::open(&copy).unwrap();
        crate::engram::strip_after(&snap).unwrap();
        let labels: i64 = snap.query_row("SELECT count(*) FROM style_labels", [], |r| r.get(0)).unwrap();
        let profiles: i64 = snap.query_row("SELECT count(*) FROM style_profiles", [], |r| r.get(0)).unwrap();
        assert_eq!((labels, profiles), (3, 1), "an export without the life after the snapshot still carries the style");
        assert!(!crate::engram::AFTER_TABLES.iter().any(|t| t.starts_with("style_")));
        let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
        let mut stack = vec![root.join("search"), root.join("tools"), root.join("serve")];
        while let Some(dir) = stack.pop() {
            for entry in std::fs::read_dir(&dir).unwrap().flatten() {
                let path = entry.path();
                if path.is_dir() {
                    stack.push(path);
                } else if path.extension().is_some_and(|e| e == "rs") {
                    let text = std::fs::read_to_string(&path).unwrap();
                    assert!(!text.contains("style_labels") && !text.contains("style_profiles"), "{} reads the style tables", path.display());
                }
            }
        }
        let _ = std::fs::remove_file(copy);
    }
}
