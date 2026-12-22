use serde::{Deserialize, Serialize};

pub const PROTOCOL: u32 = 3;

pub const VERSION_PATH: &str = "/v1/version";

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct Supported {
    pub min: u32,
    pub max: u32,
}

impl Supported {
    pub fn accepts(&self, protocol: u32) -> bool {
        (self.min..=self.max).contains(&protocol)
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct ServerInfo {
    pub protocol: Supported,
    #[serde(default)]
    pub rules: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub prices: Option<crate::api::Prices>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub packages: Option<Vec<crate::api::Package>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub support_address: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub maintenance: Option<crate::Maintenance>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_server_accepts_only_the_protocols_inside_its_range() {
        let range = Supported { min: 2, max: 3 };
        assert!(!range.accepts(1) && range.accepts(2) && range.accepts(3) && !range.accepts(4));
    }
}
