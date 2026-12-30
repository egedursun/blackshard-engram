//! The camp's state in the life engine (kamp.rs): what the camp serves a request with, the fire lit by the engram and
//! dying down after it leaves, and whether the engram came to the camp of its own choice.

use super::life::{Act, Phase};
use super::{Out, Stage, AGENT};
use crate::kamp::{self, Camp};
use crate::layout::Item;
use crate::life;
use crate::protocol::{Point, ServerEvent};

impl Stage {
    /// A camp copy picked for a request: the variant the camp serves it with. A meal asked without a grill dish gets
    /// one (the trout at the fishing deck); a drink without one the cooler holds gets one; a fire pastime lights the
    /// fire first when it is out.
    pub(crate) fn kamp_variant(&mut self, act: &mut Act, copy: &Item, now: i64) {
        let kind = act.kind.name;
        if kind == crate::choices::EAT && copy.item == kamp::FISHING {
            act.variant = Some(kamp::TROUT);
            return;
        }
        if matches!(kind, crate::choices::EAT | "drink") && !act.variant.is_some_and(|v| kamp::serves(kind, Some(v)) && v != kamp::TROUT) {
            let offered: Vec<(&'static str, u64)> = if kind == crate::choices::EAT {
                kamp::GRILL_MEALS.iter().map(|m| (*m, 1)).collect()
            } else {
                kamp::cooler_drinks()
                    .into_iter()
                    .map(|b| (b, crate::rules::beverages::weight(b).max(1)))
                    .collect()
            };
            act.variant = self.life.rng.weighted(&offered);
            return;
        }
        if kind == kamp::MARSHMALLOW || kind == kamp::GUITAR {
            act.variant = (!self.life.camp.burning(now)).then_some(kamp::LIGHT);
        }
    }

    /// A variant the camp serves for a kind asked at a camp place by name.
    pub(crate) fn kamp_pick(&mut self, kind: &str, place: Option<&str>) -> Option<&'static str> {
        if kind == crate::choices::EAT && place == Some(kamp::FISHING) {
            return Some(kamp::TROUT);
        }
        let offered: Vec<(&'static str, u64)> = match kind {
            crate::choices::EAT => kamp::GRILL_MEALS.iter().map(|m| (*m, 1)).collect(),
            "drink" => kamp::cooler_drinks()
                .into_iter()
                .map(|b| (b, crate::rules::beverages::weight(b).max(1)))
                .collect(),
            _ => return None,
        };
        self.life.rng.weighted(&offered)
    }

    /// When a camp move that lights the fire starts: the fire is lit from the strike of the match.
    pub(crate) fn kamp_started(&mut self, act: &Act, start: i64, out: &mut Out) {
        let Some(copy) = act.copy.filter(|c| kamp::at_kamp(c)) else { return };
        if !act.engine {
            self.life.camp.chosen = true;
        }
        if act.variant != Some(kamp::LIGHT) {
            return;
        }
        let anim = life::act_anim(act.kind.name, act.variant, Some(copy));
        let Some(light) = kamp::light_ms(&anim, self.walk_of(act)) else { return };
        self.life.camp = Camp {
            lit_at: Some(start + self.scaled(light)),
            left_at: None,
            chosen: self.life.camp.chosen,
        };
        out.events.push(ServerEvent::Camp(self.life.camp.view()));
    }

    /// Each life tick: when the engram is no longer in the camp, the fire starts to die down and the camp forgets
    /// that the engram chose to be there; once the fire is out, it is forgotten.
    pub(crate) fn kamp_tick(&mut self, now: i64, out: &mut Out) {
        let at = self.actors.get(AGENT).map_or(Point { x: 0.0, y: 0.0 }, |a| a.position(now));
        let inside = kamp::here(at)
            || self
                .life
                .running
                .as_ref()
                .is_some_and(|a| a.copy.is_some_and(kamp::at_kamp) && !matches!(a.phase, Phase::Walking { .. }));
        if inside {
            return;
        }
        let mut c = self.life.camp;
        c.chosen = false;
        if c.lit_at.is_some() && c.left_at.is_none() {
            c.left_at = Some(now);
        }
        if c.out_at().is_some_and(|o| now >= o) {
            c = Camp::default();
        }
        if c != self.life.camp {
            let told = c.view() != self.life.camp.view();
            self.life.camp = c;
            if told {
                out.events.push(ServerEvent::Camp(c.view()));
            }
        }
    }

    /// A camp coffee meets thirst as well (the owner's decision).
    pub(crate) fn kamp_quench(&mut self, act: &Act) {
        if !kamp::quenches(act.kind.name, act.copy) {
            return;
        }
        if let Some(n) = crate::needs::index("thirst") {
            let full = self.rules.need_full as f64;
            self.life.needs.values[n] = full.max(self.life.needs.values[n]);
        }
    }
}
