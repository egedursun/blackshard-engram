use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use collective_protocol::api::MICRO_PER_CREDIT as C;
use collective_protocol::conversations::{owner_share, SentBy, REPLY_TRAFFIC_HOLD_MICRO};
use collective_protocol::offers::{Offer, OfferAccept, OfferAccepted, OfferCause, OfferDeliver, OfferLetter, OfferMake, OfferState, Offers};
use serde_json::{json, Value};

use super::letters::Letter;
use super::offers::{self, Accepting};
use super::testkit::{self, Fake};
use super::threads::{self, NewTracked, Thread};

pub(crate) const CONVERSATION: &str = "c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0";
pub(crate) const OTHER: &str = "c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1";

pub(crate) fn hex(n: usize) -> String {
    format!("{n:032x}")
}

pub(crate) fn wire(id: &str, conversation: &str, owner: &str, caller: &str, state: OfferState, price: i64, updated: i64) -> Offer {
    Offer {
        id: id.into(),
        conversation: conversation.into(),
        owner: owner.into(),
        caller: caller.into(),
        specters: vec!["expert".into()],
        price_micro: price,
        delivery_hours: 24,
        state,
        created_at: updated,
        expires_at: collective_protocol::offers::expiry_of(updated),
        accepted_at: None,
        deadline_at: None,
        closed_at: None,
        accept_message: None,
        delivered_message: None,
        delivered_reply: None,
        accepted_by: None,
        cause: None,
        updated_at: updated,
    }
}

#[test]
fn every_state_has_its_name_and_an_offer_letter_rides_apart_from_the_files() {
    for state in [OfferState::Open, OfferState::Accepted, OfferState::Delivered, OfferState::Declined, OfferState::Withdrawn, OfferState::Expired, OfferState::Refunded, OfferState::Abandoned, OfferState::Unknown] {
        assert_eq!(serde_json::to_value(state).unwrap(), json!(offers::state_name(state)));
    }
    let letter = OfferLetter { id: hex(1), spec: "## İş\nTestleri düzelt.".into(), price_micro: 2 * C, delivery_hours: 5, expires_at: 9 };
    let mut sent = Letter::text("Teklifim ekte.");
    sent.head.files.push(super::letters::FileHead { name: "notlar.txt".into(), mime: "text/plain".into(), size: 3, kind: None });
    sent.files.push(b"abc".to_vec());
    offers::put_letter(&mut sent, &letter).unwrap();
    assert_eq!(sent.head.files[1].kind.as_deref(), Some(collective_protocol::offers::FILE_KIND));
    assert_eq!(sent.head.files[1].name, collective_protocol::offers::FILE_NAME);
    let bad = OfferLetter { price_micro: 0, ..letter.clone() };
    offers::put_letter(&mut sent, &bad).unwrap();
    let (rest, found) = offers::take_letter(&Letter::decode(&sent.encode().unwrap()).unwrap());
    assert_eq!(found, vec![letter], "only a sound offer letter is read, and never as a file");
    assert_eq!((rest.head.text.as_str(), rest.files.len(), rest.head.files[0].name.as_str()), ("Teklifim ekte.", 1, "notlar.txt"));

    let made = json!({ "blocks": [
        { "type": "tool", "name": "engram_offer_make", "status": "done", "result": json!({ "status": "made", "offer_id": hex(2) }).to_string() },
        { "type": "tool", "name": "engram_offer_make", "status": "done", "result": json!({ "status": "made", "offer_id": hex(2) }).to_string() },
        { "type": "tool", "name": "engram_offer_make", "status": "error", "result": json!({ "offer_id": hex(3) }).to_string() },
        { "type": "tool", "name": "engram_contact", "status": "done", "result": json!({ "offer_id": hex(4) }).to_string() },
        { "type": "text", "text": "x" }
    ] });
    assert_eq!(offers::made_in(&made), vec![hex(2)]);
    let note = crate::chat::origin_note(&json!({ "kind": "collective_offer", "name": "Selin", "offer": hex(5), "conversation": CONVERSATION }));
    assert!(note.contains(&hex(5)) && note.contains(CONVERSATION));
    let delivered = crate::chat::origin_note(&json!({ "kind": "collective_reply", "name": "Selin", "conversation": CONVERSATION, "delivers": hex(6) }));
    assert!(delivered.contains(&hex(6)), "the agent knows a reply is the delivery");
    assert!(!crate::chat::origin_note(&json!({ "kind": "collective_reply", "name": "Selin", "conversation": CONVERSATION })).contains("engram_offer"));
    assert!(crate::chat::origin_note(&json!({ "kind": "collective", "name": "Mert", "offer": { "id": hex(7), "price_micro": 2 * C, "deadline_at": 1 } })).contains(&hex(7)));
    assert!(offers::made_in(&json!({})).is_empty());
}

#[test]
fn a_credit_is_worth_the_range_between_the_largest_and_smallest_package() {
    use collective_protocol::api::Package;
    let package = |credits: i64, cents: i64, currency: &str| Package { id: format!("p{credits}"), credits, price_cents: cents, currency: currency.into() };
    let range = offers::credit_usd_of(&[package(500, 4490, "usd"), package(1000, 7990, "USD"), package(2000, 14990, "usd"), package(10, 1, "eur")]).unwrap();
    assert_eq!((range.low_micro_usd, range.high_micro_usd), (74_950, 89_800));
    assert_eq!(offers::credit_usd_text(Some(range), crate::i18n::Lang::En), "0.075–0.0898");
    assert_eq!(offers::credit_usd_text(Some(range), crate::i18n::Lang::Tr), "0,075–0,0898");
    let one = offers::credit_usd_of(&[package(1000, 7990, "usd")]).unwrap();
    assert_eq!(offers::credit_usd_text(Some(one), crate::i18n::Lang::En), "0.0799");
    assert!(offers::credit_usd_of(&[]).is_none() && offers::credit_usd_of(&[package(0, 100, "usd")]).is_none());
    assert_eq!(offers::credit_usd_text(None, crate::i18n::Lang::Tr), crate::i18n::t_in(crate::i18n::Lang::Tr, "ai.offers.credit_usd_unknown"));
    let other = offers::credit_usd_of(&[package(100, 1000, "eur")]).unwrap();
    assert_eq!(other.low_micro_usd, 100_000, "without dollar packages the others still give a value");
}

#[test]
fn the_pricing_guide_follows_the_template_until_the_owner_makes_it_their_own() {
    let p = testkit::profile("offers-guide");
    let conn = p.data.conn().unwrap();
    let guide = |conn: &rusqlite::Connection| crate::commands::specters::guide_view(&crate::specters::load(conn).unwrap(), "expert").unwrap();
    let start = guide(&conn);
    assert!(!start.custom && start.text == start.template && start.template.contains("{credit_usd}"), "the field opens with the app's template");
    for lang in crate::i18n::Lang::ALL {
        let template = offers::template(lang);
        assert!(template.contains("{credit_usd}") && !template.contains("## Türkçe") && !template.contains("## English"), "{lang:?}: only the guide itself goes into the app");
        assert!(offers::untouched(template) && offers::untouched(&format!("\r\n{}\r\n", template.replace('\n', "\r\n"))), "the same text with other line endings is still untouched");
    }
    crate::specters::set_pricing_guide(&conn, "expert", Some(offers::template(crate::i18n::Lang::En))).unwrap();
    assert!(crate::specters::load(&conn).unwrap().get("expert").unwrap().pricing_guide.is_none(), "text identical to a template counts as untouched");
    crate::specters::set_pricing_guide(&conn, "expert", Some("Sayfa başına 3 kredi.\r\nKod yok.")).unwrap();
    let own = guide(&conn);
    assert_eq!((own.custom, own.text.as_str()), (true, "Sayfa başına 3 kredi.\nKod yok."));
    let specter = crate::specters::load(&conn).unwrap().get("expert").cloned().unwrap();
    assert_eq!(offers::guide_of(&specter, crate::i18n::Lang::Tr), "Sayfa başına 3 kredi.\nKod yok.", "an edited guide is the owner's and stays");
    assert!(!serde_json::to_string(&crate::specters::load(&conn).unwrap().to_wire(None)).unwrap().contains("Sayfa başına"), "the guide never goes to the server");
    crate::specters::set_pricing_guide(&conn, "expert", None).unwrap();
    assert!(!guide(&conn).custom, "Varsayılana dön resets it");
    crate::specters::set_pricing_guide(&conn, "expert", Some("   ")).unwrap();
    assert!(!guide(&conn).custom, "an emptied field falls back to the template");
    let default = crate::specters::load(&conn).unwrap().get("expert").cloned().unwrap();
    assert_eq!(offers::guide_of(&default, crate::i18n::Lang::En), offers::template(crate::i18n::Lang::En));
    assert_eq!(offers::filled("Bir kredi {credit_usd} dolar; {credit_usd}.", "0,075–0,0898"), "Bir kredi 0,075–0,0898 dolar; 0,075–0,0898.");
    assert!(crate::specters::set_pricing_guide(&conn, "nope", Some("x")).is_err());
}

#[test]
fn the_pay_limit_starts_at_zero_and_asks_only_above_it() {
    let p = testkit::profile("offers-limit");
    assert_eq!(offers::pay_limit(&p.data), 0, "everyone starts from 0 and the old switch is gone");
    assert!(!offers::asks_first(&p.data, 0), "a free message is never asked about");
    assert!(offers::asks_first(&p.data, 10_000));
    assert!(offers::set_pay_limit(&p.data, 15_000).is_err(), "the limit goes in steps of 0.01 credits");
    assert!(offers::set_pay_limit(&p.data, -10_000).is_err());
    offers::set_pay_limit(&p.data, 2 * C).unwrap();
    assert!(!offers::asks_first(&p.data, 2 * C) && offers::asks_first(&p.data, 2 * C + 10_000));
    assert_eq!(offers::raise_pay_limit(&p.data, 3 * C + 1).unwrap(), 3 * C + 10_000, "Always raises the limit to that payment, rounded up to the step");
    assert_eq!(offers::raise_pay_limit(&p.data, C).unwrap(), 3 * C + 10_000, "it never lowers it");
    crate::db::set_setting(&p.data.conn().unwrap(), offers::PAY_LIMIT, "bozuk").unwrap();
    assert_eq!(offers::pay_limit(&p.data), 0);
}

#[test]
fn the_mirror_keeps_the_newest_state_and_the_clone_is_told_where_it_stands() {
    let p = testkit::profile("offers-mirror");
    let conn = p.data.conn().unwrap();
    let caller = "ca".repeat(16);
    let session = crate::chat::store::create_session(&conn, "Mert", 1).unwrap().id;
    threads::add_thread(&conn, &Thread { direction: "in".into(), peer: caller.clone(), conversation: CONVERSATION.into(), kind: "in".into(), session_id: session.clone(), specters: vec!["expert".into()], created_at: 1 }).unwrap();
    threads::remember(&conn, &caller, "Mert Arayan", None, 1).unwrap();
    let id = hex(10);
    let lang = crate::i18n::Lang::En;
    assert_eq!(offers::status_line(&conn, CONVERSATION, lang), crate::i18n::t_in(lang, "ai.offers.status.none"));
    assert_eq!(offers::upsert(&conn, &wire(&id, CONVERSATION, &p.id, &caller, OfferState::Open, 4 * C, 10)).unwrap(), Some(OfferState::Unknown), "a new offer is a change");
    assert_eq!(offers::upsert(&conn, &wire(&id, CONVERSATION, &p.id, &caller, OfferState::Open, 4 * C, 11)).unwrap(), None, "the same state is no change");
    offers::keep_spec(&conn, &id, "Testleri düzelt.", None, Some(&session)).unwrap();
    assert!(offers::any_live(&conn));
    assert!(offers::status_line(&conn, CONVERSATION, lang).contains("is open"));
    let mut accepted = wire(&id, CONVERSATION, &p.id, &caller, OfferState::Accepted, 4 * C, 20);
    accepted.accepted_at = Some(20);
    accepted.deadline_at = Some(collective_protocol::offers::deadline_of(20, 24));
    accepted.accepted_by = Some(SentBy::Human);
    assert_eq!(offers::upsert(&conn, &accepted).unwrap(), Some(OfferState::Open));
    assert_eq!(offers::upsert(&conn, &wire(&id, CONVERSATION, &p.id, &caller, OfferState::Open, 4 * C, 15)).unwrap(), None, "an older answer never rolls the state back");
    let kept = offers::get(&conn, &id).unwrap().unwrap();
    assert_eq!((kept.state, kept.spec.as_deref(), kept.accepted_by.as_deref()), (OfferState::Accepted, Some("Testleri düzelt."), Some("human")), "the spec stays with the record");
    assert_eq!(kept.letter().unwrap().spec, "Testleri düzelt.");
    assert!(offers::status_line(&conn, CONVERSATION, lang).contains("engram_offer_deliver"));
    for (state, phrase) in [(OfferState::Delivered, "was delivered"), (OfferState::Declined, "declined"), (OfferState::Withdrawn, "withdrawn"), (OfferState::Expired, "expired"), (OfferState::Refunded, "went back to the caller"), (OfferState::Abandoned, "walked away"), (OfferState::Unknown, "no offer")] {
        conn.execute("UPDATE collective_offers SET state = ?2 WHERE id = ?1", rusqlite::params![id, offers::state_name(state)]).unwrap();
        assert!(offers::status_line(&conn, CONVERSATION, lang).contains(phrase), "{state:?}");
    }
    conn.execute("UPDATE collective_offers SET state = 'delivered' WHERE id = ?1", rusqlite::params![id]).unwrap();
    let view = offers::view(&conn, &p.id, offers::get(&conn, &id).unwrap().unwrap());
    assert_eq!((view.direction, view.peer_name.as_deref(), view.earned_micro, view.refunded_micro), ("in", Some("Mert Arayan"), Some(owner_share(4 * C)), None), "the owner sees what they earned");
    conn.execute("UPDATE collective_offers SET state = 'refunded' WHERE id = ?1", rusqlite::params![id]).unwrap();
    let view = offers::view(&conn, &caller, offers::get(&conn, &id).unwrap().unwrap());
    assert_eq!((view.direction, view.earned_micro, view.refunded_micro), ("out", None, Some(4 * C)));
    assert!(!offers::any_live(&conn));
    assert_eq!(offers::views_for(&conn, &p.id, &session).unwrap().len(), 1);
    assert!(offers::views_for(&conn, &p.id, "nobody").unwrap().is_empty());
    assert!(offers::live_in(&conn, OTHER).unwrap().is_none());
    offers::upsert(&conn, &wire(&hex(11), CONVERSATION, &p.id, &caller, OfferState::Open, C, 30)).unwrap();
    assert_eq!(offers::live_in(&conn, CONVERSATION).unwrap().unwrap().id, hex(11));
    offers::set_declined_by(&conn, &hex(11), "agent").unwrap();
    offers::set_told(&conn, &hex(11), OfferState::Withdrawn).unwrap();
    let again = offers::get(&conn, &hex(11)).unwrap().unwrap();
    assert_eq!((again.declined_by.as_deref(), again.told.as_deref()), (Some("agent"), Some("withdrawn")));
}

