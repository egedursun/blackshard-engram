use super::life::Phase;
use super::{asleep_agent, Actor, Stage};
use crate::here::{Doing, Fleet, Opponent, Robot, RobotDoing, Seen, Waiting};
use crate::layout::house;
use crate::protocol::Point;
use crate::rules::AGENT;

fn walking(a: &Actor, now: i64) -> Option<Point> {
    a.walk.as_ref().filter(|w| now < w.start + w.duration).and_then(|w| w.path.last().copied())
}

fn copy_id(st: &Stage, a: &Actor) -> Option<&'static str> {
    a.playing.as_ref().and_then(|p| p.copy).map(|c| st.copies[c].id)
}

impl Stage {
    fn robot_seen(&self, id: &str, a: &Actor, now: i64) -> Robot {
        let errand = self
            .life
            .errands
            .iter()
            .find(|e| e.aid == id && matches!(e.phase, super::chores::Errand::Working { .. }));
        let doing = if let Some(e) = errand {
            RobotDoing::Working(e.copy.id.as_str())
        } else if walking(a, now).is_some() {
            RobotDoing::Walking
        } else if a.approval.is_some() {
            RobotDoing::Approval
        } else if let Some(id) = copy_id(self, a) {
            RobotDoing::Working(id)
        } else if let Some(id) = a.playing.as_ref().and_then(|p| p.seat) {
            RobotDoing::Playing(id)
        } else if a.queued.is_some() {
            RobotDoing::Waiting
        } else {
            RobotDoing::Standing
        };
        Robot {
            title: a.title.clone(),
            at: a.position(now),
            doing,
            bay: a.dock,
            job: a.job.is_some() && a.back.is_none(),
        }
    }

    fn fleet(&self, now: i64) -> Fleet {
        let opponent = self
            .life
            .opponent
            .as_ref()
            .filter(|_| self.life.partner.is_none())
            .and_then(|aid| self.actors.get(aid))
            .and_then(|a| {
                Some(Opponent {
                    bay: a.dock?,
                    item: self.life.running.as_ref().and_then(|r| r.copy).map(|c| c.id.as_str())?,
                    seated: a.playing.as_ref().is_some_and(|p| p.seat.is_some()),
                })
            });
        Fleet {
            bays: self.docks.len(),
            idle: self.docks.iter().filter(|d| d.occupied).count(),
            opponent,
            mops: self.mops_seen(now),
            drones: self.drones_seen(now),
        }
    }

    fn waiting(&self) -> Waiting {
        Waiting {
            since: self.life.running.as_ref().and_then(|a| match a.phase {
                Phase::Running { start, .. } => Some(start),
                _ => None,
            }),
            queue: self.life.queue.iter().map(|a| (a.kind.name, a.variant)).collect(),
        }
    }

    fn showing(&self) -> Option<crate::here::Showing> {
        let act = self.life.running.as_ref().filter(|a| matches!(a.phase, Phase::Running { .. }))?;
        let show = act.watch.clone()?;
        let beside = self
            .life
            .partner
            .and(self.life.opponent.as_ref())
            .and_then(|aid| self.actors.get(aid))
            .filter(|a| a.playing.as_ref().is_some_and(|p| p.seat.is_some()))
            .and_then(|a| a.dock);
        Some(crate::here::Showing {
            show,
            row: act.copy.and_then(crate::cinema::row_of),
            beside,
        })
    }

    fn singing(&self) -> Option<crate::here::Singing> {
        let act = self.life.running.as_ref().filter(|a| matches!(a.phase, Phase::Running { .. }))?;
        let sung = self.sung_of(act)?;
        let listeners = self
            .life
            .listeners
            .iter()
            .filter_map(|(aid, _)| self.actors.get(aid))
            .filter(|a| a.playing.as_ref().is_some_and(|p| p.seat.is_some()))
            .count();
        Some(crate::here::Singing { sung, listeners })
    }

