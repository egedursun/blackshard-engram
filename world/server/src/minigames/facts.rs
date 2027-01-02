use super::chess::{self, Color};
use super::{
    dama, go, tavla, Board, ChessMove, ChessView, DamaMove, DamaView, Game, GameStatus, GameView, GoCount, GoScoring, GoView, HopView, PauseBy, Player, Score,
    TavlaChain, TavlaLast, TavlaView,
};
use crate::rules::minigames::{LISTED_MOVES, RECENT_MOVES};
use crate::text::minigames::{game_words, GameWords};
use crate::text::{fill, Lang};

pub fn chess_reason(i: chess::Illegal) -> GameWords {
    match i {
        chess::Illegal::Unreadable => GameWords::ChessUnreadable,
        chess::Illegal::Empty => GameWords::Empty,
        chess::Illegal::NotYours => GameWords::NotYours,
        chess::Illegal::Unreachable => GameWords::Unreachable,
        chess::Illegal::Exposed => GameWords::Exposed,
        chess::Illegal::StillInCheck => GameWords::StillInCheck,
        chess::Illegal::Promotion => GameWords::Promotion,
        chess::Illegal::Ambiguous => GameWords::Ambiguous,
    }
}

pub fn dama_reason(i: dama::Illegal) -> GameWords {
    match i {
        dama::Illegal::Unreadable => GameWords::DamaUnreadable,
        dama::Illegal::Empty => GameWords::Empty,
        dama::Illegal::NotYours => GameWords::NotYours,
        dama::Illegal::MustCapture => GameWords::MustCapture,
        dama::Illegal::MustCaptureMore => GameWords::MustCaptureMore,
        dama::Illegal::Backward => GameWords::Backward,
        dama::Illegal::Unreachable => GameWords::Unreachable,
        dama::Illegal::Ambiguous => GameWords::Ambiguous,
    }
}

pub fn tavla_reason(r: tavla::Refusal) -> GameWords {
    match r {
        tavla::Refusal::Unreadable => GameWords::TavlaUnreadable,
        tavla::Refusal::Empty => GameWords::TavlaEmpty,
        tavla::Refusal::BarFirst => GameWords::BarFirst,
        tavla::Refusal::Blocked => GameWords::Blocked,
        tavla::Refusal::NotHome => GameWords::NotHome,
        tavla::Refusal::NotHighest => GameWords::NotHighest,
        tavla::Refusal::NoDie => GameWords::NoDie,
        tavla::Refusal::TooFew => GameWords::TooFew,
        tavla::Refusal::Larger => GameWords::Larger,
        tavla::Refusal::NoRoll => GameWords::NoRoll,
    }
}

pub fn go_reason(i: go::Illegal) -> GameWords {
    match i {
        go::Illegal::Unreadable => GameWords::GoUnreadable,
        go::Illegal::Occupied => GameWords::Occupied,
        go::Illegal::Suicide => GameWords::Suicide,
        go::Illegal::Ko => GameWords::Ko,
        go::Illegal::Scoring => GameWords::ScoringNow,
        go::Illegal::NotScoring => GameWords::NotScoring,
        go::Illegal::NoStone => GameWords::NoStone,
    }
}

pub fn reason_code(w: GameWords) -> String {
    format!("{w:?}")
}

pub fn reason_of(code: &str) -> Option<GameWords> {
    use GameWords::*;
    [
        ChessUnreadable,
        DamaUnreadable,
        TavlaUnreadable,
        Unreadable,
        Empty,
        NotYours,
        Unreachable,
        Exposed,
        StillInCheck,
        Promotion,
        Ambiguous,
        MustCapture,
        MustCaptureMore,
        Backward,
        TavlaEmpty,
        BarFirst,
        Blocked,
        NotHome,
        NotHighest,
        NoDie,
        TooFew,
        Larger,
        NoRoll,
        GoUnreadable,
        Occupied,
        Suicide,
        Ko,
        ScoringNow,
        NotScoring,
        NoStone,
    ]
    .into_iter()
    .find(|w| reason_code(*w) == code)
}

pub fn need_words(key: &str) -> GameWords {
    match key {
        "hunger" => GameWords::Hunger,
        "thirst" => GameWords::Thirst,
        "sleep" => GameWords::Sleep,
        "hygiene" => GameWords::Hygiene,
        "oral" => GameWords::Oral,
        "toilet" => GameWords::Toilet,
        _ => GameWords::Movement,
    }
}

fn w(lang: Lang, words: GameWords) -> &'static str {
    lang.pick(game_words(words))
}

pub fn game_name(game: &Game, lang: Lang) -> &'static str {
    w(lang, game.kind.words())
}

fn color_name(c: Color, lang: Lang) -> &'static str {
    w(lang, if c == Color::White { GameWords::White } else { GameWords::Black })
}