#[test]
fn an_accepted_offers_chain_spends_from_its_price_and_has_no_cap() {
    let p = testkit::profile("offers-chain");
    let conn = p.data.conn().unwrap();
    let caller = "ca".repeat(16);
    let session = crate::chat::store::create_session(&conn, "Mert", 1).unwrap().id;
    let (turn, plain) = (hex(20), hex(21));
    offers::upsert(&conn, &wire(&hex(22), CONVERSATION, &p.id, &caller, OfferState::Accepted, 10 * C, 1)).unwrap();
    for (id, price) in [(&turn, 0), (&plain, 2 * C)] {
        threads::track(&conn, NewTracked { id, direction: "in", peer: &caller, conversation: CONVERSATION, session_id: &session, chat_message: None, specters: &["expert".to_string()], price_micro: price, state: "processing" }, 2).unwrap();
        threads::set_chain(&conn, id, id).unwrap();
    }
    threads::set_offer(&conn, &turn, &hex(22)).unwrap();
    assert_eq!(threads::chain_budget(&conn, &turn).unwrap().0, owner_share(10 * C), "the budget is the owner's share of the offer, not of the free accepted turn");
    assert_eq!(threads::chain_budget(&conn, &plain).unwrap().0, owner_share(2 * C));
    assert!(!threads::chain_capped(&conn, &turn) && threads::chain_capped(&conn, &plain), "the token cap holds for every chain but an accepted offer's");
    assert_eq!(threads::offer_of_chain(&conn, &turn).unwrap().as_deref(), Some(hex(22).as_str()));
}

#[test]
fn the_shipped_pricing_template_is_the_one_the_app_treats_as_untouched() {
    let p = testkit::profile("offers-template");
    let conn = p.data.conn().unwrap();
    for (lang, file) in [(crate::i18n::Lang::Tr, "pricing.tr.md"), (crate::i18n::Lang::En, "pricing.en.md")] {
        let shipped = std::fs::read_to_string(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("prompts").join(file)).unwrap();
        assert_eq!(offers::template(lang), shipped, "{lang:?}: the app carries the template file as it is");
        assert!(offers::untouched(&shipped), "{lang:?}: the shipped template counts as untouched");
        crate::specters::set_pricing_guide(&conn, "expert", Some(&shipped)).unwrap();
        let specter = crate::specters::load(&conn).unwrap().get("expert").cloned().unwrap();
        assert!(specter.pricing_guide.is_none(), "{lang:?}: saving the shipped template stores nothing, so a newer template follows");
        assert_eq!(offers::guide_of(&specter, lang), shipped);
        assert!(!offers::untouched(&format!("{shipped}\n- Bir kural daha.")), "{lang:?}: one more line makes it the owner's");
    }
    assert!(offers::template(crate::i18n::Lang::Tr).contains("çalışma klasöründe") && offers::template(crate::i18n::Lang::Tr).contains("`delivery_hours`"));
    assert!(offers::template(crate::i18n::Lang::En).contains("work folder") && offers::template(crate::i18n::Lang::En).contains("`delivery_hours`"));
    for lang in crate::i18n::Lang::ALL {
        let procedure = crate::i18n::t_in(lang, "ai.offers.procedure");
        let rules = if lang == crate::i18n::Lang::Tr {
            ["Teslim süresi senin çalışma süreni ölçer, bir insanın emeğini değil; son tarih kaçarsa fiyat iade edilir.", "Yalnızca bu konuşmanın çalışma klasöründe yapıp dosya olarak teslim edebileceğin işleri teklif et; arayanın sistemlerine erişim gerekiyorsa gereken dosyaları göndermesini iste."]
        } else {
            ["The delivery time measures your own working time, not a person's effort; if the deadline is missed, the price is refunded.", "Only offer work you can do in this conversation's work folder and deliver as files; if it needs access to the caller's systems, ask them to send the files you need."]
        };
        for rule in rules {
            assert!(procedure.contains(rule), "{lang:?}: the fixed procedure says {rule}");
        }
    }
}

#[test]
fn every_refund_is_told_by_its_real_cause_to_both_sides_in_both_languages() {
    let causes = [
        (Some("expired"), "expired"),
        (Some("owner_dropped"), "owner_dropped"),
        (Some("blocked"), "blocked"),
        (Some("blocked_or_paused"), "blocked"),
        (Some("paused"), "paused"),
        (Some("specter_unavailable"), "specter_unavailable"),
        (Some("copy_deleted"), "copy_deleted"),
        (Some("workspace_off"), "workspace_off"),
        (Some("moon_phase"), "other"),
        (None, "other"),
    ];
    for (cause, reason) in causes {
        assert_eq!(offers::refund_reason(cause), reason, "{cause:?}");
    }
    for cause in [OfferCause::Expired, OfferCause::Superseded, OfferCause::Declined, OfferCause::Withdrawn, OfferCause::Delivered, OfferCause::Cancelled, OfferCause::OwnerDropped, OfferCause::Blocked, OfferCause::Paused, OfferCause::BlockedOrPaused, OfferCause::SpecterUnavailable, OfferCause::CopyDeleted, OfferCause::WorkspaceOff, OfferCause::Unknown] {
        assert_eq!(serde_json::to_value(cause).unwrap(), json!(offers::cause_name(cause)), "the stored name is the wire name");
    }
    let reasons = ["expired", "owner_dropped", "blocked", "paused", "specter_unavailable", "copy_deleted", "workspace_off", "moon_phase"];
    for lang in crate::i18n::Lang::ALL {
        for owner in [false, true] {
            let said: Vec<String> = reasons.iter().map(|r| offers::refund_why(Some(r), owner, "Selin", lang)).collect();
            assert!(said.iter().all(|w| !w.is_empty() && !w.contains('{') && !w.starts_with("ai.")), "{lang:?}: {said:?}");
            assert_eq!(said.iter().collect::<std::collections::HashSet<_>>().len(), reasons.len(), "{lang:?} owner={owner}: every cause has its own words");
        }
        let expired = offers::refund_why(Some("expired"), false, "Selin", lang);
        let blocked = offers::refund_why(Some("blocked"), false, "Selin", lang);
        assert!(blocked.contains("Selin") && !blocked.contains(&expired), "{lang:?}: a block is not a missed deadline");
    }
    crate::i18n::within(crate::i18n::Lang::En, || {
        let told = offers::refund_notice("Selin Uzman", &hex(1), "5", Some("workspace_off"));
        assert!(told.contains(&hex(1)) && told.contains("5 credits") && told.contains("Selin Uzman turned off the Specter's workspace"), "{told}");
        assert!(!told.contains("deadline") && !told.contains("in time"), "{told}");
        assert!(offers::refund_notice("Selin Uzman", &hex(1), "5", Some("expired")).contains("wasn't delivered by the deadline"));
    });
    crate::i18n::within(crate::i18n::Lang::Tr, || {
        let told = offers::refund_notice("Selin Uzman", &hex(1), "5", Some("blocked"));
        assert!(told.contains("Selin Uzman seni engelledi") && !told.contains("son tarih"), "{told}");
    });
    let p = testkit::profile("offers-refund-words");
    let conn = p.data.conn().unwrap();
    let caller = "cb".repeat(16);
    threads::remember(&conn, &caller, "Mert Arayan", None, 1).unwrap();
    let mut refunded = wire(&hex(2), CONVERSATION, &p.id, &caller, OfferState::Refunded, 3 * C, 10);
    refunded.cause = Some(OfferCause::WorkspaceOff);
    offers::upsert(&conn, &refunded).unwrap();
    assert_eq!(offers::get(&conn, &hex(2)).unwrap().unwrap().cause.as_deref(), Some("workspace_off"), "the mirror keeps the cause");
    assert_eq!(offers::view(&conn, &p.id, offers::get(&conn, &hex(2)).unwrap().unwrap()).cause.as_deref(), Some("workspace_off"), "and the card gets it");
    for lang in crate::i18n::Lang::ALL {
        let status = offers::status_line(&conn, CONVERSATION, lang);
        assert!(status.contains(&offers::refund_why(Some("workspace_off"), true, "Mert Arayan", lang)) && !status.contains(&offers::refund_why(Some("expired"), true, "Mert Arayan", lang)), "{lang:?}: {status}");
    }
    refunded.cause = Some(OfferCause::Blocked);
    refunded.updated_at = 11;
    offers::upsert(&conn, &refunded).unwrap();
    assert!(offers::status_line(&conn, CONVERSATION, crate::i18n::Lang::En).contains("Mert Arayan was blocked"));
}

pub(crate) struct Server {
    pub(crate) offers: Mutex<Vec<Offer>>,
    clock: Mutex<i64>,
    refuse: Mutex<Option<collective_protocol::ErrorCode>>,
}

impl Server {
    fn tick(&self) -> i64 {
        let mut clock = self.clock.lock().unwrap();
        *clock += 1;
        *clock
    }
}

fn serve(fake: &Fake) -> Arc<Server> {
    let server = Arc::new(Server { offers: Mutex::new(Vec::new()), clock: Mutex::new(1_000), refuse: Mutex::new(None) });
    let s = Arc::clone(&server);
    fake.on("POST", collective_protocol::offers::paths::OFFERS, move |seen| {
        if let Some(code) = *s.refuse.lock().unwrap() {
            return testkit::error(409, code);
        }
        let ask: OfferMake = serde_json::from_slice(&seen.body).unwrap();
        let owner = seen.header(collective_protocol::headers::ID).unwrap_or_default();
        let now = s.tick();
        let mut all = s.offers.lock().unwrap();
        if all.iter().any(|o| o.conversation == ask.conversation && o.state == OfferState::Accepted) {
            return testkit::error(409, collective_protocol::ErrorCode::AlreadyStarted);
        }
        for old in all.iter_mut().filter(|o| o.conversation == ask.conversation && o.state == OfferState::Open) {
            old.state = OfferState::Withdrawn;
            old.updated_at = now;
        }
        let made = Offer { specters: ask.specters, delivery_hours: ask.delivery_hours, ..wire(&ask.id, &ask.conversation, &owner, &ask.caller, OfferState::Open, ask.price_micro, now) };
        all.push(made.clone());
        testkit::ok(serde_json::to_value(made).unwrap())
    });
    let s = Arc::clone(&server);
    fake.on("GET", collective_protocol::offers::paths::OFFERS, move |seen| {
        let since: i64 = seen.query.split('&').find_map(|kv| kv.strip_prefix("since=")).and_then(|v| v.parse().ok()).unwrap_or(0);
        let mut found: Vec<Offer> = s.offers.lock().unwrap().iter().filter(|o| o.updated_at > since).cloned().collect();
        found.sort_by_key(|o| o.updated_at);
        let next = (found.len() > 100).then(|| found[99].updated_at);
        if let Some(last) = next {
            found.retain(|o| o.updated_at <= last);
        }
        testkit::ok(serde_json::to_value(Offers { offers: found, next }).unwrap())
    });
    for step in ["accept", "decline", "withdraw", "deliver"] {
        let s = Arc::clone(&server);
        fake.on("POST", &format!("/v1/offers/{{id}}/{step}"), move |seen| {
            if let Some(code) = *s.refuse.lock().unwrap() {
                return testkit::error(409, code);
            }
            let id = seen.path.split('/').nth(3).unwrap().to_string();
            let now = s.tick();
            let mut all = s.offers.lock().unwrap();
            let Some(offer) = all.iter_mut().find(|o| o.id == id) else { return testkit::error(404, collective_protocol::ErrorCode::UnknownId) };
            offer.updated_at = now;
            match step {
                "accept" => {
                    let ask: OfferAccept = serde_json::from_slice(&seen.body).unwrap();
                    if ask.price_micro != offer.price_micro {
                        return testkit::error(409, collective_protocol::ErrorCode::PriceChanged);
                    }
                    offer.state = OfferState::Accepted;
                    offer.accepted_at = Some(now);
                    offer.deadline_at = Some(collective_protocol::offers::deadline_of(now, offer.delivery_hours));
                    offer.accepted_by = Some(ask.by);
                    offer.accept_message = Some(format!("{:032x}", now));
                    testkit::ok(serde_json::to_value(OfferAccepted { held_micro: offer.price_micro + REPLY_TRAFFIC_HOLD_MICRO, deadline_at: offer.deadline_at.unwrap(), message: offer.accept_message.clone().unwrap() }).unwrap())
                }
                "deliver" => {
                    let ask: OfferDeliver = serde_json::from_slice(&seen.body).unwrap();
                    offer.state = OfferState::Delivered;
                    offer.delivered_message = Some(ask.message);
                    offer.delivered_reply = Some(ask.reply);
                    testkit::ok(Value::Null)
                }
                "decline" => {
                    offer.state = OfferState::Declined;
                    testkit::ok(Value::Null)
                }
                _ => {
                    offer.state = OfferState::Withdrawn;
                    testkit::ok(Value::Null)
                }
            }
        });
    }
    server
}

pub(crate) mod integration {
    use super::*;
    use crate::agent::Caller;
    use crate::collective::turns::testing as turns;
    use tauri::Listener;

    pub(crate) struct World {
        pub(crate) fake: Fake,
        pub(crate) server: Arc<Server>,
        pub(crate) caller_id: String,
        pub(crate) caller: Arc<crate::user_data::UserData>,
        pub(crate) app: tauri::App<tauri::test::MockRuntime>,
        pub(crate) incoming: String,
        pub(crate) own: String,
        pub(crate) choice: Arc<Mutex<Option<crate::tools::approval::Choice>>>,
        pub(crate) asked: Arc<Mutex<Vec<Value>>>,
        pub(crate) owner: testkit::Profile,
    }