    pub(crate) fn seen(&self, now: i64) -> Seen {
        let mut robots: Vec<(&String, Robot)> = self
            .actors
            .iter()
            .filter(|(_, a)| a.robot)
            .map(|(id, a)| (id, self.robot_seen(id, a, now)))
            .collect();
        robots.sort_by(|a, b| a.0.cmp(b.0));
        let robots: Vec<Robot> = robots.into_iter().map(|(_, r)| r).collect();
        let Some(agent) = self.actors.get(AGENT) else {
            return Seen {
                robots,
                fleet: self.fleet(now),
                ..asleep(now)
            };
        };
        let at = agent.position(now);
        let act = self.life.running.as_ref();
        let act_item = act.and_then(|a| a.copy).map(|i| i.id.as_str());
        let playing = agent.playing.as_ref();
        // On the tablet (outside the house): the body plays the tablet over what it holds, or a game at a station seat,
        // so the facts say so, at the place it sits, lies or stands, with the game while its board is up.
        let tablet = playing.filter(|p| p.id == super::tablet::TABLET || p.id.starts_with(&format!("{}.", super::tablet::SEAT_MOVE)));
        let (doing, item) = if let Some(to) = walking(agent, now) {
            let goal = act.filter(|a| matches!(a.phase, Phase::Walking { .. })).and(act_item);
            (Doing::Walking { to: Some(to) }, goal)
        } else if let Some(p) = tablet {
            let game = self.life.board.as_ref().and_then(|b| crate::minigames::GameKind::parse(&b.game));
            let on_game = self.tablet_of(&super::tablet::Owner::Game) || p.id.starts_with(super::tablet::SEAT_MOVE);
            (Doing::Tablet(game.filter(|_| on_game)), p.item)
        } else if playing.is_none() && self.tablet.due.as_ref().is_some_and(|d| now < d.at) {
            // Putting the tablet away (and picking up what was set down) before the held activity goes on.
            (Doing::Tablet(None), act_item)
        } else if let Some((a, k)) = act.zip(self.dance_stop(now)) {
            let start = match a.phase {
                Phase::Running { start, .. } => start,
                _ => now,
            };
            let song = a
                .variant
                .and_then(|v| crate::dance::played(v, now - start).last().copied().or_else(|| crate::music::track(v)));
            let item = a.copy.and_then(|c| crate::life::stop_items(a.kind.name, c).get(k).map(|i| i.id.as_str()));
            (Doing::Dancing(a.kind.name, song.map(|t| t.id.as_str()), k), item)
        } else if let Some(a) = act.filter(|a| matches!(a.phase, Phase::Running { .. })) {
            let food = a.variant.filter(|v| {
                crate::choices::moves(a.kind.name, v) && (crate::rules::snacks::snack_of(v).is_some() || crate::rules::meals::meal_of(v).is_some())
            });
            let sip = a.variant.filter(|v| crate::text::here::doing_named(a.kind.name, v).is_some());
            let dressing = a.wear.as_ref().filter(|d| !d.beats.is_empty());
            let cabin = a.copy.is_some_and(|c| c.item == crate::rules::spa::CABIN);
            let cooked = food.filter(|_| crate::cooking::studio_copy(a.copy) && crate::rules::cooking::on_menu(food.unwrap_or_default()));
            let kafe = a
                .variant
                .zip(a.copy.and_then(|c| crate::kafe::table_section(Some(c.id.as_str()))))
                .filter(|_| a.copy.is_some_and(|c| crate::kafe::seat_serves(c, a.kind.name)));
            let park = a.variant.filter(|_| crate::park::served(a.kind.name, a.variant, a.copy));
            let plaj = crate::plaj::served(a.kind.name, a.variant, a.copy).then(|| a.variant.unwrap_or_default());
            let kamp = crate::kamp::served(a.kind.name, a.variant, a.copy);
            let doing = match (food, sip) {
                _ if kamp => Doing::Kamp(a.kind.name, a.variant.unwrap_or_default()),
                _ if park.is_some() => Doing::Park(a.kind.name, park.unwrap_or_default()),
                _ if plaj.is_some() => Doing::Plaj(a.kind.name, plaj.unwrap_or_default()),
                _ if kafe.is_some() => {
                    let (id, section) = kafe.unwrap_or_default();
                    Doing::Kafe(a.kind.name, id, section)
                }
                _ if cooked.is_some() => Doing::Cooking(cooked.unwrap_or_default(), !self.mid_cook(a, now)),
                _ if dressing.is_some_and(|d| d.restyle()) && cabin => Doing::Life(crate::rules::spa::RESTYLING_CABIN),
                _ if dressing.is_some() && cabin => Doing::Life(crate::rules::spa::DRESSING_CABIN),
                _ if dressing.is_some_and(|d| d.restyle()) => Doing::Life(crate::rules::wardrobe::RESTYLING),
                _ if dressing.is_some() => Doing::Life(crate::rules::wardrobe::DRESSING),
                (Some(f), _) => Doing::Eating(f),
                (None, Some(v)) => Doing::Drinking(a.kind.name, v),
                (None, None) if a.kind.name == crate::life::MUSIC && a.variant.and_then(crate::music::track).is_some() => Doing::Music(
                    a.variant.and_then(crate::music::track).map(|t| t.id.as_str()).unwrap_or_default(),
                    crate::life::music_spot(a.copy.map(|c| c.id.as_str())),
                ),
                (None, None) if a.kind.name == crate::life::MUSIC && a.copy.is_some_and(|c| c.item == crate::rules::music::RECORD) => {
                    Doing::Life(crate::rules::music::RECORD_MOVE)
                }
                (None, None) if a.kind.name == crate::life::MUSIC && a.copy.is_some_and(|c| c.item == crate::rules::karaoke::JUKEBOX) => {
                    Doing::Life(crate::rules::music::JUKEBOX_MOVE)
                }
                (None, None) if a.kind.name == crate::rules::spa::MASSAGE && a.variant == Some(crate::rules::spa::CHAIR) => {
                    Doing::Life(crate::rules::spa::CHAIR_MOVE)
                }
                (None, None) if a.kind.name == crate::rules::spa::MASSAGE && !super::life::robot_side(a) => Doing::Life(crate::rules::spa::ALONE),
                (None, None) if crate::galeri::is_kind(a.kind.name) => Doing::Galeri(a.kind.name, a.variant),
                (None, None) if crate::plaj::in_water(a.kind.name, a.variant) => Doing::Life(crate::plaj::SWIM_MOVE),
                (None, None) if a.kind.name == crate::life::READ && a.copy.is_some_and(|c| crate::plaj::at_plaj(c) && c.item == crate::plaj::LOUNGER) => {
                    Doing::Life("read.plaj_lounger")
                }
                (None, None) => Doing::Life(a.kind.name),
            };
            (doing, act_item)
        } else if playing.is_some_and(|p| p.id == crate::life::CRYO_IN) {
            (Doing::Cryo, house().copies_of(crate::rules::AGENT_HOME).next().map(|i| i.id.as_str()))
        } else if let Some(seat) = playing.and_then(|p| p.seat) {
            (Doing::Sitting, Some(seat))
        } else if let Some(id) = copy_id(self, agent) {
            (Doing::Using, Some(id))
        } else {
            (Doing::Standing, None)
        };
        Seen {
            at,
            doing,
            item,
            robots,
            drunk: self.drunk_level(now),
            books: self.life.books.clone(),
            works: self.life.works.clone(),
            garden: self.life.garden.clone(),
            garden_at: self.lnow(now),
            screenings: self.life.screenings.clone(),
            showing: self.showing(),
            singing: self.singing(),
            chores: Vec::new(),
            taken: Vec::new(),
            fleet: self.fleet(now),
            waiting: self.waiting(),
        }
    }
}