pub fn end_words(end: &str) -> GameWords {
    match end {
        "checkmate" => GameWords::EndCheckmate,
        "stalemate" => GameWords::EndStalemate,
        "repetition" => GameWords::EndRepetition,
        "fifty" => GameWords::EndFifty,
        "material" => GameWords::EndMaterial,
        "no_moves" => GameWords::EndNoMoves,
        "bare_kings" => GameWords::EndBareKings,
        "quiet" => GameWords::EndQuiet,
        "single" => GameWords::EndSingle,
        "mars" => GameWords::EndMars,
        "agreed" => GameWords::EndAgreed,
        "checkout" => GameWords::EndCheckout,
        "eight" => GameWords::EndEight,
        "frames" => GameWords::EndFrames,
        "ends" => GameWords::EndEnds,
        "score" => GameWords::EndScore,
        "enough" => GameWords::EndEnough,
        "cups" => GameWords::EndCups,
        _ => GameWords::EndResign,
    }
}

fn end_text(game: &Game, lang: Lang) -> String {
    let Some(o) = &game.outcome else { return String::new() };
    let mut end = w(lang, end_words(&o.end)).to_string();
    if game.kind == super::GameKind::Tavla && o.winner.is_some() {
        end = format!("{end}, {}", fill(w(lang, GameWords::Points), &[("points", &o.points.to_string())]));
    }
    if let (Board::Pong(p), "cups") = (&game.board, o.end.as_str()) {
        if let Some(left) = super::pong::view::end_left(p, lang) {
            end = format!("{end}, {left}");
        }
    }
    if let (Board::Go(g), "score") = (&game.board, o.end.as_str()) {
        let margin = g.count().margin_halves().unsigned_abs();
        end = format!("{end}, {}", fill(w(lang, GameWords::GoBy), &[("points", &halves(margin, lang))]));
    }
    end
}

pub fn halves(h: u64, lang: Lang) -> String {
    if h.is_multiple_of(2) {
        (h / 2).to_string()
    } else {
        format!("{}{}5", h / 2, if lang == Lang::Tr { ',' } else { '.' })
    }
}

fn go_points(points: &[go::Point], size: u8) -> String {
    points.iter().map(|p| go::name(*p, size)).collect::<Vec<_>>().join(", ")
}

type Says<'a> = dyn Fn(GameWords, &[(&str, &str)]) -> String + 'a;

fn go_lines(game: &Game, g: &go::Go, n: &Named, p: &Says) -> Vec<String> {
    let lang = n.lang;
    let mine = game.color_of(Player::Engram);
    let size = g.size.to_string();
    let komi = halves(u64::from(crate::rules::minigames::GO_KOMI_HALVES), lang);
    let mut lines = vec![
        p(GameWords::GoRules, &[("size", &size), ("komi", &komi)]),
        p(GameWords::GoBoard, &[("diagram", &g.diagram())]),
        p(
            GameWords::GoCaptures,
            &[("mine", &g.captured_by(mine).to_string()), ("theirs", &g.captured_by(mine.other()).to_string())],
        ),
    ];
    if let Some(k) = g.ko().filter(|_| g.turn == mine) {
        lines.push(p(GameWords::GoKo, &[("point", &go::name(k, g.size))]));
    }
    if g.passes == 1 && g.scoring.is_none() {
        lines.push(p(GameWords::GoOnePass, &[]));
    }
    if let Some(s) = &g.scoring {
        lines.push(p(GameWords::GoScoring, &[]));
        if s.dead.is_empty() {
            lines.push(p(GameWords::GoNoDead, &[]));
        } else {
            let cells = g.cells();
            let of = |c: Color| -> Vec<go::Point> { s.dead.iter().copied().filter(|d| cells[*d as usize] == go::stone(c)).collect() };
            let side = |c: Color| {
                let all = of(c);
                if all.is_empty() {
                    w(lang, GameWords::GoNone).to_string()
                } else {
                    go_points(&all, g.size)
                }
            };
            lines.push(p(GameWords::GoDead, &[("mine", &side(mine)), ("theirs", &side(mine.other()))]));
        }
        let c = g.count();
        let ahead = if game.player_of(c.winner()) == Player::Engram {
            GameWords::GoCountYou
        } else {
            GameWords::GoCountThem
        };
        lines.push(p(
            ahead,
            &[
                ("mine", &halves(u64::from(c.halves_of(mine)), lang)),
                ("theirs", &halves(u64::from(c.halves_of(mine.other())), lang)),
                ("komi", &komi),
                ("points", &halves(c.margin_halves().unsigned_abs(), lang)),
            ],
        ));
        if s.accepted.contains(&mine.other()) {
            lines.push(p(GameWords::GoAcceptedThem, &[]));
        }
        if s.accepted.contains(&mine) {
            lines.push(p(GameWords::GoAcceptedYou, &[]));
        }
    }
    lines
}

pub fn last_move(game: &Game) -> Option<(Player, String)> {
    match &game.board {
        Board::Chess(c) => c.moves.last().map(|m| (game.player_of(m.by), m.san.clone())),
        Board::Dama(d) => d.moves.last().map(|m| (game.player_of(m.by), m.text.clone())),
        Board::Go(g) => g.moves.last().map(|m| (game.player_of(m.by), m.text.clone())),
        Board::Tavla(t) => t.moves.last().map(|m| {
            let text = if m.hops.is_empty() {
                format!("{}-{} -", m.dice[0], m.dice[1])
            } else {
                format!("{}-{} {}", m.dice[0], m.dice[1], tavla::hops_text(&m.hops))
            };
            (game.player_of(m.by), text)
        }),
        _ => super::skillfacts::last_move(game),
    }
}