    pub(crate) async fn world(tag: &str) -> World {
        let fake = Fake::current().await;
        let server = serve(&fake);
        let owner = testkit::profile(tag);
        let (caller_id, caller) = owner.another("Mert Arayan");
        owner.state.sign_in(&owner.id, testkit::PASSWORD, 9).unwrap();
        for id in [&owner.id, &caller_id] {
            crate::collective::save(&owner.state, id, &crate::collective::Local { started: true, ..Default::default() }).unwrap();
        }
        let parts: Arc<Mutex<HashMap<String, Vec<u8>>>> = Arc::default();
        let store = Arc::clone(&parts);
        fake.on("PUT", "/v1/messages/*", move |seen| {
            store.lock().unwrap().insert(seen.path.clone(), seen.body.clone());
            testkit::ok(Value::Null)
        });
        let kept = Arc::clone(&parts);
        fake.on("GET", "/v1/messages/*", move |seen| match kept.lock().unwrap().get(&seen.path) {
            Some(bytes) => (200, bytes.clone()),
            None => testkit::error(404, collective_protocol::ErrorCode::UnknownId),
        });
        fake.json("POST", "/v1/messages/*", Value::Null);
        fake.on("POST", "/v1/messages/{id}/replies", |seen| testkit::ok(json!({ "parts": 1, "held_micro": 0, "echo": seen.json()["id"] })));
        fake.on("POST", collective_protocol::conversations::paths::MESSAGES, |seen| testkit::ok(json!({ "id": seen.json()["id"], "held_micro": 2 * C, "parts": 1 })));
        fake.json("POST", "/v1/copies/{id}/callers", json!({ "callers": [] }));
        fake.json("GET", collective_protocol::conversations::paths::INBOX, json!({ "messages": [] }));
        fake.json("GET", collective_protocol::conversations::paths::OUTBOX, json!({ "events": [] }));
        fake.json("POST", "/v1/outbox/*", Value::Null);
        let keys: HashMap<String, (String, String)> = [(&owner.id, &owner.data, "Selin Uzman"), (&caller_id, &caller, "Mert Arayan")]
            .into_iter()
            .map(|(id, data, name)| (id.clone(), (hex::encode(crate::collective::talk::Me::of(&owner.state, data).unwrap().key.verifying_key().to_bytes()), name.to_string())))
            .collect();
        fake.on("GET", "/v1/profiles/{id}", move |seen| {
            let id = seen.path.rsplit('/').next().unwrap().to_string();
            match keys.get(&id) {
                Some((key, name)) => testkit::ok(json!({ "id": id, "name": name, "photo": null, "public_key": key })),
                None => testkit::error(404, collective_protocol::ErrorCode::UnknownId),
            }
        });
        let now = crate::commands::now_ms();
        let (incoming, own) = {
            let conn = owner.data.conn().unwrap();
            crate::specters::update(&conn, &owner.id, "expert", crate::specters::Patch { price_micro: Some(C), everyone: Some(true), workspace: Some(true), ..Default::default() }).unwrap();
            crate::specters::set_on(&conn, "expert", true).unwrap();
            let incoming = crate::chat::store::create_session(&conn, "Mert", now).unwrap().id;
            threads::add_thread(&conn, &Thread { direction: "in".into(), peer: caller_id.clone(), conversation: CONVERSATION.into(), kind: "in".into(), session_id: incoming.clone(), specters: vec!["expert".into()], created_at: now }).unwrap();
            threads::remember(&conn, &caller_id, "Mert Arayan", None, now).unwrap();
            crate::specters::set_session_selection(&conn, &incoming, Some(&["expert".to_string()])).unwrap();
            (incoming, crate::chat::store::create_session(&conn, "Kendi", now).unwrap().id)
        };
        let app = owner.app();
        owner.state.tools.attach_test(app.handle().clone());
        for id in [&owner.id, &caller_id] {
            let hub = owner.state.tools_for(id).unwrap();
            hub.attach_test(app.handle().clone());
            hub.approvals().set_owner("");
        }
        let choice = Arc::new(Mutex::new(Some(crate::tools::approval::Choice::Deny)));
        let asked: Arc<Mutex<Vec<Value>>> = Arc::default();
        let (hub, decide, seen) = (owner.state.tools_for(&caller_id).unwrap(), Arc::clone(&choice), Arc::clone(&asked));
        app.listen_any(crate::tools::approval::EVENT, move |event| {
            let asking: Value = serde_json::from_str(event.payload()).unwrap_or_default();
            if let (Some(id), Some("pending")) = (asking["id"].as_str(), asking["status"].as_str()) {
                seen.lock().unwrap().push(asking.clone());
                if let Some(choice) = *decide.lock().unwrap() {
                    hub.approvals().decide(id, choice);
                }
            }
        });
        World { fake, server, owner, caller_id, caller, app, incoming, own, choice, asked }
    }

    pub(crate) fn text_of(r: &rmcp::model::CallToolResult) -> String {
        r.content.iter().filter_map(|c| c.as_text().map(|t| t.text.clone())).collect::<Vec<_>>().join("\n")
    }

    pub(crate) fn json_in(text: &str) -> Value {
        serde_json::from_str(&text[text.find('{').unwrap_or(0)..]).unwrap_or(Value::Null)
    }

    pub(crate) async fn call(w: &World, data: &Arc<crate::user_data::UserData>, caller: Caller, name: &str, args: Value) -> (bool, String) {
        let hub = w.owner.state.tools_for(&data.profile_id).unwrap();
        let r = hub.call(data, &caller, name, args).await;
        (r.is_error != Some(true), text_of(&r))
    }

