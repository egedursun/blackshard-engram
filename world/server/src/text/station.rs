use crate::protocol::BatteryState;

pub const ROOM_LINE: (&str, &str) = (
    "Göstergeler: su tankları %{water}, oksijen %{oxygen}, akü bankası %{battery} ({state}); güneş panelleri {solar} kW veriyor, istasyon {draw} kW çekiyor.",
    "The gauges: water tanks {water}%, oxygen {oxygen}%, battery bank {battery}% ({state}); the solar panels give {solar} kW and the station draws {draw} kW.",
);

pub const SHORT_LINE: (&str, &str) = (
    "İstasyon: su %{water}, oksijen %{oxygen}, akü %{battery}.",
    "The station: water {water}%, oxygen {oxygen}%, battery {battery}%.",
);

pub fn state_words(state: BatteryState) -> (&'static str, &'static str) {
    match state {
        BatteryState::Charging => ("şarj oluyor", "charging"),
        BatteryState::Discharging => ("boşalıyor", "discharging"),
        BatteryState::Full => ("dolu", "full"),
    }
}