pub fn recent(game: &Game) -> Vec<String> {
    let all: Vec<String> = match &game.board {
        Board::Chess(c) => c
            .moves
            .iter()
            .enumerate()
            .map(|(i, m)| if i % 2 == 0 { format!("{}. {}", i / 2 + 1, m.san) } else { m.san.clone() })
            .collect(),
        Board::Dama(d) => d.moves.iter().map(|m| m.text.clone()).collect(),
        Board::Go(g) => g.moves.iter().map(|m| m.text.clone()).collect(),
        Board::Tavla(t) => t
            .moves
            .iter()
            .map(|m| {
                format!(
                    "{}-{} {}",
                    m.dice[0],
                    m.dice[1],
                    if m.hops.is_empty() { "-".to_string() } else { tavla::hops_text(&m.hops) }
                )
            })
            .collect(),
        _ => Vec::new(),
    };
    let from = all.len().saturating_sub(RECENT_MOVES);
    all[from..].to_vec()
}

pub fn legal_texts(game: &Game) -> Vec<String> {
    match &game.board {
        Board::Chess(c) => {
            let pos = c.position();
            pos.legal_moves().into_iter().map(|m| pos.san(m)).collect()
        }
        Board::Dama(d) => d.legal().iter().map(dama::Step::text).collect(),
        Board::Tavla(t) => t.plays().map(|p| p.all.iter().map(|h| tavla::hops_text(h)).collect()).unwrap_or_default(),
        Board::Go(g) => match &g.scoring {
            Some(s) => {
                let cells = g.cells();
                let n = g.size as usize;
                let mut seen = vec![false; cells.len()];
                let mut out = vec!["accept".to_string(), "resume".to_string()];
                for at in 0..cells.len() {
                    if cells[at] == b'.' || seen[at] {
                        continue;
                    }
                    let (stones, _) = go::chain(&cells, n, at);
                    for x in &stones {
                        seen[*x] = true;
                    }
                    let verb = if s.dead.contains(&(at as go::Point)) { "alive" } else { "dead" };
                    out.push(format!("{verb} {}", go::name(at as go::Point, g.size)));
                }
                out
            }
            None => {
                let mut out = vec!["pass".to_string()];
                out.extend(g.legal().into_iter().map(|p| go::name(p, g.size)));
                out
            }
        },
        _ => Vec::new(),
    }
}

pub struct Named<'a> {
    pub person: &'a str,
    pub lang: Lang,
}

