use crate::protocol::Physique;
use crate::rules::spa;
use crate::rules::wardrobe::{BAREFOOT, COLOURS, NO_SOCKS};
use crate::wardrobe::{drawable, legacy, validate, Look, Worn};
use rusqlite::{params, Connection, OptionalExtension};

pub const KEPT_EXTRAS: [&str; 3] = ["watch", "earrings", "necklace"];

pub fn wearing(look: &Look) -> bool {
    [&look.one_piece, &look.top, &look.bottom]
        .into_iter()
        .any(|w| w.as_ref().is_some_and(|w| spa::is_swimwear(&w.piece)))
}

fn worn(piece: &str, colour: Option<&str>) -> Worn {
    Worn {
        piece: piece.to_string(),
        colour: colour.map(str::to_string),
        pattern: "plain".to_string(),
        tone: None,
    }
}

pub fn into_swimwear(look: &Look, roll: &mut dyn FnMut(usize) -> usize) -> Option<Look> {
    let colour = COLOURS[roll(COLOURS.len())].id;
    let mut next = look.clone();
    next.outer = None;
    next.head = None;
    next.eyewear = None;
    next.extras.retain(|w| KEPT_EXTRAS.contains(&w.piece.as_str()));
    next.socks = worn(NO_SOCKS, None);
    next.shoes = worn(BAREFOOT, None);
    match look.body.unwrap_or(Physique::Male) {
        Physique::Female => {
            next.top = None;
            next.bottom = None;
            next.one_piece = Some(worn(spa::SUIT, Some(colour)));
        }
        Physique::Male => {
            let shorts = COLOURS[roll(COLOURS.len())].id;
            next.one_piece = None;
            next.top = Some(worn(spa::SWIM_TOP, Some(colour)));
            next.bottom = Some(worn(spa::SWIM_BOTTOM, Some(shorts)));
        }
    }
    (validate(&next).is_ok() && drawable(&next)).then_some(next)
}

pub fn dry_or_default(dry: Option<&Look>, look: &Look) -> Look {
    match dry.filter(|d| !wearing(d) && validate(d).is_ok() && drawable(d)) {
        Some(d) => d.clone(),
        None => {
            let mut back = legacy(look.body.unwrap_or(Physique::Male));
            back.body = look.body;
            back.build = look.build.clone();
            back.skin = look.skin.clone();
            back.eyes = look.eyes.clone();
            back.hair = look.hair.clone();
            back.beard = look.beard.clone();
            back
        }
    }
}

pub fn dry_of(conn: &Connection, world: i64) -> rusqlite::Result<Option<Look>> {
    let text: Option<Option<String>> = conn
        .query_row("SELECT dry FROM world_looks WHERE world_id = ?1", [world], |r| r.get(0))
        .optional()?;
    Ok(text
        .flatten()
        .and_then(|t| serde_json::from_str::<Look>(&t).ok())
        .filter(|l| validate(l).is_ok()))
}

pub fn keep_dry(conn: &Connection, world: i64, dry: Option<&Look>, at: i64) -> rusqlite::Result<()> {
    match dry {
        Some(d) => {
            let text = serde_json::to_string(d).map_err(|_| rusqlite::Error::InvalidQuery)?;
            conn.execute(
                "INSERT INTO world_looks (world_id, look, updated_at, dry) VALUES (?1, ?2, ?3, ?2) ON CONFLICT(world_id) DO UPDATE SET dry = excluded.dry",
                params![world, text, at],
            )?;
        }
        None => {
            conn.execute("UPDATE world_looks SET dry = NULL WHERE world_id = ?1", [world])?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_clothes_worn_before_swimming_survive_a_restart() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("w.db");
        crate::db::private_file(&path).unwrap();
        let conn = Connection::open(&path).unwrap();
        crate::db::migrate(&conn, Some(&path), crate::db::MIGRATIONS).unwrap();
        conn.execute_batch(
            "INSERT INTO connections (id, name, base_url, mcp_token_hash, created_at) VALUES (1, 'c', 'http://x', 'h', 1);
             INSERT INTO worlds (id, connection_id, person_id, settings, created_at) VALUES (1, 1, 'venera', '{}', 1);",
        )
        .unwrap();
        let mut dry = legacy(Physique::Female);
        dry.body = Some(Physique::Female);
        assert_eq!(dry_of(&conn, 1).unwrap(), None);
        keep_dry(&conn, 1, Some(&dry), 5).unwrap();
        assert_eq!(dry_of(&conn, 1).unwrap(), Some(dry.clone()));
        let wet = into_swimwear(&dry, &mut |_| 0).unwrap();
        crate::wardrobe::choose(&conn, 1, &wet, 6).unwrap();
        assert_eq!(
            dry_of(&conn, 1).unwrap(),
            Some(dry.clone()),
            "putting the swimsuit on keeps the clothes to change back into"
        );
        assert!(wearing(&crate::wardrobe::chosen(&conn, 1).unwrap().unwrap()));
        keep_dry(&conn, 1, None, 7).unwrap();
        assert_eq!(dry_of(&conn, 1).unwrap(), None);
    }

    #[test]
    fn the_engine_never_picks_swimwear_on_its_own() {
        for body in [Physique::Female, Physique::Male] {
            let mut dry = legacy(body);
            dry.body = Some(body);
            let all = crate::wardrobe::picks(&dry);
            assert!(!all.is_empty());
            assert!(all.iter().all(|l| !wearing(l)), "{body:?}");
            let wet = into_swimwear(&dry, &mut |_| 0).unwrap();
            assert!(
                crate::wardrobe::picks(&wet).iter().all(|l| !wearing(l)),
                "{body:?}: from swimwear it picks dry clothes"
            );
        }
    }

    #[test]
    fn swimwear_follows_the_body_and_keeps_only_what_goes_in_the_water() {
        for body in [Physique::Female, Physique::Male] {
            let mut dry = legacy(body);
            dry.body = Some(body);
            let wet = into_swimwear(&dry, &mut |_| 0).unwrap();
            assert!(wearing(&wet) && !wearing(&dry));
            assert_eq!((wet.shoes.piece.as_str(), wet.socks.piece.as_str()), (BAREFOOT, NO_SOCKS));
            assert!(wet.head.is_none() && wet.eyewear.is_none() && wet.outer.is_none());
            match body {
                Physique::Female => assert_eq!(wet.one_piece.as_ref().map(|w| w.piece.as_str()), Some(spa::SUIT)),
                Physique::Male => assert_eq!(
                    (wet.top.as_ref().map(|w| w.piece.as_str()), wet.bottom.as_ref().map(|w| w.piece.as_str())),
                    (Some(spa::SWIM_TOP), Some(spa::SWIM_BOTTOM))
                ),
            }
            assert_eq!(
                (wet.hair.clone(), wet.skin.clone(), wet.build.clone()),
                (dry.hair.clone(), dry.skin.clone(), dry.build.clone())
            );
        }
    }
}
