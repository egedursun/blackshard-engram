use crate::protocol::{DroneMission, DroneWorkKind};

pub const FLEET: (&str, &str) = (
    "Evin bakım dronları: koridor tavanındaki yuvalarında {count} dron; şu an {docked} dron yuvasında şarj oluyor, {out} dron görev turunda.",
    "The maintenance drones of the house: {count} drones with their docks on the corridor ceiling; right now {docked} are charging in their docks and {out} are out on a round.",
);

pub const OUT_LIST: (&str, &str) = ("Turdaki dronlar: {drones}.", "Drones on a round: {drones}.");

pub const ENTRY: (&str, &str) = ("Dron {n} ({room}): {doing}", "Drone {n} ({room}): {doing}");

pub const BACK: (&str, &str) = ("yuvasına dönüyor", "flying back to its dock");

pub fn out_words(mission: DroneMission) -> (&'static str, &'static str) {
    match mission {
        DroneMission::Mist => ("bitkileri nemlendirmeye uçuyor", "flying out to mist the plants"),
        DroneMission::Check => ("{item} kontrolüne uçuyor", "flying out to check the {item}"),
        DroneMission::Inspect => ("sistem denetimine uçuyor", "flying out for a system inspection"),
        DroneMission::Greet => ("bana selam vermeye geliyor", "coming over to greet me"),
    }
}

pub fn work_words(kind: DroneWorkKind) -> (&'static str, &'static str) {
    match kind {
        DroneWorkKind::Mist => (
            "bitkilerin yapraklarına ince su sisi püskürtüyor; bu sulama değildir, bitkilerin suyunu değiştirmez",
            "spraying a fine mist on the plants' leaves; this is not watering and does not change the plants' water",
        ),
        DroneWorkKind::Scan => ("{item} başında havada durup onu tarıyor", "hovering at the {item} and scanning it"),
        DroneWorkKind::Hologram => (
            "yaşam destek göstergelerinin denetim hologramını yansıtıyor",
            "projecting an inspection hologram of the life support readings",
        ),
        DroneWorkKind::Wave => ("yanımda havada durup bana el sallıyor", "hovering beside me and waving at me"),
    }
}