pub fn turn_text(game: &Game, score: &Score, n: &Named) -> String {
    let lang = n.lang;
    let person = n.person;
    let p = |words: GameWords, extra: &[(&str, &str)]| {
        let mut values = vec![("person", person), ("game", game_name(game, lang))];
        values.extend_from_slice(extra);
        fill(w(lang, words), &values)
    };
    let mine = game.color_of(Player::Engram);
    let mut lines = vec![p(if game.outcome.is_some() { GameWords::PlayingOver } else { GameWords::Playing }, &[])];
    if let Board::Never(nv) = &game.board {
        lines.extend(super::never::view::lines(game, nv, n));
        return lines.join("\n");
    }
    if let Some(line) = level_line(game, n) {
        lines.push(line);
    }
    if let Some(start) = game.options.start {
        lines.push(p(GameWords::OptionsStart, &[("start", &start.to_string())]));
    }
    if let Some(size) = game.options.size {
        lines.push(p(GameWords::OptionsSize, &[("size", &size.to_string())]));
    }
    if !game.kind.skill() && game.kind != super::GameKind::Tavla {
        lines.push(p(
            GameWords::Sides,
            &[("mine", color_name(mine, lang)), ("theirs", color_name(mine.other(), lang))],
        ));
    }
    if game.outcome.is_none() {
        lines.push(match (game.status, game.turn()) {
            (GameStatus::Paused, _) => pause_line(game, n),
            (_, Some(Player::Engram)) if game.kind.skill() => p(GameWords::YourThrow, &[]),
            (_, Some(Player::Engram)) => p(GameWords::YourMove, &[]),
            (_, _) if game.needs_roll() => p(GameWords::TheirRoll, &[]),
            _ => p(GameWords::TheirMove, &[]),
        });
    }
    if let Board::Tavla(t) = &game.board {
        if let (Some(d), Player::Engram) = (t.dice, game.player_of(t.turn)) {
            lines.push(p(GameWords::Dice, &[("a", &d[0].to_string()), ("b", &d[1].to_string())]));
        }
    }
    lines.push(match last_move(game) {
        None => p(GameWords::NoMoveYet, &[]),
        Some((Player::Engram, text)) => p(GameWords::LastYours, &[("move", &text)]),
        Some((Player::Owner, text)) => p(GameWords::LastTheirs, &[("move", &text)]),
    });
    match (game.draw, game.declined) {
        (Some(d), _) if d.by == Player::Owner => lines.push(p(GameWords::DrawOfferedToYou, &[])),
        (Some(_), _) => lines.push(p(GameWords::DrawOfferedByYou, &[])),
        (None, Some(Player::Owner)) => lines.push(p(GameWords::DrawDeclinedByThem, &[])),
        (None, Some(Player::Engram)) => lines.push(p(GameWords::DrawDeclinedByYou, &[])),
        (None, None) => {}
    }
    let recent = recent(game);
    if recent.len() > 1 {
        lines.push(p(GameWords::Recent, &[("moves", &recent.join(" "))]));
    }
    match &game.board {
        Board::Chess(c) => {
            let pos = c.position();
            lines.push(p(GameWords::ChessBoard, &[("fen", &pos.fen()), ("diagram", &pos.diagram())]));
            if pos.turn == mine && pos.in_check(mine) {
                lines.push(p(GameWords::InCheck, &[]));
            }
            lines.push(p(
                GameWords::ChessMaterial,
                &[("mine", &pos.material(mine).to_string()), ("theirs", &pos.material(mine.other()).to_string())],
            ));
        }
        Board::Dama(d) => {
            lines.push(p(GameWords::DamaBoard, &[("diagram", &d.diagram())]));
            let (men, kings) = d.count(mine);
            let (their_men, their_kings) = d.count(mine.other());
            lines.push(p(
                GameWords::DamaCount,
                &[
                    ("men", &men.to_string()),
                    ("kings", &kings.to_string()),
                    ("their_men", &their_men.to_string()),
                    ("their_kings", &their_kings.to_string()),
                ],
            ));
        }
        Board::Tavla(t) => {
            lines.push(p(GameWords::TavlaBoard, &[("diagram", &t.board.diagram(mine))]));
            let bar = |c: Color| t.board.side(c)[tavla::BAR as usize].to_string();
            lines.push(p(GameWords::TavlaBar, &[("mine", &bar(mine)), ("theirs", &bar(mine.other()))]));
            lines.push(p(
                GameWords::TavlaOff,
                &[("mine", &t.board.off(mine).to_string()), ("theirs", &t.board.off(mine.other()).to_string())],
            ));
            lines.push(p(
                GameWords::TavlaPips,
                &[("mine", &t.board.pips(mine).to_string()), ("theirs", &t.board.pips(mine.other()).to_string())],
            ));
        }
        Board::Go(g) => lines.extend(go_lines(game, g, n, &p)),
        _ => lines.extend(super::skillfacts::lines(game, n)),
    }
    lines.push(p(
        GameWords::Score,
        &[
            ("mine", &score.engram.to_string()),
            ("theirs", &score.owner.to_string()),
            ("draws", &score.draws.to_string()),
        ],
    ));
    if let Some(t) = &game.tried {
        let reason = reason_of(&t.reason).map(|r| w(lang, r)).unwrap_or_default();
        lines.push(p(GameWords::Tried, &[("move", &t.text), ("reason", reason)]));
    }
    if game.tries >= crate::rules::minigames::ILLEGAL_BEFORE_LIST && game.turn() == Some(Player::Engram) {
        lines.push(listed(game, n));
    }
    if let Some(o) = &game.outcome {
        lines.push(over_line(game, o.winner, n));
    }
    lines.join("\n")
}

pub fn level_line(game: &Game, n: &Named) -> Option<String> {
    let level = game.level?;
    let name = w(n.lang, level.name());
    Some(match game.level_from {
        Some(super::level::LevelFrom::Earlier) => fill(w(n.lang, GameWords::LevelEarlier), &[("level", name), ("game", game_name(game, n.lang))]),
        _ => fill(w(n.lang, GameWords::LevelStated), &[("level", name)]),
    })
}

pub fn listed(game: &Game, n: &Named) -> String {
    let all = legal_texts(game);
    let shown: Vec<String> = all.into_iter().take(LISTED_MOVES).collect();
    fill(w(n.lang, GameWords::Listed), &[("moves", &shown.join(", "))])
}

pub fn pause_line(game: &Game, n: &Named) -> String {
    let Some(pause) = &game.pause else { return String::new() };
    match pause.by {
        PauseBy::Owner => fill(w(n.lang, GameWords::PausedByOwner), &[("person", n.person)]),
        PauseBy::Engram => w(n.lang, GameWords::PausedByYou).to_string(),
        PauseBy::Need => fill(
            w(n.lang, GameWords::PausedByNeed),
            &[("need", w(n.lang, need_words(pause.need.as_deref().unwrap_or(""))))],
        ),
    }
}

pub fn over_line(game: &Game, winner: Option<Player>, n: &Named) -> String {
    if let Board::Never(nv) = &game.board {
        return super::never::view::over_line(game, nv, n);
    }
    let end = end_text(game, n.lang);
    let words = match winner {
        Some(Player::Engram) => GameWords::WonYou,
        Some(Player::Owner) => GameWords::WonThem,
        None => GameWords::Drawn,
    };
    fill(w(n.lang, words), &[("person", n.person), ("end", &end)])
}

