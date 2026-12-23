use engram_world_server::text::{text, Code};

use crate::server::{Failure, PORT_ENV};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Lang {
    Tr,
    En,
}

impl Lang {
    pub fn of(locale: Option<&str>) -> Lang {
        match locale.map(|l| l.trim().to_ascii_lowercase()) {
            Some(l) if l == "tr" || l.starts_with("tr-") || l.starts_with("tr_") => Lang::Tr,
            _ => Lang::En,
        }
    }

    pub fn current() -> Lang {
        Lang::of(sys_locale::get_locale().as_deref())
    }

    pub fn open(self) -> &'static str {
        match self {
            Lang::Tr => "Engram World'ü aç",
            Lang::En => "Open Engram World",
        }
    }

    pub fn quit(self) -> &'static str {
        match self {
            Lang::Tr => "Çık",
            Lang::En => "Quit",
        }
    }

    pub fn failure(self, failure: &Failure) -> String {
        let pick = |code: Code| {
            let t = text(code);
            match self {
                Lang::Tr => t.tr,
                Lang::En => t.en,
            }
        };
        match (self, failure) {
            (Lang::Tr, Failure::Busy(port)) => format!(
                "Engram World sunucusu {port} portunu açamadı, port kullanımda. Başka bir Engram World sunucusu çalışıyorsa onu kapat ya da {PORT_ENV} ile başka bir port seç."
            ),
            (Lang::En, Failure::Busy(port)) => format!(
                "The Engram World server could not open port {port}: it is in use. If another Engram World server is running, stop it or choose another port with {PORT_ENV}."
            ),
            (_, Failure::Listen(detail)) => format!("{}\n{detail}", pick(Code::Internal)),
            (_, Failure::Storage(detail)) => format!("{}\n{detail}", pick(Code::Storage)),
            (_, Failure::Keychain(detail)) => format!("{}\n{detail}", pick(Code::Keychain)),
        }
    }
}
