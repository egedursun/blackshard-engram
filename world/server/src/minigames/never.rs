//! Never have I ever ("Ben hiç…"), played by the owner and the engram at the house's bar counter. The two take turns
//! writing a statement of something they have never done; after each statement both answer for themselves whether they
//! have done it, and whoever has drinks a shot. Nothing ends it but either side saying enough.
//!
//! The seats are the game's colours: white writes the first statement (the owner's colour is picked the way the skill
//! games pick who throws first), and the writer alternates from there. A statement stays open until both have
//! answered; the next one is written only then.

use serde::{Deserialize, Serialize};

use super::chess::Color;
use crate::rules::minigames::NEVER_CHARS;

pub mod view;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Round {
    pub by: Color,
    pub text: String,
    pub at: i64,
    /// Each seat's answer (white, black): whether that player has done it.
    #[serde(default)]
    pub did: [Option<bool>; 2],
    /// When each seat answered, for the drink on the stage.
    #[serde(default)]
    pub answered: [Option<i64>; 2],
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Never {
    pub rounds: Vec<Round>,
    /// Who said enough.
    #[serde(default)]
    pub enough: Option<Color>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Refusal {
    /// The statement is empty, has no letters or runs past NEVER_CHARS.
    Unreadable,
    /// A statement is written in turn, once the last one has both answers.
    NotYourStatement,
    /// There is no statement waiting for this player's answer.
    NothingToAnswer,
    /// The game is over.
    Over,
}

pub fn seat(c: Color) -> usize {
    match c {
        Color::White => 0,
        Color::Black => 1,
    }
}

/// A statement as it is kept: trimmed, its runs of white space one space.
pub fn clean(text: &str) -> Option<String> {
    let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let fits = !text.is_empty() && text.chars().count() <= NEVER_CHARS && text.chars().any(char::is_alphabetic);
    fits.then_some(text)
}

impl Never {
    pub fn new() -> Never {
        Never::default()
    }

    /// The statement still waiting for an answer, if any.
    pub fn open(&self) -> Option<&Round> {
        self.rounds.last().filter(|r| r.did.iter().any(Option::is_none))
    }

    /// Who writes the next statement once none is open: white first, then the other of the last writer.
    pub fn writer(&self) -> Color {
        self.rounds.last().map_or(Color::White, |r| r.by.other())
    }

    /// Whether `c` owes an answer to the open statement.
    pub fn owes(&self, c: Color) -> bool {
        self.open().is_some_and(|r| r.did[seat(c)].is_none())
    }

    /// Whose turn it is. While a statement is open it is the engram's as long as its own answer is missing (the owner
    /// answers on the screen whenever they like, so the engram never waits on them), then the owner's; otherwise the
    /// next writer's.
    pub fn to_move(&self, engram: Color) -> Color {
        match self.open() {
            Some(r) if r.did[seat(engram)].is_none() => engram,
            Some(_) => engram.other(),
            None => self.writer(),
        }
    }

    pub fn say(&mut self, by: Color, text: &str, now: i64) -> Result<(), Refusal> {
        if self.enough.is_some() {
            return Err(Refusal::Over);
        }
        if self.open().is_some() || self.writer() != by {
            return Err(Refusal::NotYourStatement);
        }
        let text = clean(text).ok_or(Refusal::Unreadable)?;
        self.rounds.push(Round {
            by,
            text,
            at: now,
            did: [None, None],
            answered: [None, None],
        });
        Ok(())
    }

    pub fn answer(&mut self, by: Color, did: bool, now: i64) -> Result<(), Refusal> {
        if self.enough.is_some() {
            return Err(Refusal::Over);
        }
        if !self.owes(by) {
            return Err(Refusal::NothingToAnswer);
        }
        let Some(r) = self.rounds.last_mut() else {
            return Err(Refusal::NothingToAnswer);
        };
        r.did[seat(by)] = Some(did);
        r.answered[seat(by)] = Some(now);
        Ok(())
    }

    pub fn end(&mut self, by: Color) {
        self.enough.get_or_insert(by);
    }

    /// The shots `c` has drunk: one for every statement it answered it had done.
    pub fn shots(&self, c: Color) -> u32 {
        self.drinks(c).count() as u32
    }

    /// When each of `c`'s shots was drunk, in order.
    pub fn drinks(&self, c: Color) -> impl Iterator<Item = i64> + '_ {
        self.rounds
            .iter()
            .filter(move |r| r.did[seat(c)] == Some(true))
            .filter_map(move |r| r.answered[seat(c)])
    }

    /// Every statement and every answer, the game's plies.
    pub fn events(&self) -> usize {
        self.rounds.iter().map(|r| 1 + r.did.iter().flatten().count()).sum()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const W: Color = Color::White;
    const B: Color = Color::Black;

    #[test]
    fn white_writes_first_both_answer_in_any_order_and_the_writer_alternates() {
        let mut n = Never::new();
        assert_eq!(n.writer(), W);
        assert_eq!(n.to_move(B), W, "with no statement the first writer is to move");
        assert_eq!(n.say(B, "Ben hiç dalış yapmadım.", 1), Err(Refusal::NotYourStatement));
        n.say(W, "  Ben hiç   dalış yapmadım. ", 1).unwrap();
        assert_eq!(n.rounds[0].text, "Ben hiç dalış yapmadım.");
        assert_eq!(n.to_move(B), B, "the engram (black) answers first while its answer is missing");
        assert!(n.owes(W) && n.owes(B));
        assert_eq!(
            n.say(B, "Ben hiç uçmadım.", 2),
            Err(Refusal::NotYourStatement),
            "no statement while one is open"
        );
        n.answer(W, true, 3).unwrap();
        assert_eq!(n.to_move(B), B);
        assert_eq!(n.answer(W, false, 4), Err(Refusal::NothingToAnswer), "an answer is given once");
        n.answer(B, false, 5).unwrap();
        assert!(n.open().is_none());
        assert_eq!((n.writer(), n.to_move(B)), (B, B), "the other side writes next");
        n.say(B, "Never have I ever been to Japan.", 6).unwrap();
        n.answer(B, true, 7).unwrap();
        assert_eq!(n.to_move(B), W, "the engram answered; the owner's answer is what is left");
        n.answer(W, true, 8).unwrap();
        assert_eq!((n.shots(W), n.shots(B)), (2, 1));
        assert_eq!(n.drinks(W).collect::<Vec<_>>(), vec![3, 8]);
        assert_eq!(n.drinks(B).collect::<Vec<_>>(), vec![7]);
        assert_eq!(n.events(), 6);
        assert_eq!(n.writer(), W);
    }

    #[test]
    fn a_statement_is_read_trimmed_and_bounded_and_the_game_takes_nothing_once_over() {
        let mut n = Never::new();
        for bad in ["", "   ", "…!?", &"a".repeat(NEVER_CHARS + 1)] {
            assert_eq!(n.say(W, bad, 1), Err(Refusal::Unreadable), "{bad:?}");
        }
        assert!(n.say(W, &"a".repeat(NEVER_CHARS), 1).is_ok());
        assert_eq!(n.answer(W, true, 2), Ok(()));
        n.end(B);
        n.end(W);
        assert_eq!(n.enough, Some(B), "the first to say enough is kept");
        assert_eq!(n.answer(B, true, 3), Err(Refusal::Over));
        assert_eq!(n.say(B, "Ben hiç uçmadım.", 3), Err(Refusal::Over));
    }

    #[test]
    fn a_stored_game_from_before_the_answer_times_reads_back() {
        let n: Never = serde_json::from_value(serde_json::json!({ "rounds": [{ "by": "white", "text": "x y", "at": 1 }] })).unwrap();
        assert_eq!(n.rounds[0].did, [None, None]);
        assert!(n.owes(W));
    }
}