pub fn note_line(game: &Game, n: &Named) -> String {
    let vals = |words: GameWords, end: &str| fill(w(n.lang, words), &[("person", n.person), ("game", game_name(game, n.lang)), ("end", end)]);
    match (&game.outcome, game.status, &game.board) {
        (Some(_), _, Board::Never(nv)) => super::never::view::note_line(game, nv, n),
        (Some(o), _, _) => {
            let end = end_text(game, n.lang);
            match o.winner {
                Some(Player::Engram) => vals(GameWords::NoteWon, &end),
                Some(Player::Owner) => vals(GameWords::NoteLost, &end),
                None => vals(GameWords::NoteDrawn, &end),
            }
        }
        (None, GameStatus::Offered, _) => vals(GameWords::OfferWaiting, ""),
        (None, GameStatus::Declined, _) => vals(GameWords::OfferDeclined, ""),
        (None, status, _) => {
            let mut out = vec![vals(GameWords::NoteGoing, "")];
            out.push(match (status, game.turn()) {
                (GameStatus::Paused, _) => vals(GameWords::NotePaused, ""),
                (_, Some(Player::Engram)) => vals(GameWords::NoteGoingMine, ""),
                _ => vals(GameWords::NoteGoingTheirs, ""),
            });
            out.join(" ")
        }
    }
}

pub fn chess_cell(cell: chess::Cell) -> String {
    match cell {
        None => String::new(),
        Some((c, p)) => format!("{}{}", if c == Color::White { 'w' } else { 'b' }, p.letter()),
    }
}

pub fn dama_cell(cell: Option<dama::Man>) -> String {
    match cell {
        None => String::new(),
        Some(m) => {
            let c = if m.color == Color::White { "w" } else { "b" };
            if m.king {
                c.to_uppercase()
            } else {
                c.to_string()
            }
        }
    }
}

pub fn go_cell(b: u8) -> String {
    match b {
        b'b' => "b".into(),
        b'w' => "w".into(),
        _ => String::new(),
    }
}

pub fn hop_view(h: &tavla::Hop) -> HopView {
    HopView {
        from: h.from,
        to: h.to,
        die: h.die,
        hit: h.hit,
    }
}

pub fn board_view(game: &Game) -> crate::protocol::BoardView {
    let engram = game.color_of(Player::Engram);
    let mut out = crate::protocol::BoardView {
        game: game.kind.as_str().to_string(),
        color: if engram == Color::White { "white" } else { "black" }.to_string(),
        cells: Vec::new(),
        mine: Vec::new(),
        theirs: Vec::new(),
        moved: None,
        ply: game.ply() as u32,
        skill: super::skillfacts::stage(game),
        never: match &game.board {
            Board::Never(nv) => Some(super::never::view::stage(game, nv)),
            _ => None,
        },
    };
    let at = game.moved_at.unwrap_or(0);
    let mv = |from: u8, to: u8| {
        Some(crate::protocol::BoardMove {
            at,
            from: u16::from(from),
            to: u16::from(to),
        })
    };
    match &game.board {
        Board::Chess(c) => {
            out.cells = c.position().board.iter().map(|x| chess_cell(*x)).collect();
            out.moved = c.moves.iter().rev().find(|m| m.by == engram).and_then(|m| {
                let from = chess::parse_square(m.uci.get(0..2)?)?;
                let to = chess::parse_square(m.uci.get(2..4)?)?;
                mv(from, to)
            });
        }
        Board::Dama(d) => {
            out.cells = d.grid().iter().map(|x| dama_cell(*x)).collect();
            out.moved = d
                .moves
                .iter()
                .rev()
                .find(|m| m.by == engram)
                .and_then(|m| mv(*m.path.first()?, *m.path.last()?));
        }
        Board::Go(g) => {
            out.cells = g.cells().into_iter().map(go_cell).collect();
            // The stones each side has captured, for the lids beside the bowls at the Go table (capped at 255; the lid
            // shows a lidful).
            let taken = |c: Color| u8::try_from(g.captured_by(c)).unwrap_or(u8::MAX);
            out.mine = vec![taken(engram)];
            out.theirs = vec![taken(engram.other())];
            out.moved = g
                .moves
                .iter()
                .rev()
                .find(|m| m.by == engram)
                .and_then(|m| m.at)
                .map(|p| crate::protocol::BoardMove { at, from: p, to: p });
        }
        Board::Tavla(t) => {
            out.mine = t.board.side(engram).to_vec();
            out.theirs = t.board.side(engram.other()).to_vec();
            out.moved = t
                .moves
                .iter()
                .rev()
                .find(|m| m.by == engram)
                .and_then(|m| m.hops.first())
                .and_then(|h| mv(h.from, h.to));
        }
        _ => {}
    }

    if game.moved_at.is_none() {
        out.moved = None;
    }
    out
}

