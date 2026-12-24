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

    pub fn update_title(self) -> &'static str {
        match self {
            Lang::Tr => "Engram World güncellemesi hazır",
            Lang::En => "An Engram World update is ready",
        }
    }

    pub fn update_body(self, version: &str, current: &str) -> String {
        match self {
            Lang::Tr => format!("Engram World {version} hazır (şu an {current}). Kurulunca uygulama yeniden başlar; sunucu kısa bir süre durur, evren kapanıp yeniden açılır."),
            Lang::En => format!("Engram World {version} is ready (you have {current}). Installing restarts the app; the server stops for a moment and the world closes and opens again."),
        }
    }

    pub fn update_install(self) -> &'static str {
        match self {
            Lang::Tr => "Kur ve yeniden başlat",
            Lang::En => "Install and restart",
        }
    }

    pub fn update_later(self) -> &'static str {
        match self {
            Lang::Tr => "Sonra",
            Lang::En => "Later",
        }
    }

    pub fn update_failed(self, detail: &str) -> String {
        match self {
            Lang::Tr => format!("Güncelleme kurulamadı. Engram World olduğu gibi çalışmaya devam ediyor.\n{detail}"),
            Lang::En => format!("The update could not be installed. Engram World keeps running as it is.\n{detail}"),
        }
    }

    pub fn saved(self, name: &str) -> String {
        match self {
            Lang::Tr => format!("\u{201c}{name}\u{201d} İndirilenler klasörüne kaydedildi."),
            Lang::En => format!("\u{201c}{name}\u{201d} was saved to your Downloads folder."),
        }
    }

    pub fn not_saved(self, name: &str) -> String {
        match self {
            Lang::Tr => format!("\u{201c}{name}\u{201d} indirilemedi."),
            Lang::En => format!("\u{201c}{name}\u{201d} could not be downloaded."),
        }
    }

    pub fn show_in_folder(self) -> &'static str {
        match self {
            Lang::Tr => "Klasörde göster",
            Lang::En => "Show in folder",
        }
    }

    pub fn ok(self) -> &'static str {
        match self {
            Lang::Tr => "Tamam",
            Lang::En => "OK",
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
            (Lang::Tr, Failure::Port(value)) => format!(
                "{PORT_ENV} değeri \u{201c}{value}\u{201d} geçerli bir port değil. 1 ile 65535 arasında bir sayı yaz ya da değişkeni kaldır, o zaman varsayılan port kullanılır."
            ),
            (Lang::En, Failure::Port(value)) => format!(
                "{PORT_ENV} is set to \u{201c}{value}\u{201d}, which is not a valid port. Use a number from 1 to 65535, or unset it to use the default port."
            ),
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