    pub(crate) async fn until(what: &str, mut done: impl FnMut() -> bool) {
        let started = std::time::Instant::now();
        while !done() {
            assert!(started.elapsed() < std::time::Duration::from_secs(30), "timed out waiting for {what}");
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
    }

    fn tool_names(w: &World, caller: Caller) -> Vec<String> {
        w.owner.state.tools_for(&w.owner.id).unwrap().catalog_for(&w.owner.data, &caller).into_iter().map(|e| e.tool.name.to_string()).collect()
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn sync_pages_through_more_than_a_thousand_offers_and_remembers_where_it_stopped() {
        let w = world("offers-sync").await;
        {
            let mut all = w.server.offers.lock().unwrap();
            for n in 0..1_050 {
                all.push(wire(&hex(100 + n), if n % 2 == 0 { CONVERSATION } else { OTHER }, &w.owner.id, &w.caller_id, if n % 3 == 0 { OfferState::Expired } else { OfferState::Open }, C, 2_000 + n as i64 / 3));
            }
        }
        let changed = offers::sync(w.app.handle(), &w.owner.data).await.unwrap();
        assert_eq!(changed, 1_050);
        let pages = w.fake.seen("GET", collective_protocol::offers::paths::OFFERS);
        assert!(pages.len() >= 11, "about 100 a page, never splitting a millisecond");
        assert_eq!(pages[0].query, "since=0");
        let stored: i64 = w.owner.data.conn().unwrap().query_row("SELECT COUNT(*) FROM collective_offers", [], |r| r.get(0)).unwrap();
        assert_eq!(stored, 1_050);
        let since = crate::db::get_setting(&w.owner.data.conn().unwrap(), offers::SINCE).unwrap().unwrap();
        assert_eq!(since, (2_000 + 1_049 / 3).to_string(), "the cursor is the newest change");
        assert_eq!(offers::sync(w.app.handle(), &w.owner.data).await.unwrap(), 0, "nothing new, nothing changed");
        assert_eq!(w.fake.seen("GET", collective_protocol::offers::paths::OFFERS).last().unwrap().query, format!("since={since}"));
        assert!(!offers::synced_once(&format!("t:{}", w.owner.id)));
        assert!(offers::synced_once(&format!("t:{}", w.owner.id)));
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn the_clone_offers_only_in_an_incoming_conversation_and_never_beyond_the_rules() {
        let w = world("offers-make").await;
        crate::tools::force_workspace(&w.owner.data.conn().unwrap());
        let incoming = Caller::Chat(w.incoming.clone());
        let names = tool_names(&w, incoming.clone());
        for tool in ["engram_offer_make", "engram_offer_deliver", "engram_offer_accept", "engram_offer_decline", "engram_contact"] {
            assert!(names.contains(&tool.to_string()), "{tool} in an incoming conversation with the workspace on");
        }
        let own = tool_names(&w, Caller::Chat(w.own.clone()));
        assert!(own.contains(&"engram_offer_accept".to_string()) && own.contains(&"engram_offer_decline".to_string()) && !own.contains(&"engram_offer_make".to_string()) && !own.contains(&"engram_offer_deliver".to_string()), "the owner's own chats accept and decline but never make or deliver");
        let api = tool_names(&w, Caller::Api(Arc::new(crate::agent::SpeakerCell::default())));
        assert!(api.contains(&"engram_offer_accept".to_string()) && !api.contains(&"engram_offer_make".to_string()), "API and MCP agents answer offers too");
        let listed: Vec<String> = w.owner.state.tools_for(&w.owner.id).unwrap().data_catalog(&w.owner.data).into_iter().map(|t| t.name.to_string()).collect();
        assert!(listed.contains(&"engram_offer_decline".to_string()) && !listed.iter().any(|n| n == "engram_offer_make" || n == "engram_offer_deliver"), "the MCP list never shows the tools only a clone in Gelen has: {listed:?}");
        crate::specters::update(&w.owner.data.conn().unwrap(), &w.owner.id, "expert", crate::specters::Patch { workspace: Some(false), ..Default::default() }).unwrap();
        assert!(!tool_names(&w, incoming.clone()).iter().any(|n| n.starts_with("engram_offer")), "with the workspace off no offer tool is there");
        crate::specters::update(&w.owner.data.conn().unwrap(), &w.owner.id, "expert", crate::specters::Patch { workspace: Some(true), ..Default::default() }).unwrap();

        for (args, key) in [(json!({ "spec": " ", "price": 2, "delivery_hours": 3 }), "core.collective.offers.errors.incomplete"), (json!({ "spec": "x", "price": 0, "delivery_hours": 3 }), "core.collective.offers.errors.incomplete"), (json!({ "spec": "x", "price": 0.001, "delivery_hours": 3 }), "core.collective.offers.errors.incomplete"), (json!({ "spec": "x", "price": 2, "delivery_hours": 2.5 }), "core.collective.offers.errors.incomplete")] {
            let (ok, said) = call(&w, &w.owner.data, incoming.clone(), "engram_offer_make", args).await;
            assert!(!ok && said == crate::i18n::t(key), "{said}");
        }
        let (ok, said) = call(&w, &w.owner.data, incoming.clone(), "engram_offer_make", json!({ "spec": "x", "price": 2, "delivery_hours": 365 * 24 + 1 })).await;
        assert!(!ok && said == crate::t!("core.collective.offers.errors.hours", max = 8760), "{said}");
        let (ok, said) = call(&w, &w.owner.data, incoming.clone(), "engram_offer_make", json!({ "spec": "## Kapsam\nTestleri düzelt.", "price": 2.344, "delivery_hours": 48 })).await;
        assert!(ok, "{said}");
        let made = json_in(&said);
        let first = made["offer_id"].as_str().unwrap().to_string();
        assert_eq!((made["status"].as_str(), made["price_credits"].as_f64(), made["delivery_hours"].as_u64()), (Some("made"), Some(2.34), Some(48)), "the price is kept to 0.01");
        let asked: OfferMake = w.fake.seen("POST", collective_protocol::offers::paths::OFFERS)[0].json().as_object().map(|o| serde_json::from_value(Value::Object(o.clone())).unwrap()).unwrap();
        assert_eq!((asked.conversation.as_str(), asked.caller.as_str(), asked.specters.clone(), asked.price_micro), (CONVERSATION, w.caller_id.as_str(), vec!["expert".to_string()], 2_340_000));
        assert!(!w.fake.seen("POST", collective_protocol::offers::paths::OFFERS)[0].body.windows(7).any(|b| b == b"Kapsam\n"), "the spec never goes to the server");
        let (ok, said) = call(&w, &w.owner.data, incoming.clone(), "engram_offer_make", json!({ "spec": "Daha dar kapsam", "price": 1.5, "delivery_hours": 24 })).await;
        assert!(ok, "{said}");
        let second = json_in(&said)["offer_id"].as_str().unwrap().to_string();
        let conn = w.owner.data.conn().unwrap();
        assert_eq!(offers::get(&conn, &first).unwrap().unwrap().state, OfferState::Withdrawn, "a new offer replaces the open one");
        assert_eq!(offers::live_in(&conn, CONVERSATION).unwrap().unwrap().id, second);
        drop(conn);
        let (ok, said) = call(&w, &w.owner.data, Caller::Chat(w.own.clone()), "engram_offer_make", json!({ "spec": "x", "price": 1, "delivery_hours": 1 })).await;
        assert!(!ok && said.contains("engram_offer_make"), "the owner's own chat has no offer to make: {said}");
        w.owner.data.conn().unwrap().execute("UPDATE collective_offers SET state = 'accepted' WHERE id = ?1", rusqlite::params![second]).unwrap();
        let (ok, said) = call(&w, &w.owner.data, incoming.clone(), "engram_offer_make", json!({ "spec": "Bir iş daha", "price": 1, "delivery_hours": 1 })).await;
        assert!(!ok && said == crate::t!("core.collective.offers.errors.accepted_first", offer = second), "{said}");
        w.owner.data.conn().unwrap().execute("UPDATE collective_offers SET state = 'delivered' WHERE id = ?1", rusqlite::params![second]).unwrap();
        for (code, key) in [(collective_protocol::ErrorCode::OffersUnsupported, "core.clone.collective.offers.errors.caller_old"), (collective_protocol::ErrorCode::AlreadyStarted, "core.collective.offers.errors.already"), (collective_protocol::ErrorCode::NotPermitted, "core.collective.offers.errors.not_permitted")] {
            *w.server.refuse.lock().unwrap() = Some(code);
            let (ok, said) = call(&w, &w.owner.data, incoming.clone(), "engram_offer_make", json!({ "spec": "x", "price": 1, "delivery_hours": 1 })).await;
            assert!(!ok && said == crate::i18n::t(key), "{code:?}: {said}");
        }
        *w.server.refuse.lock().unwrap() = None;
        let viewer = crate::agent::Viewer { session: Some(w.incoming.clone()), specters: Some(vec!["expert".into()]), ..Default::default() };
        crate::db::set_setting(&w.owner.data.conn().unwrap(), offers::CREDIT_USD, &serde_json::to_string(&offers::CreditUsd { low_micro_usd: 75_000, high_micro_usd: 89_800 }).unwrap()).unwrap();
        crate::i18n::within(crate::i18n::Lang::Tr, || {
            let prompt = offers::prompt_section(&w.owner.data, Some(&viewer), crate::i18n::Lang::Tr);
            assert!(prompt.contains("engram_offer_make") && prompt.contains("Bir kredi bugün 0,075–0,0898 dolar.") && !prompt.contains("{credit_usd}") && !prompt.contains(&second), "the procedure and the filled guide, without the offer's state: {prompt}");
            assert!(offers::status_section(&w.owner.data, Some(&viewer), crate::i18n::Lang::Tr).contains("teslim edildi"), "the state goes in the status section");
        });
        assert!(offers::prompt_section(&w.owner.data, Some(&crate::agent::Viewer { session: Some(w.own.clone()), specters: Some(vec!["expert".into()]), ..Default::default() }), crate::i18n::Lang::En).is_empty(), "a trial in the owner's own chat has no offers");
        assert!(offers::prompt_section(&w.owner.data, None, crate::i18n::Lang::En).is_empty());
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn the_offer_status_closes_the_prompt_so_everything_before_it_stays_cached() {
        let w = world("offers-cache").await;
        crate::tools::force_workspace(&w.owner.data.conn().unwrap());
        let persona = crate::chat::Persona { name: "Selin Uzman".into(), birth_date: None, gender: crate::profiles::Gender::Other };
        let settings = crate::chat::load_settings(&w.owner.data).unwrap();
        let projection = crate::chat::Projection { legacy: false, fields: Default::default(), cards: Vec::new(), archive: "arşiv".into() };
        let viewer = crate::agent::Viewer { session: Some(w.incoming.clone()), speaker: Some(w.caller_id.clone()), present: true, replies: true, works: true, own_conversation: false, specters: Some(vec!["expert".into()]) };
        let id = hex(500);
        let mut offer = wire(&id, CONVERSATION, &w.owner.id, &w.caller_id, OfferState::Open, 3 * C, 10);
        offers::upsert(&w.owner.data.conn().unwrap(), &offer).unwrap();
        offers::keep_spec(&w.owner.data.conn().unwrap(), &id, "Rapor yaz.", None, Some(&w.incoming)).unwrap();
        for lang in crate::i18n::Lang::ALL {
            crate::i18n::within(lang, || {
                let header = crate::i18n::t_in(lang, "ai.offers.status_section");
                let marker = &header[..header.find("{status}").unwrap()];
                let mut renders = Vec::new();
                for (n, state) in [OfferState::Open, OfferState::Accepted, OfferState::Delivered].into_iter().enumerate() {
                    offer.state = state;
                    offer.updated_at += 1 + n as i64;
                    offer.accepted_at = (state != OfferState::Open).then_some(15);
                    offer.deadline_at = (state != OfferState::Open).then_some(collective_protocol::offers::deadline_of(15, 24));
                    offers::upsert(&w.owner.data.conn().unwrap(), &offer).unwrap();
                    let prompt = crate::chat::render_specter_prompt(&w.owner.data, &persona, &settings, true, &viewer, &projection).unwrap();
                    let at = prompt.rfind(marker).expect("the prompt carries the offer status");
                    let procedure = offers::prompt_section(&w.owner.data, Some(&viewer), lang);
                    assert!(!procedure.is_empty() && !procedure.contains(&id) && prompt[..at].contains(procedure.trim()), "{lang:?}: the procedure and guide are in the prefix and name no offer");
                    let status = offers::status_line(&w.owner.data.conn().unwrap(), CONVERSATION, lang);
                    assert_eq!(prompt[at..].trim(), format!("{marker}{status}").trim(), "{lang:?}: the status is the very end of the prompt");
                    assert!(!prompt[..at].contains(&id), "{lang:?}: nothing before the status names the offer");
                    renders.push((prompt[..at].to_string(), prompt[at..].to_string()));
                }
                assert!(renders.windows(2).all(|pair| pair[0].0 == pair[1].0), "{lang:?}: the prompt is byte for byte the same up to the status whatever state the offer is in");
                assert!(renders.windows(2).all(|pair| pair[0].1 != pair[1].1), "{lang:?}: only the status changes");
            });
        }
        let own = crate::chat::store::create_session(&w.caller.conn().unwrap(), "Ajan", 1).unwrap().id;
        let theirs = wire(&hex(501), OTHER, &w.owner.id, &w.caller_id, OfferState::Open, 2 * C, 10);
        threads::add_thread(&w.caller.conn().unwrap(), &Thread { direction: "out".into(), peer: w.owner.id.clone(), conversation: OTHER.into(), kind: "a2a".into(), session_id: own.clone(), specters: vec!["expert".into()], created_at: 1 }).unwrap();
        offers::upsert(&w.caller.conn().unwrap(), &theirs).unwrap();
        offers::keep_spec(&w.caller.conn().unwrap(), &hex(501), "Çeviri yap.", None, Some(&own)).unwrap();
        let caller_settings = crate::chat::load_settings(&w.caller).unwrap();
        let caller_view = crate::agent::Viewer { session: Some(own), speaker: None, present: true, replies: true, works: true, own_conversation: false, specters: None };
        let prompt = crate::chat::render_prompt_with(&w.caller, &crate::chat::Persona { name: "Mert Arayan".into(), birth_date: None, gender: crate::profiles::Gender::Other }, &caller_settings, true, &caller_view).unwrap();
        assert!(!prompt.contains(&hex(501)) && !prompt.contains("Çeviri yap.") && !prompt.contains("engram_offer_make"), "the caller's offers travel in tool results and reply turns, never in the system prompt");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn the_clone_delivers_in_its_turn_with_files_after_the_reply_is_sealed() {
        let w = world("offers-deliver").await;
        crate::tools::force_workspace(&w.owner.data.conn().unwrap());
        let incoming = Caller::Chat(w.incoming.clone());
        let (ok, said) = call(&w, &w.owner.data, incoming.clone(), "engram_offer_deliver", json!({ "message": "Tamam" })).await;
        assert!(!ok && said == crate::t!("core.collective.offers.errors.nothing_to_deliver"), "{said}");
        let (_, said) = call(&w, &w.owner.data, incoming.clone(), "engram_offer_make", json!({ "spec": "Rapor yaz.", "price": 3, "delivery_hours": 2 })).await;
        let id = json_in(&said)["offer_id"].as_str().unwrap().to_string();
        let accepted = {
            let mut all = w.server.offers.lock().unwrap();
            let offer = all.iter_mut().find(|o| o.id == id).unwrap();
            offer.state = OfferState::Accepted;
            offer.accepted_at = Some(crate::commands::now_ms());
            offer.deadline_at = Some(crate::commands::now_ms() + 3_600_000);
            offer.updated_at += 10;
            offer.clone()
        };
        offers::upsert(&w.owner.data.conn().unwrap(), &accepted).unwrap();
        let (ok, said) = call(&w, &w.owner.data, incoming.clone(), "engram_offer_deliver", json!({ "message": " " })).await;
        assert!(!ok && said == crate::t!("core.collective.offers.errors.no_message"));
        let (ok, said) = call(&w, &w.owner.data, incoming.clone(), "engram_offer_deliver", json!({ "message": "Tamam" })).await;
        assert!(!ok && said == crate::t!("core.collective.talk.extra_outside"), "a delivery goes inside a running turn: {said}");
        let turn = hex(900);
        {
            let conn = w.owner.data.conn().unwrap();
            threads::track(&conn, NewTracked { id: &turn, direction: "in", peer: &w.caller_id, conversation: CONVERSATION, session_id: &w.incoming, chat_message: None, specters: &["expert".to_string()], price_micro: 0, state: "processing" }, 5).unwrap();
        }
        let file = crate::chat::attach(&w.owner.data, &w.incoming, "rapor.md", "text/markdown", b"# Rapor").unwrap().id;
        let (ok, said) = call(&w, &w.owner.data, incoming.clone(), "engram_offer_deliver", json!({ "message": "Rapor ekte.", "files": ["0123456789abcdef0123456789abcdef"] })).await;
        assert!(!ok && said == crate::t!("core.collective.tools.contact_missing_files"), "{said}");
        let (ok, said) = call(&w, &w.owner.data, incoming.clone(), "engram_offer_deliver", json!({ "message": "Rapor ekte.", "files": [file] })).await;
        assert!(ok, "{said}");
        assert_eq!(json_in(&said)["earned_credits"].as_f64(), Some(2.4), "the owner's 80%");
        let all: Vec<String> = w.fake.all().iter().map(|s| format!("{} {}", s.method, s.path)).collect();
        let sealed = all.iter().position(|s| s.starts_with("POST") && s.ends_with("/sealed") && s.contains("/replies/")).expect("the delivery reply is sealed");
        let delivered = all.iter().position(|s| s == &format!("POST /v1/offers/{id}/deliver")).expect("then the delivery is recorded");
        assert!(sealed < delivered, "the delivery is recorded only after its reply is sealed: {all:?}");
        let ask: OfferDeliver = serde_json::from_value(w.fake.seen("POST", &collective_protocol::offers::paths::deliver(&id))[0].json()).unwrap();
        assert_eq!(ask.message, turn);
        let kept = offers::get(&w.owner.data.conn().unwrap(), &id).unwrap().unwrap();
        assert_eq!((kept.state, kept.delivered_reply.as_deref()), (OfferState::Delivered, Some(ask.reply.as_str())));
        assert!(threads::exchange(&w.owner.data.conn().unwrap(), &turn).unwrap().1.contains("Rapor ekte."), "the delivery is part of what the clone answered");
        let block = json!({ "blocks": [{ "type": "tool", "name": "engram_offer_deliver", "status": "done", "result": said }] });
        let carrier = crate::chat::store::insert_message(&w.owner.data.conn().unwrap(), crate::chat::store::NewMessage { session_id: &w.incoming, role: "assistant", content: &block, status: "done", parent_session: None, model: None, provider: None, now: 9 }).unwrap();
        let shown = offers::views_for(&w.owner.data.conn().unwrap(), &w.owner.id, &w.incoming).unwrap().into_iter().find(|v| v.id == id).unwrap();
        assert_eq!((shown.delivery_chat.as_deref(), shown.earned_micro), (Some(carrier.id.as_str()), Some(owner_share(3 * C))), "the owner's card links to the clone's delivery and shows the earning");
        let (ok, said) = call(&w, &w.owner.data, incoming.clone(), "engram_offer_deliver", json!({ "message": "Bir daha" })).await;
        assert!(!ok && said == crate::t!("core.collective.offers.errors.nothing_to_deliver"));
        let (_, said) = call(&w, &w.owner.data, incoming.clone(), "engram_offer_make", json!({ "spec": "İkinci iş", "price": 1, "delivery_hours": 1 })).await;
        let late = json_in(&said)["offer_id"].as_str().unwrap().to_string();
        w.owner.data.conn().unwrap().execute("UPDATE collective_offers SET state = 'accepted', deadline_at = 1 WHERE id = ?1", rusqlite::params![late]).unwrap();
        let (ok, said) = call(&w, &w.owner.data, incoming.clone(), "engram_offer_deliver", json!({ "message": "Geç kaldım" })).await;
        assert!(!ok && said == crate::t!("core.collective.offers.errors.too_late"), "{said}");
        *w.server.refuse.lock().unwrap() = Some(collective_protocol::ErrorCode::OfferClosed);
        w.owner.data.conn().unwrap().execute("UPDATE collective_offers SET deadline_at = ?2 WHERE id = ?1", rusqlite::params![late, crate::commands::now_ms() + 3_600_000]).unwrap();
        let (ok, said) = call(&w, &w.owner.data, incoming, "engram_offer_deliver", json!({ "message": "Yine de" })).await;
        assert!(!ok && said.contains(&crate::t!("core.collective.offers.errors.not_open")), "{said}");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn an_agent_accepts_within_the_limit_asks_above_it_and_always_raises_it() {
        let w = world("offers-accept").await;
        let session = crate::chat::store::create_session(&w.caller.conn().unwrap(), "Ajan", 1).unwrap().id;
        threads::remember(&w.caller.conn().unwrap(), &w.owner.id, "Selin Uzman", None, 1).unwrap();
        let own = Caller::Chat(session.clone());
        let owner = w.owner.id.clone();
        let offer_for = |n: usize, price: i64| {
            let offer = wire(&hex(n), &hex(n + 500), &owner, &w.caller_id, OfferState::Open, price, 1_000 + n as i64);
            w.server.offers.lock().unwrap().push(offer.clone());
            let conn = w.caller.conn().unwrap();
            threads::add_thread(&conn, &Thread { direction: "out".into(), peer: owner.clone(), conversation: hex(n + 500), kind: "a2a".into(), session_id: session.clone(), specters: vec!["expert".into()], created_at: 1 }).unwrap();
            offers::upsert(&conn, &offer).unwrap();
            offers::keep_spec(&conn, &hex(n), "İş", None, Some(&session)).unwrap();
            hex(n)
        };
        let cheap = offer_for(1, 2 * C);
        offers::set_pay_limit(&w.caller, 2 * C).unwrap();
        let (ok, said) = call(&w, &w.caller, own.clone(), "engram_offer_accept", json!({ "offer": cheap })).await;
        assert!(ok, "{said}");
        assert!(w.asked.lock().unwrap().is_empty(), "within the limit nobody is asked");
        let accepted = json_in(&said);
        assert_eq!((accepted["status"].as_str(), accepted["price_credits"].as_f64()), (Some("accepted"), Some(2.0)));
        let ask: OfferAccept = serde_json::from_value(w.fake.seen("POST", &collective_protocol::offers::paths::accept(&cheap))[0].json()).unwrap();
        assert_eq!((ask.price_micro, ask.delivery_hours, ask.by), (2 * C, 24, SentBy::Agent), "the agent accepts what it saw");
        let kept = offers::get(&w.caller.conn().unwrap(), &cheap).unwrap().unwrap();
        let message = threads::tracked(&w.caller.conn().unwrap(), kept.accept_message.as_deref().unwrap()).unwrap().unwrap();
        assert_eq!((message.direction.as_str(), message.held_micro, message.session_id.as_str()), ("out", 2 * C + REPLY_TRAFFIC_HOLD_MICRO, session.as_str()), "the accepted turn is followed like a message");
        let (ok, said) = call(&w, &w.caller, own.clone(), "engram_offer_accept", json!({ "offer": cheap })).await;
        assert!(!ok && said == crate::t!("core.collective.offers.errors.not_open"));

        let dear = offer_for(2, 5 * C);
        *w.choice.lock().unwrap() = Some(crate::tools::approval::Choice::Deny);
        let (ok, said) = call(&w, &w.caller, own.clone(), "engram_offer_accept", json!({ "offer": dear })).await;
        assert!(!ok && said == crate::t!("core.collective.offers.errors.denied"), "{said}");
        let asking = w.asked.lock().unwrap()[0].clone();
        assert_eq!((asking["scope"].as_str(), asking["tool"].as_str(), asking["suggestion"].as_str()), (Some("pay"), Some("engram_offer_accept"), Some("5000000")), "the approval names the payment");
        assert!(asking["detail"].as_str().unwrap().contains("Selin Uzman"));
        assert_eq!(offers::get(&w.caller.conn().unwrap(), &dear).unwrap().unwrap().state, OfferState::Open);
        *w.choice.lock().unwrap() = Some(crate::tools::approval::Choice::Once);
        let (ok, said) = call(&w, &w.caller, own.clone(), "engram_offer_accept", json!({ "offer": dear })).await;
        assert!(ok, "{said}");
        assert_eq!(offers::pay_limit(&w.caller), 2 * C);

        let raised = offer_for(3, 7 * C);
        *w.choice.lock().unwrap() = Some(crate::tools::approval::Choice::Always);
        let (ok, said) = call(&w, &w.caller, own.clone(), "engram_offer_accept", json!({ "offer": raised })).await;
        assert!(ok, "{said}");
        let declined = offer_for(4, C);
        let (ok, said) = call(&w, &w.caller, own.clone(), "engram_offer_decline", json!({ "offer": declined })).await;
        assert!(ok, "{said}");
        assert_eq!(offers::get(&w.caller.conn().unwrap(), &declined).unwrap().unwrap().declined_by.as_deref(), Some("agent"));
        for (args, key) in [(json!({ "offer": "x" }), "core.collective.offers.errors.unknown"), (json!({ "offer": hex(77) }), "core.collective.offers.errors.not_yours")] {
            let (ok, said) = call(&w, &w.caller, own.clone(), "engram_offer_accept", args).await;
            assert!(!ok && said == crate::i18n::t(key), "{said}");
        }
        let elsewhere = offer_for(5, C);
        let other = crate::chat::store::create_session(&w.caller.conn().unwrap(), "Başka", 2).unwrap().id;
        let (ok, said) = call(&w, &w.caller, Caller::Chat(other), "engram_offer_accept", json!({ "offer": elsewhere })).await;
        assert!(!ok && said == crate::t!("core.collective.offers.errors.not_here"), "an offer is answered only where it came: {said}");
        let poor = offer_for(6, C);
        *w.server.refuse.lock().unwrap() = Some(collective_protocol::ErrorCode::InsufficientBalance);
        let (ok, said) = call(&w, &w.caller, own.clone(), "engram_offer_accept", json!({ "offer": poor })).await;
        assert!(!ok && said == crate::t!("core.collective.offers.errors.balance"), "{said}");
        *w.server.refuse.lock().unwrap() = None;
        assert_eq!(offers::get(&w.caller.conn().unwrap(), &poor).unwrap().unwrap().state, OfferState::Open, "a short balance leaves the offer open");
        let api = Caller::Api(Arc::new(crate::agent::SpeakerCell::default()));
        let (ok, said) = call(&w, &w.caller, api, "engram_offer_decline", json!({ "offer": poor })).await;
        assert!(ok, "an API agent answers offers of its chats too: {said}");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn allowing_a_payment_for_the_chat_never_waves_the_next_one_through() {
        let w = world("offers-session-pass").await;
        let session = crate::chat::store::create_session(&w.caller.conn().unwrap(), "Ajan", 1).unwrap().id;
        threads::remember(&w.caller.conn().unwrap(), &w.owner.id, "Selin Uzman", None, 1).unwrap();
        let own = Caller::Chat(session.clone());
        *w.choice.lock().unwrap() = Some(crate::tools::approval::Choice::Session);
        for n in 0..2 {
            let (ok, said) = call(&w, &w.caller, own.clone(), "engram_contact", json!({ "to": w.owner.id, "specters": ["expert"], "message": format!("Soru {n}"), "price": 2 })).await;
            assert!(ok, "{said}");
            assert_eq!(w.asked.lock().unwrap().len(), n + 1, "every paid message over the limit is asked about, even after allowing one for the chat");
        }
        for n in 0..2 {
            let offer = wire(&hex(300 + n), &hex(400 + n), &w.owner.id, &w.caller_id, OfferState::Open, 3 * C, 10 + n as i64);
            w.server.offers.lock().unwrap().push(offer.clone());
            let conn = w.caller.conn().unwrap();
            threads::add_thread(&conn, &Thread { direction: "out".into(), peer: w.owner.id.clone(), conversation: hex(400 + n), kind: "a2a".into(), session_id: session.clone(), specters: vec!["expert".into()], created_at: 1 }).unwrap();
            offers::upsert(&conn, &offer).unwrap();
            offers::keep_spec(&conn, &hex(300 + n), "İş", None, Some(&session)).unwrap();
            drop(conn);
            let (ok, said) = call(&w, &w.caller, own.clone(), "engram_offer_accept", json!({ "offer": hex(300 + n) })).await;
            assert!(ok, "{said}");
            assert_eq!(w.asked.lock().unwrap().len(), 3 + n, "each acceptance over the limit is asked about again");
        }
        let hub = w.owner.state.tools_for(&w.caller_id).unwrap();
        assert!(!hub.approvals().granted(&session, crate::tools::approval::Scope::Pay), "no standing pass is kept for payments");
        assert_eq!(offers::pay_limit(&w.caller), 0, "and the limit stays where it was");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn always_on_a_payment_raises_the_limit_to_its_amount() {
        use tauri::Manager;
        let w = world("offers-always").await;
        *w.choice.lock().unwrap() = None;
        let hub = w.owner.state.tools_for(&w.caller_id).unwrap();
        w.owner.state.sign_in(&w.caller_id, testkit::PASSWORD, 20).unwrap();
        let state = w.app.handle().state::<crate::state::AppState>();
        let (asker, session) = (hub.clone(), w.own.clone());
        let handle = w.app.handle().clone();
        let waiting = tokio::spawn(async move { asker.approvals().ask(Some(&handle), crate::tools::approval::Asking { session: &session, scope: crate::tools::approval::Scope::Pay, tool: "engram_contact", detail: "x", cwd: None, agent: None, suggestion: Some("3450000".into()), remote: false, job: None }, None).await });
        until("the approval", || !hub.approvals().pending().is_empty()).await;
        let id = hub.approvals().pending()[0].id.clone();
        assert!(crate::commands::tools::tools_approval_decide(crate::caller::Caller::current(), state.clone(), id, crate::tools::approval::Choice::Always, None).await.unwrap());
        assert_eq!(waiting.await.unwrap(), crate::tools::approval::Outcome::Allowed);
        assert_eq!(offers::pay_limit(&w.caller), 3_450_000, "Always raises the limit to exactly that payment");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_clone_handing_work_on_accepts_an_offer_only_within_its_chain_budget() {
        let w = world("offers-chain-budget").await;
        crate::tools::force_workspace(&w.owner.data.conn().unwrap());
        let sub = "5b".repeat(16);
        let (turn, conversation) = (hex(40), hex(41));
        {
            let conn = w.owner.data.conn().unwrap();
            threads::track(&conn, NewTracked { id: &turn, direction: "in", peer: &w.caller_id, conversation: CONVERSATION, session_id: &w.incoming, chat_message: None, specters: &["expert".to_string()], price_micro: 0, state: "processing" }, 5).unwrap();
            threads::set_chain(&conn, &turn, &turn).unwrap();
            offers::upsert(&conn, &wire(&hex(42), CONVERSATION, &w.owner.id, &w.caller_id, OfferState::Accepted, 10 * C, 5)).unwrap();
            threads::set_offer(&conn, &turn, &hex(42)).unwrap();
            threads::add_thread(&conn, &Thread { direction: "out".into(), peer: sub.clone(), conversation: conversation.clone(), kind: "a2a".into(), session_id: w.incoming.clone(), specters: vec!["expert".into()], created_at: 6 }).unwrap();
        }
        let sub_offer = |n: usize, price: i64| {
            let offer = wire(&hex(n), &conversation, &sub, &w.owner.id, OfferState::Open, price, 100 + n as i64);
            w.server.offers.lock().unwrap().push(offer.clone());
            let conn = w.owner.data.conn().unwrap();
            offers::upsert(&conn, &offer).unwrap();
            offers::keep_spec(&conn, &hex(n), "Alt iş", None, Some(&w.incoming)).unwrap();
            hex(n)
        };
        let too_dear = sub_offer(43, 8 * C);
        let (ok, said) = call(&w, &w.owner.data, Caller::Chat(w.incoming.clone()), "engram_offer_accept", json!({ "offer": too_dear })).await;
        assert!(!ok && said.contains(&crate::collective::format_credits(owner_share(10 * C))), "8 credits and the reply hold don't fit in the 8-credit budget: {said}");
        assert!(w.asked.lock().unwrap().is_empty(), "the clone is never asked about money");
        let fits = sub_offer(44, 6 * C);
        let (ok, said) = call(&w, &w.owner.data, Caller::Chat(w.incoming.clone()), "engram_offer_accept", json!({ "offer": fits })).await;
        assert!(ok, "{said}");
        let accepted = offers::get(&w.owner.data.conn().unwrap(), &fits).unwrap().unwrap();
        let message = threads::tracked(&w.owner.data.conn().unwrap(), accepted.accept_message.as_deref().unwrap()).unwrap().unwrap();
        let chain: Option<String> = w.owner.data.conn().unwrap().query_row("SELECT chain FROM collective_messages WHERE id = ?1", rusqlite::params![message.id], |r| r.get(0)).unwrap();
        assert_eq!(chain.as_deref(), Some(turn.as_str()), "the accepted sub-offer spends from the chain");
        assert_eq!(threads::chain_budget(&w.owner.data.conn().unwrap(), &turn).unwrap(), (owner_share(10 * C), 6 * C + REPLY_TRAFFIC_HOLD_MICRO));

        let traffic = 300_000;
        {
            let conn = w.owner.data.conn().unwrap();
            threads::set_money(&conn, &message.id, None, Some(traffic), 7).unwrap();
            threads::set_state(&conn, &message.id, "answered", None, 7).unwrap();
        }
        assert_eq!(threads::chain_budget(&w.owner.data.conn().unwrap(), &turn).unwrap().1, 6 * C + traffic, "when the accepting turn is answered with only its traffic, the sub-offer's price still counts");
        let second = sub_offer(45, 6 * C);
        let (ok, said) = call(&w, &w.owner.data, Caller::Chat(w.incoming.clone()), "engram_offer_accept", json!({ "offer": second })).await;
        assert!(!ok && said == crate::t!("core.collective.offers.errors.budget", left = crate::collective::format_credits(owner_share(10 * C) - 6 * C - traffic), cost = crate::collective::format_credits(6 * C + REPLY_TRAFFIC_HOLD_MICRO)), "a second 6-credit sub-offer would overspend the 8-credit budget: {said}");
        {
            let mut all = w.server.offers.lock().unwrap();
            let refunded = all.iter_mut().find(|o| o.id == fits).unwrap();
            refunded.state = OfferState::Refunded;
            refunded.cause = Some(OfferCause::Expired);
            refunded.updated_at = 10_000;
        }
        offers::sync(w.app.handle(), &w.owner.data).await.unwrap();
        assert_eq!(threads::chain_budget(&w.owner.data.conn().unwrap(), &turn).unwrap().1, traffic, "a refunded sub-offer gives its price back to the chain; the traffic stays spent");
        let (ok, said) = call(&w, &w.owner.data, Caller::Chat(w.incoming.clone()), "engram_offer_accept", json!({ "offer": second })).await;
        assert!(ok, "{said}");
        let spent = threads::chain_budget(&w.owner.data.conn().unwrap(), &turn).unwrap().1;
        assert_eq!(spent, traffic + 6 * C + REPLY_TRAFFIC_HOLD_MICRO);
        {
            let mut all = w.server.offers.lock().unwrap();
            let done = all.iter_mut().find(|o| o.id == second).unwrap();
            done.state = OfferState::Delivered;
            done.updated_at = 10_001;
        }
        offers::sync(w.app.handle(), &w.owner.data).await.unwrap();
        assert_eq!(threads::chain_budget(&w.owner.data.conn().unwrap(), &turn).unwrap().1, spent, "a delivered sub-offer stays spent");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn work_born_from_an_offers_chain_stays_in_it_after_the_caller_writes_again() {
        let w = world("offers-work-chain").await;
        w.fake.json("POST", collective_protocol::conversations::paths::TURNS, json!({ "price_micro": 0, "held_micro": 0 }));
        let (offer_turn, later, handed, offer) = (hex(120), hex(121), hex(122), hex(124));
        let (sub, sub_conversation) = ("5c".repeat(16), hex(123));
        {
            let conn = w.owner.data.conn().unwrap();
            offers::upsert(&conn, &wire(&offer, CONVERSATION, &w.owner.id, &w.caller_id, OfferState::Accepted, 10 * C, 5)).unwrap();
            threads::track(&conn, NewTracked { id: &offer_turn, direction: "in", peer: &w.caller_id, conversation: CONVERSATION, session_id: &w.incoming, chat_message: None, specters: &["expert".to_string()], price_micro: 0, state: "answered" }, 5).unwrap();
            threads::set_chain(&conn, &offer_turn, &offer_turn).unwrap();
            threads::set_offer(&conn, &offer_turn, &offer).unwrap();
            threads::add_thread(&conn, &Thread { direction: "out".into(), peer: sub.clone(), conversation: sub_conversation.clone(), kind: "a2a".into(), session_id: w.incoming.clone(), specters: vec!["expert".into()], created_at: 6 }).unwrap();
            threads::remember(&conn, &sub, "Alt Uzman", None, 6).unwrap();
            threads::track(&conn, NewTracked { id: &handed, direction: "out", peer: &sub, conversation: &sub_conversation, session_id: &w.incoming, chat_message: None, specters: &["expert".to_string()], price_micro: C, state: "queued" }, 6).unwrap();
            threads::set_chain(&conn, &handed, &offer_turn).unwrap();
            threads::track(&conn, NewTracked { id: &later, direction: "in", peer: &w.caller_id, conversation: CONVERSATION, session_id: &w.incoming, chat_message: None, specters: &["expert".to_string()], price_micro: C, state: "answered" }, 7).unwrap();
            threads::set_chain(&conn, &later, &later).unwrap();
            assert_eq!(threads::chain_of_session(&conn, &w.incoming).unwrap().as_deref(), Some(later.as_str()), "the caller's newer message is the session's latest chain");
            threads::add_chain_tokens(&conn, &w.incoming, 1_000).unwrap();
        }
        crate::collective::incoming::save_limits(&w.owner.data, &crate::collective::incoming::Limits { engram_tokens: 10, total_tokens: 1_000_000, ..Default::default() }).unwrap();
        let dropped = collective_protocol::conversations::Event { id: 1, message: handed.clone(), conversation: sub_conversation.clone(), with: sub.clone(), at: 8, happened: collective_protocol::conversations::Happened::Dropped { reason: collective_protocol::conversations::DropReason::Unreachable, refunded_micro: C, price_micro: None } };
        w.fake.json("GET", collective_protocol::conversations::paths::OUTBOX, json!({ "events": [dropped] }));
        crate::collective::outgoing::kick(w.app.handle(), Arc::clone(&w.owner.data));
        let work = || w.owner.data.conn().unwrap().query_row("SELECT chain FROM collective_messages WHERE origin = 'work'", [], |r| r.get::<_, Option<String>>(0)).ok().flatten();
        until("the clone to wake for the dropped hand-off", || work().is_some()).await;
        w.fake.json("GET", collective_protocol::conversations::paths::OUTBOX, json!({ "events": [] }));
        assert_eq!(work().as_deref(), Some(offer_turn.as_str()), "the work turn joins the offer's chain, not the caller's newer capped one");
        crate::collective::incoming::save_limits(&w.owner.data, &crate::collective::incoming::Limits::default()).unwrap();
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_sync_page_read_before_a_local_step_never_puts_the_offer_back() {
        // The background sync can read the server's page before this computer accepts, declines or withdraws and store
        // it after the step: that page still says open, at the version the step changed. Seen on Windows CI as an
        // accepted offer read back as open (`every_collective_route_answers_only_for_the_keys_own_chat`).
        let w = world("offers-stale-page").await;
        let session = crate::chat::store::create_session(&w.caller.conn().unwrap(), "Ajan", 1).unwrap().id;
        let seed = |n: usize, owner: &str, caller: &str, keeper: &Arc<crate::user_data::UserData>| {
            let offer = wire(&hex(n), &hex(n + 1), owner, caller, OfferState::Open, 2 * C, 5_000 + n as i64);
            w.server.offers.lock().unwrap().push(offer.clone());
            let conn = keeper.conn().unwrap();
            offers::upsert(&conn, &offer).unwrap();
            offers::keep_spec(&conn, &hex(n), "İş", None, Some(&session)).unwrap();
            offer
        };
        let to_accept = seed(140, &w.owner.id, &w.caller_id, &w.caller);
        let to_decline = seed(142, &w.owner.id, &w.caller_id, &w.caller);
        let to_withdraw = seed(144, &w.owner.id, &w.caller_id, &w.owner.data);
        let kept = offers::accept(w.app.handle(), &w.owner.state, &w.caller, Accepting { id: &to_accept.id, by: SentBy::Human, chain: None }).await.unwrap();
        assert_eq!(kept.state, OfferState::Accepted);
        offers::decline(w.app.handle(), &w.owner.state, &w.caller, &to_decline.id, SentBy::Human).await.unwrap();
        offers::withdraw(w.app.handle(), &w.owner.state, &w.owner.data, &to_withdraw.id).await.unwrap();
        for (stale, keeper, after) in [
            (&to_accept, &w.caller, OfferState::Accepted),
            (&to_decline, &w.caller, OfferState::Declined),
            (&to_withdraw, &w.owner.data, OfferState::Withdrawn),
        ] {
            let conn = keeper.conn().unwrap();
            assert_eq!(offers::upsert(&conn, stale).unwrap(), None, "the page read before the step is older than the mirror");
            assert_eq!(offers::get(&conn, &stale.id).unwrap().unwrap().state, after, "{} stays {after:?}", stale.id);
        }
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_fast_local_clock_never_freezes_the_mirror() {
        let w = world("offers-clock").await;
        let session = crate::chat::store::create_session(&w.caller.conn().unwrap(), "Ajan", 1).unwrap().id;
        let id = hex(130);
        let offer = wire(&id, &hex(131), &w.owner.id, &w.caller_id, OfferState::Open, 2 * C, 1_000);
        w.server.offers.lock().unwrap().push(offer.clone());
        {
            let conn = w.caller.conn().unwrap();
            threads::add_thread(&conn, &Thread { direction: "out".into(), peer: w.owner.id.clone(), conversation: hex(131), kind: "a2a".into(), session_id: session.clone(), specters: vec!["expert".into()], created_at: 1 }).unwrap();
            offers::upsert(&conn, &offer).unwrap();
            offers::keep_spec(&conn, &id, "İş", None, Some(&session)).unwrap();
        }
        let kept = offers::accept(w.app.handle(), &w.owner.state, &w.caller, Accepting { id: &id, by: SentBy::Human, chain: None }).await.unwrap();
        let server_at = w.server.offers.lock().unwrap().iter().find(|o| o.id == id).unwrap().updated_at;
        assert!(server_at < 10_000 && crate::commands::now_ms() > 1_000_000_000_000, "the server's clock is far behind this computer's");
        assert_eq!((kept.state, kept.updated_at), (OfferState::Accepted, server_at), "a local acceptance never stamps the mirror with local time");
        {
            let mut all = w.server.offers.lock().unwrap();
            let refunded = all.iter_mut().find(|o| o.id == id).unwrap();
            refunded.state = OfferState::Refunded;
            refunded.cause = Some(OfferCause::SpecterUnavailable);
            refunded.updated_at = server_at + 1;
        }
        offers::sync(w.app.handle(), &w.caller).await.unwrap();
        let after = offers::get(&w.caller.conn().unwrap(), &id).unwrap().unwrap();
        assert_eq!((after.state, after.cause.as_deref(), after.updated_at), (OfferState::Refunded, Some("specter_unavailable"), server_at + 1), "the server's later state applies");
        assert_eq!(crate::db::get_setting(&w.caller.conn().unwrap(), offers::SINCE).unwrap(), Some((server_at + 1).to_string()), "the cursor is the server's time");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_delivery_is_kept_before_it_is_sent_told_until_the_server_takes_it_and_never_sent_twice() {
        use std::sync::atomic::{AtomicBool, Ordering};
        let w = world("offers-deliver-durable").await;
        crate::tools::force_workspace(&w.owner.data.conn().unwrap());
        let incoming = Caller::Chat(w.incoming.clone());
        let (_, said) = call(&w, &w.owner.data, incoming.clone(), "engram_offer_make", json!({ "spec": "Rapor yaz.", "price": 3, "delivery_hours": 2 })).await;
        let id = json_in(&said)["offer_id"].as_str().unwrap().to_string();
        let accepted = {
            let mut all = w.server.offers.lock().unwrap();
            let offer = all.iter_mut().find(|o| o.id == id).unwrap();
            offer.state = OfferState::Accepted;
            offer.accepted_at = Some(crate::commands::now_ms());
            offer.deadline_at = Some(crate::commands::now_ms() + 3_600_000);
            offer.updated_at += 10;
            offer.clone()
        };
        offers::upsert(&w.owner.data.conn().unwrap(), &accepted).unwrap();
        let turn = hex(910);
        threads::track(&w.owner.data.conn().unwrap(), NewTracked { id: &turn, direction: "in", peer: &w.caller_id, conversation: CONVERSATION, session_id: &w.incoming, chat_message: None, specters: &["expert".to_string()], price_micro: 0, state: "processing" }, 5).unwrap();
        let lost: Arc<Mutex<Option<String>>> = Arc::default();
        let down = Arc::new(AtomicBool::new(false));
        let (s, gone, off) = (Arc::clone(&w.server), Arc::clone(&lost), Arc::clone(&down));
        w.fake.on("POST", "/v1/offers/{id}/deliver", move |seen| {
            let ask: OfferDeliver = serde_json::from_slice(&seen.body).unwrap();
            if gone.lock().unwrap().as_deref() == Some(ask.reply.as_str()) {
                return testkit::error(404, collective_protocol::ErrorCode::UnknownId);
            }
            if off.load(Ordering::SeqCst) {
                return testkit::error(503, collective_protocol::ErrorCode::Maintenance);
            }
            let now = s.tick();
            let mut all = s.offers.lock().unwrap();
            let offer = all.iter_mut().find(|o| seen.path.contains(&o.id)).unwrap();
            offer.state = OfferState::Delivered;
            offer.delivered_message = Some(ask.message);
            offer.delivered_reply = Some(ask.reply);
            offer.updated_at = now;
            testkit::ok(Value::Null)
        });
        let started = || w.fake.seen("POST", "/v1/messages/{id}/replies").len();
        w.fake.fail("POST", "/v1/messages/{id}/replies/{reply}/sealed", 503, collective_protocol::ErrorCode::Maintenance);
        let (ok, said) = call(&w, &w.owner.data, incoming.clone(), "engram_offer_deliver", json!({ "message": "Rapor ekte." })).await;
        assert!(!ok, "a delivery whose message didn't reach the server isn't made: {said}");
        let first = offers::pending_delivery(&w.owner.data.conn().unwrap(), &id).unwrap().expect("the delivery was written down before the message left");
        let first_reply = w.fake.seen("POST", "/v1/messages/{id}/replies")[0].json()["id"].as_str().unwrap().to_string();
        assert_eq!((first.message.as_str(), first.reply.as_str(), first.sent), (turn.as_str(), first_reply.as_str(), false), "it names this turn and the reply it is sending");
        *lost.lock().unwrap() = Some(first_reply.clone());
        w.fake.json("POST", "/v1/messages/{id}/replies/{reply}/sealed", Value::Null);
        down.store(true, Ordering::SeqCst);
        let (ok, said) = call(&w, &w.owner.data, incoming.clone(), "engram_offer_deliver", json!({ "message": "Rapor ekte." })).await;
        assert!(ok, "{said}");
        assert_eq!(json_in(&said)["status"].as_str(), Some("delivering"), "the message reached the server, so the work counts as delivered while the record is retried: {said}");
        assert_eq!(started(), 2, "a reply the server never got is sent again, once");
        assert!(w.fake.seen("POST", "/v1/messages/{id}/replies").iter().all(|r| r.json()["delivers"].as_str() == Some(id.as_str())), "the delivery reply names the offer it delivers, so the server settles it when the reply is sealed");
        let pending = offers::pending_delivery(&w.owner.data.conn().unwrap(), &id).unwrap().unwrap();
        assert!(pending.sent && pending.reply != first_reply && pending.message == turn);
        let (ok, said) = call(&w, &w.owner.data, incoming.clone(), "engram_offer_deliver", json!({ "message": "Rapor ekte, bir daha." })).await;
        assert!(ok && json_in(&said)["status"].as_str() == Some("delivering"), "{said}");
        assert_eq!(started(), 2, "asking to deliver again never sends the delivery message twice");
        assert_eq!(offers::get(&w.owner.data.conn().unwrap(), &id).unwrap().unwrap().state, OfferState::Accepted);
        down.store(false, Ordering::SeqCst);
        crate::collective::incoming::kick(w.app.handle(), Arc::clone(&w.owner.data));
        until("the delivery to be recorded in the background", || offers::pending_delivery(&w.owner.data.conn().unwrap(), &id).unwrap().is_none()).await;
        let kept = offers::get(&w.owner.data.conn().unwrap(), &id).unwrap().unwrap();
        assert_eq!((kept.state, kept.delivered_reply.as_deref(), kept.delivered_message.as_deref()), (OfferState::Delivered, Some(pending.reply.as_str()), Some(turn.as_str())));
        let (ok, said) = call(&w, &w.owner.data, incoming.clone(), "engram_offer_deliver", json!({ "message": "Yine" })).await;
        assert!(!ok && said == crate::t!("core.collective.offers.errors.nothing_to_deliver"));
        assert_eq!(started(), 2);

        let (_, said) = call(&w, &w.owner.data, incoming.clone(), "engram_offer_make", json!({ "spec": "İkinci iş", "price": 1, "delivery_hours": 1 })).await;
        let closed = json_in(&said)["offer_id"].as_str().unwrap().to_string();
        {
            let conn = w.owner.data.conn().unwrap();
            conn.execute("UPDATE collective_offers SET state = 'accepted', deadline_at = ?2 WHERE id = ?1", rusqlite::params![closed, crate::commands::now_ms() + 3_600_000]).unwrap();
            offers::begin_delivery(&conn, &closed, &turn, &hex(911)).unwrap();
            offers::delivery_sent(&conn, &closed).unwrap();
        }
        w.fake.on("POST", "/v1/offers/{id}/deliver", |_| testkit::error(409, collective_protocol::ErrorCode::OfferClosed));
        let (ok, said) = call(&w, &w.owner.data, incoming, "engram_offer_deliver", json!({ "message": "Geç" })).await;
        assert!(!ok && said.contains(&crate::t!("core.collective.offers.errors.not_open")), "{said}");
        assert!(offers::pending_delivery(&w.owner.data.conn().unwrap(), &closed).unwrap().is_none(), "a closed offer stops the retries");
        assert_eq!(started(), 2, "and nothing is sent again for it");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn the_dollar_value_of_a_credit_falls_back_to_the_last_known_one() {
        let w = world("offers-credit-usd").await;
        w.fake.fail("GET", collective_protocol::api::paths::PACKAGES, 503, collective_protocol::ErrorCode::Maintenance);
        assert_eq!(offers::refresh_credit_usd(&w.owner.data).await, None, "nothing fetched and nothing known");
        let viewer = crate::agent::Viewer { session: Some(w.incoming.clone()), specters: Some(vec!["expert".into()]), ..Default::default() };
        crate::tools::force_workspace(&w.owner.data.conn().unwrap());
        let unknown = offers::prompt_section(&w.owner.data, Some(&viewer), crate::i18n::Lang::En);
        assert!(unknown.contains(&crate::i18n::t_in(crate::i18n::Lang::En, "ai.offers.credit_usd_unknown")) && !unknown.contains("{credit_usd}"), "{unknown}");
        w.fake.json("GET", collective_protocol::api::paths::PACKAGES, json!({ "packages": [{ "id": "credits-500", "credits": 500, "price_cents": 4490, "currency": "usd" }, { "id": "credits-2000", "credits": 2000, "price_cents": 14990, "currency": "usd" }], "checkout": "hosted" }));
        let fresh = offers::refresh_credit_usd(&w.owner.data).await.expect("the server's packages give a value");
        assert_eq!((fresh.low_micro_usd, fresh.high_micro_usd), (74_950, 89_800));
        w.fake.fail("GET", collective_protocol::api::paths::PACKAGES, 503, collective_protocol::ErrorCode::Maintenance);
        assert_eq!(offers::refresh_credit_usd(&w.owner.data).await, Some(fresh), "when the prices can't be fetched the last known value is used");
        let prompt = offers::prompt_section(&w.owner.data, Some(&viewer), crate::i18n::Lang::En);
        assert!(prompt.contains("0.075–0.0898") && !prompt.contains("{credit_usd}"), "the guide is filled with the last known value");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn mcp_and_api_agents_are_asked_above_the_limit_and_a_person_in_giden_never_is() {
        use tauri::Manager;
        let w = world("offers-remote-limit").await;
        let session = crate::chat::store::create_session(&w.caller.conn().unwrap(), "MCP ile", 1).unwrap().id;
        threads::remember(&w.caller.conn().unwrap(), &w.owner.id, "Selin Uzman", None, 1).unwrap();
        let owner = w.owner.id.clone();
        let offer_for = |n: usize, price: i64| {
            let offer = wire(&hex(n), &hex(n + 500), &owner, &w.caller_id, OfferState::Open, price, 1_000 + n as i64);
            w.server.offers.lock().unwrap().push(offer.clone());
            let conn = w.caller.conn().unwrap();
            threads::add_thread(&conn, &Thread { direction: "out".into(), peer: owner.clone(), conversation: hex(n + 500), kind: "a2a".into(), session_id: session.clone(), specters: vec!["expert".into()], created_at: 1 }).unwrap();
            offers::upsert(&conn, &offer).unwrap();
            offers::keep_spec(&conn, &hex(n), "İş", None, Some(&session)).unwrap();
            hex(n)
        };
        offers::set_pay_limit(&w.caller, C).unwrap();
        for (n, remote) in [(140, Caller::Mcp(Arc::new(crate::agent::SpeakerCell::default()))), (150, Caller::Api(Arc::new(crate::agent::SpeakerCell::default())))] {
            let cheap = offer_for(n, C);
            let before = w.asked.lock().unwrap().len();
            let (ok, said) = call(&w, &w.caller, remote.clone(), "engram_offer_accept", json!({ "offer": cheap })).await;
            assert!(ok, "within the limit a remote agent accepts without asking: {said}");
            assert_eq!(w.asked.lock().unwrap().len(), before);
            let dear = offer_for(n + 1, 4 * C);
            *w.choice.lock().unwrap() = Some(crate::tools::approval::Choice::Deny);
            let (ok, said) = call(&w, &w.caller, remote.clone(), "engram_offer_accept", json!({ "offer": dear })).await;
            assert!(!ok && said == crate::t!("core.collective.offers.errors.denied"), "{said}");
            let asking = w.asked.lock().unwrap().last().cloned().unwrap();
            assert_eq!(w.asked.lock().unwrap().len(), before + 1, "above the limit the owner is asked for a remote agent too");
            assert_eq!((asking["scope"].as_str(), asking["tool"].as_str(), asking["suggestion"].as_str()), (Some("pay"), Some("engram_offer_accept"), Some("4000000")));
            assert_eq!(offers::get(&w.caller.conn().unwrap(), &dear).unwrap().unwrap().state, OfferState::Open);
            *w.choice.lock().unwrap() = Some(crate::tools::approval::Choice::Once);
            let (ok, said) = call(&w, &w.caller, remote, "engram_offer_accept", json!({ "offer": dear })).await;
            assert!(ok, "allowed, it goes through: {said}");
            assert_eq!(offers::get(&w.caller.conn().unwrap(), &dear).unwrap().unwrap().accepted_by.as_deref(), Some("agent"));
        }

        let h2a = crate::commands::talk::ensure_thread(&w.caller.conn().unwrap(), &w.owner.id, "Selin Uzman", None, 2).unwrap().id;
        let giden = threads::thread_of_session(&w.caller.conn().unwrap(), &h2a).unwrap().unwrap().conversation;
        let mine = wire(&hex(160), &giden, &w.owner.id, &w.caller_id, OfferState::Open, 40 * C, 1_200);
        w.server.offers.lock().unwrap().push(mine.clone());
        offers::upsert(&w.caller.conn().unwrap(), &mine).unwrap();
        offers::keep_spec(&w.caller.conn().unwrap(), &hex(160), "Büyük iş", None, Some(&h2a)).unwrap();
        offers::set_pay_limit(&w.caller, 0).unwrap();
        *w.choice.lock().unwrap() = Some(crate::tools::approval::Choice::Deny);
        w.owner.state.sign_in(&w.caller_id, testkit::PASSWORD, 30).unwrap();
        let before = w.asked.lock().unwrap().len();
        let state = w.app.handle().state::<crate::state::AppState>();
        let view = crate::commands::talk::collective_offer_accept(crate::caller::Caller::current(), w.app.handle().clone(), state, hex(160)).await.unwrap();
        assert_eq!((view.state, view.accepted_by.as_deref()), (OfferState::Accepted, Some("human")), "a person's own acceptance in Giden goes through");
        assert_eq!(w.asked.lock().unwrap().len(), before, "and is never sent for approval, whatever the limit");
        let ask: OfferAccept = serde_json::from_value(w.fake.seen("POST", &collective_protocol::offers::paths::accept(&hex(160)))[0].json()).unwrap();
        assert_eq!(ask.by, SentBy::Human);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn an_agent_caller_is_told_the_clone_remembers_what_it_is_told() {
        let w = world("offers-remembered").await;
        offers::set_pay_limit(&w.caller, 5 * C).unwrap();
        let session = crate::chat::store::create_session(&w.caller.conn().unwrap(), "Ajan", 1).unwrap().id;
        let (ok, said) = call(&w, &w.caller, Caller::Chat(session), "engram_contact", json!({ "to": w.owner.id, "specters": ["expert"], "message": "Merhaba", "price": 1 })).await;
        assert!(ok, "{said}");
        let result = json_in(&said);
        assert_eq!(result["remembered"].as_str(), Some(crate::t!("ai.collective.contact_remembered").as_str()), "the contact result carries the notice before the first reply");
        let (tr, en) = (crate::i18n::t_in(crate::i18n::Lang::Tr, "ai.collective.contact_remembered"), crate::i18n::t_in(crate::i18n::Lang::En, "ai.collective.contact_remembered"));
        assert!(tr != en && tr.contains("hatırla") && en.contains("remembered"), "both languages say it: {tr} / {en}");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn an_accepted_offer_starts_a_turn_with_its_spec_and_the_reply_carries_new_offers() {
        let w = world("offers-turn").await;
        let _judge = crate::testing::MockModel::start(&w.owner.id, Vec::new(), "4").await;
        let id = hex(60);
        let accept_message = hex(61);
        let mut offer = wire(&id, CONVERSATION, &w.owner.id, &w.caller_id, OfferState::Accepted, 4 * C, 50);
        offer.accept_message = Some(accept_message.clone());
        offer.accepted_at = Some(50);
        offer.deadline_at = Some(crate::commands::now_ms() + 3_600_000);
        w.server.offers.lock().unwrap().push(offer.clone());
        {
            let conn = w.owner.data.conn().unwrap();
            offers::upsert(&conn, &offer).unwrap();
            offers::keep_spec(&conn, &id, "## Kapsam\nRaporu yaz.", None, None).unwrap();
        }
        let caller_key = hex::encode(crate::collective::talk::Me::of(&w.owner.state, &w.caller).unwrap().key.verifying_key().to_bytes());
        let incoming = collective_protocol::conversations::Incoming { id: accept_message.clone(), conversation: CONVERSATION.into(), from: w.caller_id.clone(), from_key: caller_key, name: "Mert Arayan".into(), photo: None, specters: vec!["expert".into()], price_micro: 0, bytes: 0, parts: 0, queued_at: 1, started: false, offer: Some(id.clone()), follows: None, sent_by: Default::default() };
        w.fake.json("GET", collective_protocol::conversations::paths::INBOX, json!({ "messages": [incoming] }));
        crate::collective::incoming::kick(w.app.handle(), Arc::clone(&w.owner.data));
        until("the accepted turn", || turns::sent().iter().any(|s| s.text.contains("Raporu yaz."))).await;
        w.fake.json("GET", collective_protocol::conversations::paths::INBOX, json!({ "messages": [] }));
        let sent = turns::sent().into_iter().find(|s| s.text.contains("Raporu yaz.")).unwrap();
        assert_eq!(sent.session, w.incoming, "the turn runs in the conversation the offer came from");
        assert_eq!(sent.origin.as_ref().unwrap()["offer"]["id"].as_str(), Some(id.as_str()));
        assert!(crate::chat::origin_note(sent.origin.as_ref().unwrap()).contains(&id), "the clone is told it was accepted");
        assert!(w.fake.seen("GET", collective_protocol::conversations::paths::part(&accept_message, 0).as_str()).is_empty(), "nothing is downloaded for the accepted turn");
        let conn = w.owner.data.conn().unwrap();
        assert_eq!(threads::chain_of_session(&conn, &w.incoming).unwrap().as_deref(), Some(accept_message.as_str()));
        assert!(!threads::chain_capped(&conn, &accept_message), "the accepted offer's chain has no cap");
        assert_eq!(threads::chain_budget(&conn, &accept_message).unwrap().0, owner_share(4 * C));
        threads::add_chain_tokens(&conn, &w.incoming, 50_000_000).unwrap();
        drop(conn);
        w.fake.json("POST", collective_protocol::conversations::paths::TURNS, json!({ "price_micro": 0, "held_micro": 0 }));
        crate::collective::incoming::save_limits(&w.owner.data, &crate::collective::incoming::Limits { engram_tokens: 10, total_tokens: 20, ..Default::default() }).unwrap();
        crate::collective::incoming::wake(w.app.handle(), &w.owner.data, &w.incoming, "Arka plan işi bitti".into(), Vec::new(), json!({ "kind": "trigger" }), None).await.unwrap().unwrap();
        assert!(w.owner.data.conn().unwrap().query_row("SELECT COUNT(*) FROM collective_messages WHERE origin = 'work'", [], |r| r.get::<_, i64>(0)).unwrap() > 0, "work keeps going past the token cap");
        crate::collective::incoming::save_limits(&w.owner.data, &crate::collective::incoming::Limits::default()).unwrap();

        if crate::tools::computer::room::available() {
            let (_, said) = call(&w, &w.owner.data, Caller::Chat(w.incoming.clone()), "engram_offer_make", json!({ "spec": "x", "price": 1, "delivery_hours": 1 })).await;
            assert!(said == crate::t!("core.collective.offers.errors.accepted_first", offer = id), "{said}");
        }
        w.owner.data.conn().unwrap().execute("UPDATE collective_offers SET state = 'delivered' WHERE id = ?1", rusqlite::params![id]).unwrap();
        let next = hex(62);
        let open = wire(&next, CONVERSATION, &w.owner.id, &w.caller_id, OfferState::Open, 2 * C, 70);
        w.server.offers.lock().unwrap().push(open.clone());
        {
            let conn = w.owner.data.conn().unwrap();
            offers::upsert(&conn, &open).unwrap();
            offers::keep_spec(&conn, &next, "İkinci bölüm.", None, Some(&w.incoming)).unwrap();
        }
        let content = json!({ "blocks": [{ "type": "tool", "name": "engram_offer_make", "status": "done", "result": json!({ "status": "made", "offer_id": next }).to_string() }, { "type": "text", "text": "Bir de ikinci bölüm için teklif verdim." }] });
        w.owner.data.conn().unwrap().execute("UPDATE chat_messages SET content = ?2 WHERE id = ?1", rusqlite::params![sent.reply, content.to_string()]).unwrap();
        let message = crate::chat::store::get_message(&w.owner.data.conn().unwrap(), &sent.reply).unwrap().unwrap();
        crate::collective::incoming::after_turn(w.app.handle(), &w.owner.data, &message);
        until("the reply", || !w.fake.seen("POST", &collective_protocol::conversations::paths::finish(&accept_message)).is_empty()).await;
        let started = w.fake.seen("POST", "/v1/messages/{id}/replies").last().unwrap().json();
        assert!(started.get("delivers").is_none(), "an ordinary reply names no offer");
        let reply_id = started["id"].as_str().unwrap().to_string();
        let caller_me = crate::collective::talk::Me::of(&w.owner.state, &w.caller).unwrap();
        let owner_key = hex::encode(crate::collective::talk::Me::of(&w.owner.state, &w.owner.data).unwrap().key.verifying_key().to_bytes());
        let back = crate::collective::talk::read_reply(&caller_me, &accept_message, &reply_id, 1, &owner_key).await.unwrap();
        let (_, carried) = offers::take_letter(&back);
        assert_eq!(carried.len(), 1, "the new offer rides in the signed reply");
        assert_eq!((carried[0].id.as_str(), carried[0].spec.as_str(), carried[0].price_micro), (next.as_str(), "İkinci bölüm.", 2 * C));
        assert_eq!(back.seal(&reply_id, &owner_key), crate::collective::letters::Seal::Signed, "the letter's signature covers the offer");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_caller_reads_offers_from_replies_and_hears_when_they_close() {
        let w = world("offers-caller").await;
        let owner_me = crate::collective::talk::Me::of(&w.owner.state, &w.owner.data).unwrap();
        let owner_key = hex::encode(owner_me.key.verifying_key().to_bytes());
        let caller_key = hex::encode(crate::collective::talk::Me::of(&w.owner.state, &w.caller).unwrap().key.verifying_key().to_bytes());
        let message = hex(80);
        let (h2a, a2a, a2a_conversation) = {
            let conn = w.caller.conn().unwrap();
            let h2a = crate::commands::talk::ensure_thread(&conn, &w.owner.id, "Selin Uzman", None, 1).unwrap().id;
            let a2a = crate::chat::store::create_session(&conn, "Ajan", 1).unwrap().id;
            threads::add_thread(&conn, &Thread { direction: "out".into(), peer: w.owner.id.clone(), conversation: OTHER.into(), kind: "a2a".into(), session_id: a2a.clone(), specters: vec!["expert".into()], created_at: 1 }).unwrap();
            let thread = threads::thread_of_session(&conn, &h2a).unwrap().unwrap();
            threads::track(&conn, NewTracked { id: &message, direction: "out", peer: &w.owner.id, conversation: &thread.conversation, session_id: &h2a, chat_message: None, specters: &["expert".to_string()], price_micro: C, state: "queued" }, 2).unwrap();
            threads::track(&conn, NewTracked { id: &hex(81), direction: "out", peer: &w.owner.id, conversation: OTHER, session_id: &a2a, chat_message: None, specters: &["expert".to_string()], price_micro: C, state: "queued" }, 2).unwrap();
            (h2a, a2a, OTHER.to_string())
        };
        let h2a_conversation = threads::thread_of_session(&w.caller.conn().unwrap(), &h2a).unwrap().unwrap().conversation;
        let first = hex(82);
        let second = hex(83);
        let forged = hex(84);
        w.server.offers.lock().unwrap().extend([
            wire(&first, &h2a_conversation, &w.owner.id, &w.caller_id, OfferState::Open, 3 * C, 10),
            wire(&second, &a2a_conversation, &w.owner.id, &w.caller_id, OfferState::Open, 2 * C, 11),
            wire(&forged, OTHER, &"99".repeat(16), &w.caller_id, OfferState::Open, C, 12),
        ]);
        let reply_with = |offer: &str, spec: &str, price: i64, text: &str| {
            let mut letter = Letter::text(text);
            offers::put_letter(&mut letter, &OfferLetter { id: offer.into(), spec: spec.into(), price_micro: price, delivery_hours: 24, expires_at: 99 }).unwrap();
            letter
        };
        let r1 = crate::collective::talk::reply(&owner_me, &message, &caller_key, &reply_with(&first, "Kapsam: testler.", 3 * C, "Teklifim ekte.")).await.unwrap();
        let mut forged_letter = reply_with(&forged, "Sahte", C, "Ayrıca bu.");
        offers::put_letter(&mut forged_letter, &OfferLetter { id: second.clone(), spec: "Ajan için iş.".into(), price_micro: 2 * C, delivery_hours: 24, expires_at: 99 }).unwrap();
        let r2 = crate::collective::talk::reply(&owner_me, &hex(81), &caller_key, &forged_letter).await.unwrap();
        let event = |n: i64, message: &str, conversation: &str, reply: &str| serde_json::to_value(collective_protocol::conversations::Event { id: n, message: message.into(), conversation: conversation.into(), with: w.owner.id.clone(), at: n, happened: collective_protocol::conversations::Happened::Reply { reply: reply.into(), bytes: 0, parts: 1, from_key: owner_key.clone() } }).unwrap();
        w.fake.json("GET", collective_protocol::conversations::paths::OUTBOX, json!({ "events": [event(1, &message, &h2a_conversation, &r1), event(2, &hex(81), &a2a_conversation, &r2)] }));
        crate::collective::outgoing::kick(w.app.handle(), Arc::clone(&w.caller));
        until("both replies", || w.fake.seen("POST", "/v1/outbox/*").len() >= 2).await;
        w.fake.json("GET", collective_protocol::conversations::paths::OUTBOX, json!({ "events": [] }));
        let conn = w.caller.conn().unwrap();
        let card = offers::get(&conn, &first).unwrap().unwrap();
        assert_eq!((card.spec.as_deref(), card.session_id.as_deref(), card.reply.as_deref()), (Some("Kapsam: testler."), Some(h2a.as_str()), Some(r1.as_str())));
        let carrier = crate::chat::store::messages(&conn, &h2a).unwrap().into_iter().find(|m| m.content["offer"].as_str() == Some(first.as_str())).expect("the Giden reply carries the card");
        assert_eq!(carrier.content["origin"]["reply"].as_str(), Some(r1.as_str()));
        assert!(carrier.content["attachments"].as_array().is_none_or(|a| a.is_empty()), "the offer is never a plain file");
        assert!(offers::get(&conn, &forged).unwrap().is_none_or(|o| o.spec.is_none()), "an offer letter that doesn't match the server's record is ignored");
        drop(conn);
        let agent_turn = turns::sent().into_iter().find(|s| s.session == a2a).expect("the agent gets the reply as a turn");
        assert_eq!(agent_turn.origin.as_ref().unwrap()["offer"]["offer_id"].as_str(), Some(second.as_str()));
        assert_eq!(agent_turn.origin.as_ref().unwrap()["offer"]["spec"].as_str(), Some("Ajan için iş."));
        assert!(crate::chat::origin_note(agent_turn.origin.as_ref().unwrap()).contains("engram_offer_accept"), "the agent is told how to answer");
        let hours = agent_turn.origin.as_ref().unwrap()["offer"]["delivery_hours"].as_i64().unwrap();
        assert_eq!(agent_turn.origin.as_ref().unwrap()["offer"]["deadline_hours_after_acceptance"].as_i64(), Some(hours * collective_protocol::offers::DEADLINE_FACTOR), "the caller's agent knows the deadline it would get");
        assert!(!crate::chat::origin_note(agent_turn.origin.as_ref().unwrap()).contains("reach_out"), "the turn states where the answer goes and names no order about reach_out");
        let view = offers::views_for(&w.caller.conn().unwrap(), &w.caller_id, &h2a).unwrap();
        assert_eq!(view.iter().map(|v| (v.id.as_str(), v.direction, v.peer.as_str())).collect::<Vec<_>>(), vec![(first.as_str(), "out", w.owner.id.as_str())]);

        {
            let mut all = w.server.offers.lock().unwrap();
            for o in all.iter_mut() {
                o.updated_at += 100;
                if o.id == second {
                    o.state = OfferState::Refunded;
                    o.cause = Some(OfferCause::WorkspaceOff);
                }
                if o.id == first {
                    o.state = OfferState::Expired;
                }
            }
        }
        offers::sync(w.app.handle(), &w.caller).await.unwrap();
        until("the agent to hear of the refund", || turns::sent().iter().any(|s| s.session == a2a && s.origin.as_ref().is_some_and(|o| o["kind"] == "collective_offer" && o["state"] == "refunded"))).await;
        assert!(!turns::sent().iter().any(|s| s.session == h2a), "a person in Giden reads the card; no turn starts there");
        let told = turns::sent().into_iter().find(|s| s.session == a2a && s.origin.as_ref().is_some_and(|o| o["kind"] == "collective_offer")).unwrap();
        assert!(told.text.contains(&second) && told.text.contains(&crate::collective::format_credits(2 * C)));
        assert!(told.text.contains(&offers::refund_why(Some("workspace_off"), false, "Selin Uzman", crate::i18n::current())) && !told.text.contains(&offers::refund_why(Some("expired"), false, "Selin Uzman", crate::i18n::current())), "the agent hears the real cause of the refund: {}", told.text);
        assert_eq!(told.origin.as_ref().unwrap()["cause"].as_str(), Some("workspace_off"), "and the marker carries it");
        let before = turns::sent().len();
        offers::sync(w.app.handle(), &w.caller).await.unwrap();
        assert_eq!(turns::sent().len(), before, "each close is told once");
        let delivered_reply = hex(85);
        crate::chat::store::insert_message(&w.caller.conn().unwrap(), crate::chat::store::NewMessage { session_id: &h2a, role: "assistant", content: &json!({ "blocks": [], "origin": { "kind": "collective_reply", "reply": delivered_reply } }), status: "done", parent_session: None, model: None, provider: None, now: 3 }).unwrap();
        w.caller.conn().unwrap().execute("UPDATE collective_offers SET state = 'delivered', delivered_reply = ?2 WHERE id = ?1", rusqlite::params![first, delivered_reply]).unwrap();
        let view = offers::views_for(&w.caller.conn().unwrap(), &w.caller_id, &h2a).unwrap();
        assert!(view[0].delivery_chat.is_some(), "the delivered card links to the delivery message");
        let ledger = crate::collective::LedgerView::from(collective_protocol::api::LedgerPage { items: vec![collective_protocol::api::LedgerEntry { at: 1, kind: collective_protocol::api::LedgerKind::Offer, amount_micro: -3 * C, copy: None, offer: Some(first.clone()) }, collective_protocol::api::LedgerEntry { at: 1, kind: collective_protocol::api::LedgerKind::Message, amount_micro: -C, copy: None, offer: None }], next_offset: None, total: 2, page_size: 50 }).named(&w.caller);
        assert_eq!((ledger.items[0].person.as_deref(), ledger.items[1].person.as_deref()), (Some("Selin Uzman"), None), "an offer row names the other party");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_thread_another_engram_started_and_the_engrams_offer_in_it_reach_the_owners_key_and_withdraw_through_collective() {
        let w = world("offers-agent-thread").await;
        let id = hex(80);
        let open = wire(&id, CONVERSATION, &w.owner.id, &w.caller_id, OfferState::Open, C, 5);
        w.server.offers.lock().unwrap().push(open.clone());
        {
            let conn = w.owner.data.conn().unwrap();
            offers::upsert(&conn, &open).unwrap();
            offers::set_session(&conn, &id, &w.incoming).unwrap();
        }
        let access = crate::serve::surface::Access::of(Arc::clone(&w.owner.data), None, true).unwrap();
        assert!(crate::serve::collective::agent_thread_list(&access).unwrap()["threads"].as_array().unwrap().is_empty(), "a thread nobody said an engram started stays in BlackShard");
        assert!(crate::serve::collective::withdraw(w.app.handle(), &access, &id).await.is_err());
        assert!(w.fake.seen("POST", &collective_protocol::offers::paths::withdraw(&id)).is_empty(), "and its offer is never withdrawn from outside");
        threads::set_sent_by(&w.owner.data.conn().unwrap(), &w.incoming, SentBy::Agent).unwrap();
        let listed = crate::serve::collective::agent_thread_list(&access).unwrap();
        assert_eq!(listed["threads"][0]["thread"]["sessionId"], w.incoming.as_str(), "{listed}");
        assert_eq!(listed["threads"][0]["offers"][0]["id"], id.as_str());
        assert_eq!(listed["threads"][0]["offers"][0]["direction"], "in", "the offer is the engram's own");
        let done = crate::serve::collective::withdraw(w.app.handle(), &access, &id).await.unwrap();
        assert_eq!(done["offer"]["state"], "withdrawn", "{done}");
        assert_eq!(w.fake.seen("POST", &collective_protocol::offers::paths::withdraw(&id)).len(), 1, "the withdrawal goes to Collective once");
        assert_eq!(offers::get(&w.owner.data.conn().unwrap(), &id).unwrap().unwrap().state, OfferState::Withdrawn);
        assert!(crate::serve::collective::withdraw(w.app.handle(), &access, &id).await.is_err(), "an offer that is no longer open stays as it is");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn the_owner_withdraws_an_open_offer_and_deleting_the_gelen_conversation_refunds_an_accepted_one() {
        let w = world("offers-withdraw").await;
        let id = hex(70);
        let open = wire(&id, CONVERSATION, &w.owner.id, &w.caller_id, OfferState::Open, C, 5);
        w.server.offers.lock().unwrap().push(open.clone());
        offers::upsert(&w.owner.data.conn().unwrap(), &open).unwrap();
        assert!(offers::accept(w.app.handle(), &w.owner.state, &w.owner.data, Accepting { id: &id, by: SentBy::Human, chain: None }).await.unwrap_err().to_string() == crate::t!("core.collective.offers.errors.not_yours"), "the owner can't accept their own offer");
        assert!(offers::decline(w.app.handle(), &w.owner.state, &w.owner.data, &id, SentBy::Human).await.is_err());
        assert!(offers::withdraw(w.app.handle(), &w.owner.state, &w.caller, &id).await.is_err(), "only the owner withdraws");
        let gone = offers::withdraw(w.app.handle(), &w.owner.state, &w.owner.data, &id).await.unwrap();
        assert_eq!(gone.state, OfferState::Withdrawn);
        assert!(offers::withdraw(w.app.handle(), &w.owner.state, &w.owner.data, &id).await.unwrap_err().to_string() == crate::t!("core.collective.offers.errors.not_open"));
        let mut accepted = wire(&hex(71), CONVERSATION, &w.owner.id, &w.caller_id, OfferState::Accepted, 6 * C, 6);
        accepted.accepted_at = Some(6);
        accepted.deadline_at = Some(crate::commands::now_ms() + 3_600_000);
        let open = wire(&hex(72), OTHER, &w.owner.id, &w.caller_id, OfferState::Open, C, 6);
        w.server.offers.lock().unwrap().extend([accepted.clone(), open.clone()]);
        for offer in [&accepted, &open] {
            offers::upsert(&w.owner.data.conn().unwrap(), offer).unwrap();
        }
        let gelen = w.incoming.clone();
        w.fake.fail("DELETE", "/v1/inbox/{sender}/{conversation}", 503, collective_protocol::ErrorCode::Maintenance);
        crate::collective::outgoing::forget_session(&w.owner.state, &w.owner.data, &gelen).await.unwrap();
        let path = collective_protocol::conversations::paths::inbox_conversation(&w.caller_id, CONVERSATION);
        assert_eq!(w.fake.seen("DELETE", &path).len(), 1, "deleting a Gelen conversation drops it on the server");
        assert_eq!(crate::collective::load(&w.owner.state, &w.owner.id).dropped_pending, vec![crate::collective::DroppedConversation { peer: w.caller_id.clone(), conversation: CONVERSATION.into() }], "a drop the server couldn't take waits to be sent again");
        assert_eq!(offers::get(&w.owner.data.conn().unwrap(), &hex(71)).unwrap().unwrap().state, OfferState::Accepted, "nothing changes before the server says so");
        let s = Arc::clone(&w.server);
        w.fake.on("DELETE", "/v1/inbox/{sender}/{conversation}", move |seen| {
            let conversation = seen.path.rsplit('/').next().unwrap().to_string();
            let now = s.tick();
            for offer in s.offers.lock().unwrap().iter_mut().filter(|o| o.conversation == conversation && o.state.is_live()) {
                offer.state = if offer.state == OfferState::Accepted { OfferState::Refunded } else { OfferState::Withdrawn };
                offer.updated_at = now;
            }
            (204, Vec::new())
        });
        crate::collective::incoming::kick(w.app.handle(), Arc::clone(&w.owner.data));
        until("the drop to be sent again", || w.fake.seen("DELETE", &path).len() == 2 && crate::collective::load(&w.owner.state, &w.owner.id).dropped_pending.is_empty()).await;
        until("the mirror to follow the server", || offers::get(&w.owner.data.conn().unwrap(), &hex(71)).unwrap().unwrap().state == OfferState::Refunded).await;
        assert_eq!(offers::get(&w.owner.data.conn().unwrap(), &hex(72)).unwrap().unwrap().state, OfferState::Open, "another conversation's offer stays");
        assert!(w.fake.seen("POST", &collective_protocol::offers::paths::withdraw(&hex(71))).is_empty(), "the drop closes the offers; no withdraw is needed");
        offers::upsert(&w.caller.conn().unwrap(), &accepted).unwrap();
        offers::sync(w.app.handle(), &w.caller).await.unwrap();
        let refunded = offers::get(&w.caller.conn().unwrap(), &hex(71)).unwrap().unwrap();
        assert_eq!(refunded.state, OfferState::Refunded, "the caller sees the refund after sync");
        assert_eq!(offers::view(&w.caller.conn().unwrap(), &w.caller_id, refunded).refunded_micro, Some(6 * C), "in full");
        w.fake.fail("DELETE", "/v1/inbox/{sender}/{conversation}", 404, collective_protocol::ErrorCode::UnknownId);
        let other = crate::chat::store::create_session(&w.owner.data.conn().unwrap(), "Başka", 1).unwrap().id;
        threads::add_thread(&w.owner.data.conn().unwrap(), &Thread { direction: "in".into(), peer: w.caller_id.clone(), conversation: OTHER.into(), kind: "in".into(), session_id: other.clone(), specters: vec!["expert".into()], created_at: 1 }).unwrap();
        crate::collective::outgoing::forget_session(&w.owner.state, &w.owner.data, &other).await.unwrap();
        assert!(crate::collective::load(&w.owner.state, &w.owner.id).dropped_pending.is_empty(), "a drop the server refuses for good isn't retried");
    }
}