fn chains(t: &tavla::Tavla) -> Vec<TavlaChain> {
    let mut out: Vec<TavlaChain> = Vec::new();
    let mut frontier: Vec<(tavla::Tavla, Vec<tavla::Hop>)> = vec![(t.clone(), Vec::new())];
    while let Some((at, done)) = frontier.pop() {
        for h in at.next_hops() {
            if done.last().is_some_and(|l: &tavla::Hop| l.to != h.from) {
                continue;
            }
            let mut next = at.clone();
            if next.hop(h.from, h.to).is_err() {
                continue;
            }
            let mut hops = done.clone();
            hops.push(h);
            if hops.len() >= 2 {
                let (from, to) = (hops[0].from, h.to);
                if !out.iter().any(|c| c.from == from && c.to == to) && !t.next_hops().iter().any(|x| x.from == from && x.to == to) {
                    out.push(TavlaChain {
                        from,
                        to,
                        hops: hops.iter().map(hop_view).collect(),
                    });
                }
            }
            if h.to != tavla::OFF {
                frontier.push((next, hops));
            }
        }
    }
    out.sort_by_key(|c| (std::cmp::Reverse(c.from), std::cmp::Reverse(c.to)));
    out
}

pub fn view(game: &Game, score: Score, thinking: bool, stalled: bool) -> GameView {
    let owner_turn = game.turn() == Some(Player::Owner);
    let mut out = GameView {
        game_id: game.id,
        kind: game.kind,
        status: game.status,
        owner_color: game.owner_color,
        started_by: game.started_by,
        turn: game.turn(),
        thinking,
        stalled,
        draw: game.draw,
        declined: game.declined,
        can_offer_draw: game.can_offer(Player::Owner),
        level: game.level,
        level_from: game.level_from,
        pause: game.pause.clone(),
        outcome: game.outcome.clone(),
        options: game.options,
        score,
        chess: None,
        dama: None,
        tavla: None,
        go: None,
        darts: None,
        archery: None,
        bowling: None,
        pool: None,
        never: None,
        pong: None,
        created_at: game.created_at,
    };
    match &game.board {
        Board::Chess(c) => {
            let pos = c.position();
            let last = c.moves.last().and_then(|m| {
                let from = chess::parse_square(m.uci.get(0..2)?)?;
                let to = chess::parse_square(m.uci.get(2..4)?)?;
                Some(vec![from, to])
            });
            let legal = if owner_turn {
                pos.legal_moves()
                    .into_iter()
                    .map(|m| ChessMove {
                        from: m.from,
                        to: m.to,
                        promo: m.promo.map(|p| p.letter().to_string()),
                    })
                    .collect()
            } else {
                Vec::new()
            };
            let taken = |p: Player| c.captured(game.color_of(p)).into_iter().map(|ch| ch.to_string()).collect();
            out.chess = Some(ChessView {
                cells: pos.board.iter().map(|c| chess_cell(*c)).collect(),
                check: pos.king(pos.turn).filter(|_| pos.in_check(pos.turn)),
                last,
                moves: c.moves.iter().map(|m| m.san.clone()).collect(),
                legal,
                taken_by_owner: taken(Player::Owner),
                taken_by_engram: taken(Player::Engram),
                start: super::history::chess_start(),
                history: super::history::chess_frames(game, c),
            });
        }
        Board::Dama(d) => {
            let count = |p: Player| {
                let (m, k) = d.count(game.color_of(p));
                vec![m as u32, k as u32]
            };
            out.dama = Some(DamaView {
                cells: d.grid().iter().map(|c| dama_cell(*c)).collect(),
                last: d.moves.last().map(|m| m.path.clone()).unwrap_or_default(),
                moves: d.moves.iter().map(|m| m.text.clone()).collect(),
                legal: if owner_turn {
                    d.legal().into_iter().map(|s| DamaMove { path: s.path, taken: s.taken }).collect()
                } else {
                    Vec::new()
                },
                owner: count(Player::Owner),
                engram: count(Player::Engram),
                start: super::history::dama_start(),
                history: super::history::dama_frames(game, d),
            });
        }
        Board::Tavla(t) => {
            let me = game.color_of(Player::Owner);
            let them = me.other();
            out.tavla = Some(TavlaView {
                owner: t.board.side(me).to_vec(),
                engram: t.board.side(them).to_vec(),
                dice: t.dice.map(|d| d.to_vec()),
                left: t.left(),
                opening: t.opening.map(|d| d.to_vec()),
                hops: if owner_turn {
                    t.next_hops().iter().map(hop_view).collect()
                } else {
                    Vec::new()
                },
                pending: t.pending.iter().map(hop_view).collect(),
                last: t.moves.last().map(|m| TavlaLast {
                    by: game.player_of(m.by),
                    dice: m.dice.to_vec(),
                    hops: m.hops.iter().map(hop_view).collect(),
                }),
                pips: vec![t.board.pips(me), t.board.pips(them)],
                off: vec![t.board.off(me), t.board.off(them)],
                can_roll: owner_turn && t.dice.is_none(),
                can_confirm: owner_turn && t.complete(),
                chains: if owner_turn { chains(t) } else { Vec::new() },
                start: super::history::tavla_start(game),
                history: super::history::tavla_frames(game, t),
            });
        }
        Board::Go(g) => out.go = Some(go_view(game, g, owner_turn)),
        Board::Never(nv) => out.never = Some(super::never::view::view(game, nv)),
        _ => super::skillfacts::fill_view(game, &mut out),
    }
    out
}

