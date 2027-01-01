use super::{seat, Never, Round};
use crate::minigames::facts::{pause_line, Named};
use crate::minigames::{Game, GameStatus, NeverRound, NeverView, Player};
use crate::protocol::NeverStage;
use crate::rules::minigames::{NEVER_MEMORY_TOOLS, NEVER_RECENT};
use crate::text::minigames::{game_words, GameWords};
use crate::text::{fill, Lang};

fn w(lang: Lang, words: GameWords) -> &'static str {
    lang.pick(game_words(words))
}

pub fn tools() -> String {
    NEVER_MEMORY_TOOLS.join(", ")
}

fn answer_word(lang: Lang, did: Option<bool>) -> &'static str {
    w(
        lang,
        match did {
            Some(true) => GameWords::NeverDidYes,
            Some(false) => GameWords::NeverDidNo,
            None => GameWords::NeverDidWaiting,
        },
    )
}

fn line(game: &Game, r: &Round, i: usize, n: &Named) -> String {
    let mine = game.color_of(Player::Engram);
    let writer = if r.by == mine { w(n.lang, GameWords::NeverByYou) } else { n.person };
    fill(
        w(n.lang, GameWords::NeverLine),
        &[
            ("n", &(i + 1).to_string()),
            ("text", &r.text),
            ("writer", writer),
            ("person", n.person),
            ("mine", answer_word(n.lang, r.did[seat(mine)])),
            ("theirs", answer_word(n.lang, r.did[seat(mine.other())])),
        ],
    )
}

/// Who said enough, as a line for the engram.
fn enough_line(game: &Game, nv: &Never, n: &Named) -> Option<String> {
    let by = game.player_of(nv.enough?);
    Some(match by {
        Player::Engram => w(n.lang, GameWords::NeverEnoughYou).to_string(),
        Player::Owner => fill(w(n.lang, GameWords::NeverEnoughThem), &[("person", n.person)]),
    })
}

/// The engram's facts for a game of Never have I ever, after the line that names the game: the rules, what it is to
/// do now, the statements so far with both answers, and the shots each has drunk.
pub fn lines(game: &Game, nv: &Never, n: &Named) -> Vec<String> {
    let lang = n.lang;
    let p = |words: GameWords, extra: &[(&str, &str)]| {
        let mut values = vec![("person", n.person)];
        values.extend_from_slice(extra);
        fill(w(lang, words), &values)
    };
    let mine = game.color_of(Player::Engram);
    let mut out = vec![p(GameWords::NeverRules, &[("tools", &tools())])];
    if game.outcome.is_none() {
        out.push(match (game.status, nv.open()) {
            (GameStatus::Paused, _) => pause_line(game, n),
            (_, Some(r)) if nv.owes(mine) && r.by == mine => p(GameWords::NeverOwnAnswer, &[("text", &r.text)]),
            (_, Some(r)) if nv.owes(mine) => p(GameWords::NeverYourAnswer, &[("text", &r.text)]),
            (_, Some(_)) => p(GameWords::NeverTheirAnswer, &[]),
            (_, None) if nv.writer() == mine => p(GameWords::NeverYourStatement, &[]),
            (_, None) => p(GameWords::NeverTheirStatement, &[]),
        });
    }
    if nv.rounds.is_empty() {
        out.push(p(GameWords::NeverNone, &[]));
    } else {
        out.push(p(GameWords::NeverSaid, &[]));
        let from = nv.rounds.len().saturating_sub(NEVER_RECENT);
        out.extend(nv.rounds.iter().enumerate().skip(from).map(|(i, r)| line(game, r, i, n)));
    }
    out.push(p(
        GameWords::NeverShots,
        &[("mine", &nv.shots(mine).to_string()), ("theirs", &nv.shots(mine.other()).to_string())],
    ));
    if let Some(l) = enough_line(game, nv, n) {
        out.push(l);
    }
    out
}

/// The end of a game for the engram: who said enough and the shots each drank.
pub fn over_line(game: &Game, nv: &Never, n: &Named) -> String {
    let mine = game.color_of(Player::Engram);
    let shots = fill(
        w(n.lang, GameWords::NeverShots),
        &[
            ("person", n.person),
            ("mine", &nv.shots(mine).to_string()),
            ("theirs", &nv.shots(mine.other()).to_string()),
        ],
    );
    match enough_line(game, nv, n) {
        Some(l) => format!("{l} {shots}"),
        None => shots,
    }
}

