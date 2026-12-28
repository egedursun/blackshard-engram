use crate::protocol::BatteryState;

pub const ROOM_LINE: (&str, &str) = (
    "Göstergeler: su tankları {water} ({water_ref}), oksijen {oxygen} ({oxygen_ref}), akü bankası {battery} ({battery_ref}; {state}); güneş panelleri {solar} veriyor ({solar_ref}), istasyon {draw} kW çekiyor.",
    "The gauges: water tanks {water} ({water_ref}), oxygen {oxygen} ({oxygen_ref}), battery bank {battery} ({battery_ref}; {state}); the solar panels give {solar} ({solar_ref}) and the station draws {draw} kW.",
);

pub const SHORT_LINE: (&str, &str) = ("İstasyon: {list}.", "The station: {list}.");

pub const ALL_NORMAL: (&str, &str) = ("hepsi normalde", "all normal");

pub const WATER: (&str, &str) = ("su", "water");
pub const OXYGEN: (&str, &str) = ("oksijen", "oxygen");
pub const BATTERY: (&str, &str) = ("akü", "battery");
pub const SOLAR: (&str, &str) = ("güneş girişi", "solar input");

pub const POINT_BELOW: (&str, &str) = ("{n} puan altında", "{n} point below");
pub const POINTS_BELOW: (&str, &str) = ("{n} puan altında", "{n} points below");
pub const KW_BELOW: (&str, &str) = ("{n} kW altında", "{n} kW below");

pub fn normal_words() -> (&'static str, &'static str) {
    ("normalde {normal}", "normally {normal}")
}

pub fn off_words() -> (&'static str, &'static str) {
    ("normalde {normal}, {below}", "normally {normal}, {below}")
}

pub fn state_words(state: BatteryState) -> (&'static str, &'static str) {
    match state {
        BatteryState::Charging => ("şarj oluyor", "charging"),
        BatteryState::Discharging => ("boşalıyor", "discharging"),
        BatteryState::Full => ("dolu", "full"),
    }
}