fn go_view(game: &Game, g: &go::Go, owner_turn: bool) -> GoView {
    let me = game.color_of(Player::Owner);
    let them = me.other();
    let counted = g.scoring.is_some() || game.outcome.as_ref().is_some_and(|o| o.end == "score");
    let count = counted.then(|| {
        let c = g.count();
        let half = |h: u32| f64::from(h) / 2.0;
        GoCount {
            owner: half(c.halves_of(me)),
            engram: half(c.halves_of(them)),
            owner_area: if me == Color::Black { c.black } else { c.white },
            engram_area: if them == Color::Black { c.black } else { c.white },
            komi: f64::from(c.komi_halves) / 2.0,
            winner: game.player_of(c.winner()),
            margin: c.margin_halves().unsigned_abs() as f64 / 2.0,
            territory: c.territory.iter().map(|b| go_cell(*b)).collect(),
            dead: c.dead.clone(),
        }
    });
    GoView {
        size: g.size,
        cells: g.cells().into_iter().map(go_cell).collect(),
        last: g.moves.last().and_then(|m| m.at),
        ko: g.ko(),
        legal: if owner_turn && game.status != GameStatus::Over {
            g.legal()
        } else {
            Vec::new()
        },
        captures: vec![g.captured_by(me), g.captured_by(them)],
        passes: g.passes,
        komi: f64::from(crate::rules::minigames::GO_KOMI_HALVES) / 2.0,
        moves: g.moves.iter().map(|m| m.text.clone()).collect(),
        scoring: g.scoring.as_ref().map(|s| GoScoring {
            dead: s.dead.clone(),
            owner_accepted: s.accepted.contains(&me),
            engram_accepted: s.accepted.contains(&them),
        }),
        count,
        history: super::history::go_frames(game, g),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::minigames::{GameKind, Pause, Tried};

    fn named(lang: Lang) -> Named<'static> {
        Named { person: "Ege", lang }
    }

    #[test]
    fn tavla_facts_give_the_dice_the_board_from_the_engrams_side_the_bar_and_the_pips() {
        let mut g = Game::fresh(GameKind::Tavla, Color::White, Player::Owner, 0);
        if let Board::Tavla(t) = &mut g.board {
            t.turn = Color::Black;
            t.dice = Some([6, 1]);
        }
        let text = turn_text(&g, &Score::default(), &named(Lang::Tr));
        for part in [
            "Ege ile başlattığın tavla oyunu sürüyor.",
            "Hamle sırası sende.",
            "Zarlar: 6 ve 1.",
            "24:+2",
            "Barda: senin 0",
            "Pip sayısı: senin 167, Ege 167.",
            "Skor (tavla): sen 0, Ege 0, berabere 0.",
        ] {
            assert!(text.contains(part), "{part}\n{text}");
        }
        assert!(!text.contains("taşlarla"), "tavla has no colours to name");
        let en = turn_text(&g, &Score::default(), &named(Lang::En));
        assert!(
            en.contains("Dice: 6 and 1.") && en.contains("The game of backgammon you started with Ege is going on."),
            "{en}"
        );
    }

    #[test]
    fn dama_facts_name_the_pieces_the_tried_move_and_the_pause() {
        let mut g = Game::fresh(GameKind::Dama, Color::White, Player::Owner, 0);
        g.tried = Some(Tried {
            text: "a6-a7".into(),
            reason: reason_code(GameWords::Backward),
        });
        g.status = GameStatus::Paused;
        g.pause = Some(Pause {
            by: PauseBy::Need,
            need: Some("hunger".into()),
        });
        let text = turn_text(&g, &Score::default(), &named(Lang::Tr));
        for part in [
            "Sen siyah taşlarla oynuyorsun, Ege beyaz taşlarla.",
            "Açlığın acil hale geldi ve oyun duraklatıldı.",
            "Son denediğin hamle (a6-a7) geçersizdi: taş geri gidemez.",
            "sende 16 taş ve 0 dama",
            "w beyaz taş",
        ] {
            assert!(text.contains(part), "{part}\n{text}");
        }
        let note = note_line(&g, &named(Lang::En));
        assert_eq!(note, "The game of Turkish draughts I started with Ege is going on. The game is paused.");
    }

    #[test]
    fn the_level_is_a_plain_fact_on_every_turn_once_stated_and_absent_before() {
        let mut g = Game::fresh(GameKind::Chess, Color::White, Player::Owner, 0);
        let none = turn_text(&g, &Score::default(), &named(Lang::Tr));
        assert!(!none.contains("seviye"), "{none}");
        g.set_level(crate::minigames::level::Level::Advanced, crate::minigames::level::LevelFrom::Engram)
            .unwrap();
        let tr = turn_text(&g, &Score::default(), &named(Lang::Tr));
        assert!(tr.contains("Bu oyun için belirttiğin seviye: İleri."), "{tr}");
        assert_eq!(
            g.set_level(crate::minigames::level::Level::Master, crate::minigames::level::LevelFrom::Engram),
            Err(crate::minigames::level::Level::Advanced)
        );
        let mut d = Game::fresh(GameKind::Dama, Color::White, Player::Owner, 0);
        d.set_level(crate::minigames::level::Level::Beginner, crate::minigames::level::LevelFrom::Earlier)
            .unwrap();
        let en = turn_text(&d, &Score::default(), &named(Lang::En));
        assert!(
            en.contains("The level for this game: Beginner (from the previous game of Turkish draughts)."),
            "{en}"
        );
        for advice in ["play like", "should", "gibi oyna", "olmalı"] {
            assert!(!tr.contains(advice) && !en.contains(advice), "{advice}");
        }
    }

    #[test]
    fn go_facts_give_the_rules_the_board_the_captures_the_ko_and_in_scoring_the_marking_and_the_count() {
        let mut g = Game::fresh(GameKind::Go, Color::Black, Player::Owner, 0);
        g.configure(crate::minigames::GameOptions { start: None, size: Some(9) });
        if let Board::Go(b) = &mut g.board {
            *b = go::Go::from_rows(
                &[
                    ".........",
                    ".........",
                    ".........",
                    ".........",
                    ".XO......",
                    "X.XO.....",
                    ".XO......",
                    ".........",
                    ".........",
                ],
                Color::White,
            );
            b.play("B4", Color::White).unwrap();
        }
        let tr = turn_text(&g, &Score::default(), &named(Lang::Tr));
        for part in [
            "Seçenek: 9×9 tahta.",
            "Sen beyaz taşlarla oynuyorsun, Ege siyah taşlarla.",
            "Kurallar: 9×9 tahta; alan sayımı (taşlar ve çevrelenmiş boş noktalar), beyaza 7,5 komi; pozisyonel süper-ko; intihar yasak. Siyah önce oynar.",
            "Tahta (X siyah, O beyaz, . boş nokta; sütunlarda I harfi yoktur ve 1. sıra alttadır):",
            "4 X O . O . . . . .",
            "Alınan taşlar: senin aldığın 1, Ege adlı oyuncunun aldığı 0.",
            "Son hamlende B4 oynadın.",
        ] {
            assert!(tr.contains(part), "{part}\n{tr}");
        }
        assert!(!tr.contains("Ko:"), "the ko line is for the side that cannot retake");
        let en = turn_text(&g, &Score::default(), &named(Lang::En));
        assert!(en.contains("7.5 komi to white") && en.contains("Stones captured: 1 by you, 0 by Ege."), "{en}");
        let table = board_view(&g);
        assert_eq!(
            (table.mine, table.theirs),
            (vec![1], vec![0]),
            "the table's lids: the engram's captures, then the owner's"
        );
        let mut mine = g.clone();
        mine.owner_color = Color::White;
        let ko = turn_text(&mine, &Score::default(), &named(Lang::Tr));
        assert!(ko.contains("Ko: bu hamlede C4 noktasına taş konamaz."), "{ko}");
        if let Board::Go(b) = &mut g.board {
            b.play("pass", Color::Black).unwrap();
            b.play("pass", Color::White).unwrap();
            b.scoring = Some(go::Scoring {
                dead: vec![go::parse_point("A4", 9).unwrap()],
                accepted: vec![Color::Black],
            });
        }
        let scoring = turn_text(&g, &Score::default(), &named(Lang::Tr));
        for part in [
            "Oyun iki pasla puanlama aşamasında.",
            "Ölü işaretli taşlar: senin yok; Ege adlı oyuncunun A4.",
            "Bu işaretle sayım: sen ",
            "Ege bu işareti kabul etti.",
        ] {
            assert!(scoring.contains(part), "{part}\n{scoring}");
        }
        let listed = legal_texts(&g);
        assert_eq!(&listed[..2], ["accept", "resume"]);
        assert!(
            listed.contains(&"alive A4".to_string()) && listed.contains(&"dead B4".to_string()),
            "{listed:?}"
        );
        for advice in ["should", "olmalı", "öneri", "best"] {
            assert!(!scoring.contains(advice), "{advice}");
        }
        assert_eq!(halves(147, Lang::Tr), "73,5");
        assert_eq!(halves(147, Lang::En), "73.5");
        assert_eq!(halves(12, Lang::En), "6");
    }

    #[test]
    fn the_legal_list_names_every_move_in_the_games_own_notation() {
        let g = Game::fresh(GameKind::Chess, Color::Black, Player::Owner, 0);
        let all = legal_texts(&g);
        assert_eq!(all.len(), 20);
        assert!(all.contains(&"Nf3".to_string()) && all.contains(&"e4".to_string()));
        let d = Game::fresh(GameKind::Dama, Color::White, Player::Owner, 0);
        assert!(legal_texts(&d).contains(&"a3-a4".to_string()));
    }
}