pub fn asleep(now: i64) -> Seen {
    let view = asleep_agent(now);
    Seen {
        at: view.at,
        doing: Doing::Cryo,
        item: view.animation.and_then(|a| a.item).and_then(|id| house().item(&id)).map(|i| i.id.as_str()),
        robots: Vec::new(),
        drunk: 0,
        books: Vec::new(),
        works: crate::hobby::Works::default(),
        garden: crate::greenhouse::Garden::default(),
        garden_at: 0,
        screenings: Vec::new(),
        showing: None,
        singing: None,
        chores: Vec::new(),
        taken: Vec::new(),
        fleet: docked(),
        waiting: Waiting::default(),
    }
}

fn docked() -> Fleet {
    let bays = house().copies_of(crate::rules::ROBOT_HOME).count();
    Fleet {
        bays,
        idle: bays,
        opponent: None,
        mops: Vec::new(),
        drones: crate::body::drones::docked_seen(),
    }
}

pub fn seen_in(stages: &std::collections::HashMap<i64, Stage>, world: i64, now: i64) -> Seen {
    match stages.get(&world) {
        Some(st) => st.seen(now),
        None => asleep(now),
    }
}

#[cfg(test)]
mod tests {
    use super::super::{Settings, Walk};
    use super::*;
    use crate::layout::point;
    use crate::rules::RULES;