/// The line for a finished game the engram hears later and keeps in its activity log.
pub fn note_line(game: &Game, nv: &Never, n: &Named) -> String {
    let mine = game.color_of(Player::Engram);
    let ender = match nv.enough.map(|c| game.player_of(c)) {
        Some(Player::Engram) => w(n.lang, GameWords::NoteNeverMine).to_string(),
        _ => fill(w(n.lang, GameWords::NoteNeverTheirs), &[("person", n.person)]),
    };
    fill(
        w(n.lang, GameWords::NoteNever),
        &[
            ("person", n.person),
            ("mine", &nv.shots(mine).to_string()),
            ("theirs", &nv.shots(mine.other()).to_string()),
            ("ender", &ender),
        ],
    )
}

pub fn view(game: &Game, nv: &Never) -> NeverView {
    let me = game.color_of(Player::Owner);
    let live = matches!(game.status, GameStatus::Playing | GameStatus::Ready) && game.outcome.is_none();
    NeverView {
        rounds: nv
            .rounds
            .iter()
            .map(|r| NeverRound {
                by: game.player_of(r.by),
                text: r.text.clone(),
                owner: r.did[seat(me)],
                engram: r.did[seat(me.other())],
            })
            .collect(),
        owner_shots: nv.shots(me),
        engram_shots: nv.shots(me.other()),
        writer: game.player_of(nv.writer()),
        can_say: live && nv.open().is_none() && nv.writer() == me,
        can_answer: live && nv.owes(me),
        enough: nv.enough.map(|c| game.player_of(c)),
    }
}

/// What the bar shows: when each shot was drunk, the engram's and the owner's.
pub fn stage(game: &Game, nv: &Never) -> NeverStage {
    let engram = game.color_of(Player::Engram);
    NeverStage {
        engram: nv.drinks(engram).collect(),
        owner: nv.drinks(engram.other()).collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::minigames::chess::Color;
    use crate::minigames::{Board, GameKind};

    fn named(lang: Lang) -> Named<'static> {
        Named { person: "Ege", lang }
    }

    fn game() -> Game {
        let mut g = Game::fresh(GameKind::NeverHaveIEver, Color::White, Player::Owner, 0);
        if let Board::Never(n) = &mut g.board {
            n.say(Color::White, "Ben hiç dalış yapmadım.", 10).unwrap();
            n.answer(Color::White, true, 11).unwrap();
        }
        g
    }

    #[test]
    fn the_facts_give_the_rules_with_the_memory_tools_the_open_statement_the_answers_and_the_shots() {
        let g = game();
        let Board::Never(nv) = &g.board else { unreachable!() };
        let tr = lines(&g, nv, &named(Lang::Tr)).join("\n");
        for part in [
            "Kurallar: iki oyuncu sırayla",
            "memory_search",
            "chat_history",
            "Ege şu cümleyi yazdı: “Ben hiç dalış yapmadım.” Senin cevabın bekleniyor",
            "1. “Ben hiç dalış yapmadım.” (Ege yazdı) — senin cevabın: henüz yok; Ege adlı oyuncunun cevabı: yaptım (shot içildi).",
            "İçilen shot: sen 0, Ege 1.",
        ] {
            assert!(tr.contains(part), "{part} missing from:\n{tr}");
        }
        let en = lines(&g, nv, &named(Lang::En)).join("\n");
        for part in [
            "Rules: the two players take turns",
            "Ege wrote the statement: “Ben hiç dalış yapmadım.” Your answer is awaited",
            "Shots drunk: you 0, Ege 1.",
        ] {
            assert!(en.contains(part), "{part} missing from:\n{en}");
        }
        for advice in ["öneri", "should", "try to", "fun", "eğlen", "dürüst ol", "be honest"] {
            assert!(!tr.contains(advice) && !en.contains(advice), "the facts carry no steering: {advice}");
        }
    }

    #[test]
    fn the_view_lets_the_owner_answer_any_time_and_write_only_in_turn() {
        let mut g = game();
        let v = view(
            &g,
            match &g.board {
                Board::Never(n) => n,
                _ => unreachable!(),
            },
        );
        assert!(!v.can_answer, "the owner answered already");
        assert!(!v.can_say, "the statement is still open");
        assert_eq!((v.owner_shots, v.engram_shots), (1, 0));
        assert_eq!(v.rounds[0].by, Player::Owner);
        if let Board::Never(n) = &mut g.board {
            n.answer(Color::Black, false, 12).unwrap();
            n.say(Color::Black, "Never have I ever sung karaoke.", 13).unwrap();
        }
        let Board::Never(n) = &g.board else { unreachable!() };
        let v = view(&g, n);
        assert!(v.can_answer && !v.can_say);
        assert_eq!(v.writer, Player::Owner, "the owner writes after the engram's statement");
        let s = stage(&g, n);
        assert_eq!((s.engram.clone(), s.owner.clone()), (vec![], vec![11]));
    }
}