    fn stand(id: &str) -> Point {
        point(house().item(id).unwrap().stand)
    }

    #[test]
    fn the_stage_tells_where_the_agent_is_and_which_robots_share_its_room() {
        let mut st = Stage::new(RULES, Settings::defaults(&RULES));
        let seen = st.seen(1_000);
        assert_eq!(crate::here::region(seen.at), "yatak");
        assert_eq!(seen.doing, Doing::Standing);
        let mut walker = Actor::new(true, stand("washbasin_1"));
        walker.title = Some("Raporları derle".into());
        walker.walk = Some(Walk {
            path: vec![stand("washbasin_1"), stand("toilet_1")],
            start: 0,
            duration: 10_000,
            hold: 0,
            jump: false,
            turn: 0,
        });
        st.actors.insert("robot:b".into(), walker);
        let mut idle = Actor::new(true, stand("hacker_station_1"));
        idle.queued = Some("hacker_station");
        st.actors.insert("robot:a".into(), idle);
        if let Some(agent) = st.actors.get_mut(AGENT) {
            agent.at = stand("shower_1");
        }
        let seen = st.seen(1_000);
        assert_eq!(crate::here::region(seen.at), "banyo");
        assert_eq!(seen.robots.len(), 2);
        assert_eq!(seen.robots[0].doing, RobotDoing::Waiting);
        assert_eq!(seen.robots[1].doing, RobotDoing::Walking);
        let lines = crate::here::lines(
            &seen,
            &crate::wardrobe::legacy(crate::protocol::Physique::Female),
            &crate::calendar::calendar_at(1_000, None),
            &RULES,
        );
        assert!(lines.tr.iter().any(|l| l == "Odadaki robotlar: “Raporları derle”: yürüyor."), "{:?}", lines.tr);
        assert_eq!(st.seen(20_000).robots[1].doing, RobotDoing::Standing);
    }

    #[test]
    fn on_the_tablet_outside_the_facts_say_the_game_or_the_tablet_at_the_place_it_is_held() {
        let mut seen = seen_in(&std::collections::HashMap::new(), 1, 1_000);
        seen.at = point(house().item("park_bench_1").unwrap().stand);
        seen.item = Some("park_bench_1");
        let look = crate::wardrobe::legacy(crate::protocol::Physique::Female);
        let when = crate::calendar::calendar_at(1_000, None);
        seen.doing = Doing::Tablet(Some(crate::minigames::GameKind::Chess));
        let lines = crate::here::lines(&seen, &look, &when, &RULES);
        assert_eq!(lines.tr[0], "Şu an tabletimde satranç oynuyorum.");
        assert_eq!(lines.en[0], "Right now I am playing chess on my tablet.");
        assert!(lines.en[1].contains("Next to me: park bench."), "{:?}", lines.en);
        seen.doing = Doing::Tablet(None);
        let lines = crate::here::lines(&seen, &look, &when, &RULES);
        assert_eq!(lines.tr[0], "Şu an tabletimi kullanıyorum.");
        assert_eq!(lines.en[0], "Right now I am using my tablet.");
    }

    #[test]
    fn a_world_without_a_stage_sleeps_in_the_cryo_pod() {
        let seen = seen_in(&std::collections::HashMap::new(), 1, 1_000);
        assert_eq!(seen.doing, Doing::Cryo);
        assert_eq!(crate::here::region(seen.at), "yatak");
        let lines = crate::here::lines(
            &seen,
            &crate::wardrobe::legacy(crate::protocol::Physique::Male),
            &crate::calendar::calendar_at(1_000, None),
            &RULES,
        );
        assert_eq!(lines.tr[0], "Şu an kriyo kapsülündeyim.");
        assert_eq!(lines.en[1], "I am in the bedroom. Next to me: cryo pod.");
    }
}
